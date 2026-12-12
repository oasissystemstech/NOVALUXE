import type { IncomingMessage, ServerResponse } from 'http';
import {
  buildSupabaseServiceHeaders,
  fetchWithTimeout,
  getSupabaseServerConfig,
  isAbortError,
  readJsonBody
} from '../_lib/canonicalCatalog.js';
import { applyCors } from '../_lib/cors.js';
import { CATALOG_ADMIN_ROLES, requireIndividualStaffAuth } from '../_lib/adminAuth.js';

interface VercelRequest extends IncomingMessage {
  body?: any;
}

interface VercelResponse extends ServerResponse {
  status: (code: number) => VercelResponse;
  json: (data: any) => VercelResponse;
}

const ORDER_REF_REGEX = /^[A-Z0-9-]{6,64}$/;
const ALLOWED_BODY_KEYS = new Set([
  'action',
  'orderReference',
  'targetStatus',
  'reason',
  'paymentReference'
]);

export async function processPosVoid(
  req: VercelRequest,
  envSource: Record<string, string | undefined> = process.env,
  fetchImpl: typeof fetchWithTimeout = fetchWithTimeout
): Promise<{ status: number; body: Record<string, any> }> {
  const staffAuth = await requireIndividualStaffAuth(req, envSource, CATALOG_ADMIN_ROLES);
  if (!staffAuth.ok) {
    return {
      status: staffAuth.status,
      body: { error: staffAuth.error }
    };
  }
  const staff = staffAuth.identity;

  const sb = getSupabaseServerConfig(envSource);
  if (!sb.url || !sb.hasServiceRole || !sb.serviceRoleKey) {
    return {
      status: 503,
      body: {
        error:
          sb.serviceRoleKeyError ||
          'POS void/verification requires SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY) to execute audited database transactions.'
      }
    };
  }

  const payload = await readJsonBody(req);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { status: 400, body: { error: 'Request payload must be a JSON object.' } };
  }

  for (const key of Object.keys(payload)) {
    if (!ALLOWED_BODY_KEYS.has(key)) {
      return { status: 400, body: { error: `Unexpected field '${key}' in POS void request.` } };
    }
  }

  const action = String(payload.action || 'void').trim().toLowerCase();
  const orderReference = String(payload.orderReference || '').trim().toUpperCase();
  if (!ORDER_REF_REGEX.test(orderReference)) {
    return { status: 400, body: { error: 'A valid orderReference is required.' } };
  }

  const headers = buildSupabaseServiceHeaders(sb.serviceRoleKey);

  try {
    if (action === 'verify_payment') {
      const paymentReference = payload.paymentReference
        ? String(payload.paymentReference).trim().slice(0, 120)
        : null;

      const rpcResp = await fetchImpl(
        `${sb.url}/rest/v1/rpc/verify_order_payment`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            p_order_reference: orderReference,
            p_payment_reference: paymentReference,
            p_staff_user_id: staff.userId,
            p_staff_email: staff.email || ''
          })
        },
        12_000
      );

      const rpcBody = await rpcResp.json().catch(() => null);
      if (!rpcResp.ok) {
        const errCode = String(rpcBody?.code || '');
        const errMsg = String(rpcBody?.message || rpcBody?.error || '').trim();
        if (
          errCode === 'PGRST202' ||
          (errCode === '42883' && errMsg.toLowerCase().includes('verify_order_payment'))
        ) {
          return {
            status: 503,
            body: {
              error:
                'Payment verification function (verify_order_payment) is not deployed yet. Run migration 20261212_pos_only_deployment.sql in Supabase SQL Editor.'
            }
          };
        }
        return {
          status: rpcResp.status >= 400 ? rpcResp.status : 400,
          body: { error: errMsg || 'Failed to verify POS order payment.' }
        };
      }

      return { status: 200, body: { success: true, order: rpcBody } };
    }

    if (action !== 'void' && action !== 'refund') {
      return { status: 400, body: { error: `Unsupported POS void action '${action}'.` } };
    }

    const rawTarget = payload.targetStatus
      ? String(payload.targetStatus).trim()
      : action === 'refund'
        ? 'Refunded'
        : 'Voided';
    if (rawTarget !== 'Voided' && rawTarget !== 'Refunded') {
      return { status: 400, body: { error: 'targetStatus must be Voided or Refunded.' } };
    }

    const reason = String(payload.reason || '').trim();
    if (reason.length < 3 || reason.length > 300) {
      return {
        status: 400,
        body: { error: 'A clear void or refund reason (3-300 characters) is required.' }
      };
    }

    const rpcResp = await fetchImpl(
      `${sb.url}/rest/v1/rpc/void_pos_order`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          p_order_reference: orderReference,
          p_target_status: rawTarget,
          p_reason: reason,
          p_staff_user_id: staff.userId,
          p_staff_email: staff.email || ''
        })
      },
      12_000
    );

    const rpcBody = await rpcResp.json().catch(() => null);
    if (!rpcResp.ok) {
      const errCode = String(rpcBody?.code || '');
      const errMsg = String(rpcBody?.message || rpcBody?.error || '').trim();
      if (
        errCode === 'PGRST202' ||
        (errCode === '42883' && errMsg.toLowerCase().includes('void_pos_order'))
      ) {
        return {
          status: 503,
          body: {
            error:
              'POS void function (void_pos_order) is not deployed yet. Run migration 20261212_pos_only_deployment.sql in Supabase SQL Editor.'
          }
        };
      }
      if (errCode === '23505') {
        return {
          status: 409,
          body: { error: errMsg || 'This POS receipt has already been voided or refunded.' }
        };
      }
      return {
        status: rpcResp.status >= 400 ? rpcResp.status : 400,
        body: { error: errMsg || 'Failed to void POS transaction.' }
      };
    }

    return { status: 200, body: { success: true, voidedOrder: rpcBody } };
  } catch (err) {
    if (isAbortError(err)) {
      return { status: 504, body: { error: 'Timed out waiting for POS void confirmation.' } };
    }
    return { status: 503, body: { error: 'Unable to reach Supabase database for POS void/verification.' } };
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (applyCors(req, res, 'POST,OPTIONS') === 'ended') {
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const result = await processPosVoid(req);
  return res.status(result.status).json(result.body);
}
