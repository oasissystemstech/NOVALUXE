import type { IncomingMessage, ServerResponse } from 'http';
import {
  buildSupabaseServiceHeaders,
  fetchWithTimeout,
  getSupabaseServerConfig,
  isAbortError,
  readJsonBody
} from '../_lib/canonicalCatalog.js';
import { applyCors } from '../_lib/cors.js';
import {
  AdminRole,
  POS_CHECKOUT_ROLES,
  requireIndividualStaffAuth,
  verifyAdminRequest
} from '../_lib/adminAuth.js';

interface VercelRequest extends IncomingMessage {
  body?: any;
}

interface VercelResponse extends ServerResponse {
  status: (code: number) => VercelResponse;
  json: (data: any) => VercelResponse;
}

export async function processPosExchangeRate(
  req: VercelRequest,
  envSource: Record<string, string | undefined> = process.env,
  fetchImpl: typeof fetchWithTimeout = fetchWithTimeout
): Promise<{ status: number; body: Record<string, any> }> {
  const staff = await verifyAdminRequest(req, envSource);
  if (!staff.authorized || !staff.role) {
    return {
      status: staff.configError ? 503 : 401,
      body: { error: staff.reason || 'Authentication required.' }
    };
  }

  if (!POS_CHECKOUT_ROLES.has(staff.role)) {
    return {
      status: 403,
      body: { error: 'Forbidden: Role cannot access POS exchange rates.' }
    };
  }

  const sb = getSupabaseServerConfig(envSource);
  if (!sb.url || !sb.hasServiceRole || !sb.serviceRoleKey) {
    return {
      status: 503,
      body: {
        error:
          sb.serviceRoleKeyError ||
          'Server database credentials (SUPABASE_SERVICE_ROLE_KEY or SUPABASE_SECRET_KEY) are not configured.'
      }
    };
  }

  const headers = buildSupabaseServiceHeaders(sb.serviceRoleKey);

  if (req.method === 'GET') {
    try {
      // 1. Check authoritative exchange_rates table
      const erResp = await fetchImpl(
        `${sb.url}/rest/v1/exchange_rates?base_currency=eq.USD&quote_currency=eq.LRD&is_active=eq.true&order=created_at.desc&limit=1`,
        { headers },
        8000
      );

      if (erResp.ok) {
        const rows = await erResp.json().catch(() => []);
        if (Array.isArray(rows) && rows.length > 0 && Number(rows[0].rate) > 0) {
          return {
            status: 200,
            body: {
              success: true,
              configured: true,
              rate: Number(rows[0].rate),
              lrdRoundingStep: Number(rows[0].lrd_rounding_step || 5),
              updatedByEmail: rows[0].updated_by_email || null,
              updatedAt: rows[0].created_at || null,
              notes: rows[0].notes || null
            }
          };
        }
      }

      // 2. Fallback read from site_settings.general_config.usdToLrdRate if configured there
      const settingsResp = await fetchImpl(
        `${sb.url}/rest/v1/site_settings?setting_key=eq.general_config&select=setting_value,updated_at&limit=1`,
        { headers },
        8000
      );
      if (settingsResp.ok) {
        const rows = await settingsResp.json().catch(() => []);
        const cfg = Array.isArray(rows) && rows[0]?.setting_value ? rows[0].setting_value : null;
        const rateNum = Number(cfg?.usdToLrdRate);
        if (Number.isFinite(rateNum) && rateNum > 0) {
          return {
            status: 200,
            body: {
              success: true,
              configured: true,
              rate: rateNum,
              lrdRoundingStep: Number(cfg?.lrdRoundingStep || 5),
              updatedAt: rows[0]?.updated_at || null
            }
          };
        }
      }

      // Never return an undocumented or hardcoded rate
      return {
        status: 200,
        body: {
          success: true,
          configured: false,
          rate: null,
          lrdRoundingStep: 5
        }
      };
    } catch (err) {
      return {
        status: isAbortError(err) ? 504 : 503,
        body: { error: 'Unable to load USD to LRD exchange rate.' }
      };
    }
  }

  // POST: Update active rate (individual super_admin Supabase Auth JWT required)
  const superAdminCheck = await requireIndividualStaffAuth(
    req,
    envSource,
    new Set<AdminRole>(['super_admin'])
  );
  if (!superAdminCheck.ok) {
    return {
      status: superAdminCheck.status,
      body: { error: superAdminCheck.error }
    };
  }
  const superAdmin = superAdminCheck.identity;

  const body = await readJsonBody(req);
  const rate = Number(body?.rate);
  const lrdRoundingStep = body?.lrdRoundingStep === undefined ? 5 : Number(body.lrdRoundingStep);
  const notes = body?.notes ? String(body.notes).trim().slice(0, 240) : null;

  if (!Number.isFinite(rate) || rate <= 0 || rate > 100_000) {
    return {
      status: 400,
      body: { error: 'Exchange rate must be greater than 0 and at most 100,000 LRD per 1 USD.' }
    };
  }

  if (![1, 5, 10, 50, 100].includes(lrdRoundingStep)) {
    return {
      status: 400,
      body: { error: 'LRD rounding step must be 1, 5, 10, 50, or 100.' }
    };
  }

  try {
    const rpcResp = await fetchImpl(
      `${sb.url}/rest/v1/rpc/set_active_exchange_rate`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          p_rate: Math.round(rate * 10000) / 10000,
          p_lrd_rounding_step: lrdRoundingStep,
          p_updated_by: superAdmin.userId,
          p_updated_by_email: superAdmin.email || '',
          p_notes: notes
        })
      },
      10_000
    );

    if (!rpcResp.ok) {
      const err = await rpcResp.json().catch(() => ({}));
      const code = String(err?.code || '');
      const errMsg = String(err?.message || err?.error || '').trim();
      if (
        code === 'PGRST202' ||
        (code === '42883' && errMsg.toLowerCase().includes('set_active_exchange_rate'))
      ) {
        return {
          status: 503,
          body: {
            error:
              'Exchange rate function (set_active_exchange_rate) is not deployed. Run migration 20261212_pos_only_deployment.sql in Supabase SQL Editor.'
          }
        };
      }
      return {
        status: rpcResp.status >= 400 ? rpcResp.status : 500,
        body: { error: err?.message || 'Failed to update exchange rate.' }
      };
    }

    const savedRate = await rpcResp.json().catch(() => null);

    // Best-effort sync to site_settings.general_config so SettingsContext stays consistent
    const currentSettingsResp = await fetchImpl(
      `${sb.url}/rest/v1/site_settings?setting_key=eq.general_config&select=setting_value&limit=1`,
      { headers },
      8000
    );
    if (currentSettingsResp.ok) {
      const rows = await currentSettingsResp.json().catch(() => []);
      if (Array.isArray(rows) && rows[0]?.setting_value) {
        const nextSettings = {
          ...rows[0].setting_value,
          usdToLrdRate: Number(savedRate?.rate ?? rate),
          lrdRoundingStep
        };
        await fetchImpl(
          `${sb.url}/rest/v1/site_settings?setting_key=eq.general_config`,
          {
            method: 'PATCH',
            headers,
            body: JSON.stringify({ setting_value: nextSettings })
          },
          8000
        ).catch(() => {});
      }
    }

    return {
      status: 200,
      body: {
        success: true,
        configured: true,
        rate: Number(savedRate?.rate ?? rate),
        lrdRoundingStep: Number(savedRate?.lrdRoundingStep ?? lrdRoundingStep),
        updatedByEmail: savedRate?.updatedByEmail || staff.email || null,
        updatedAt: savedRate?.createdAt || new Date().toISOString(),
        notes: savedRate?.notes || notes
      }
    };
  } catch (err) {
    return {
      status: isAbortError(err) ? 504 : 503,
      body: { error: 'Unable to update exchange rate right now.' }
    };
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (applyCors(req, res, 'GET,POST,OPTIONS') === 'ended') {
    return;
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const result = await processPosExchangeRate(req);
  return res.status(result.status).json(result.body);
}
