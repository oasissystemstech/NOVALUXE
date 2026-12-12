import type { IncomingMessage } from 'http';
import { fetchWithTimeout, getSupabaseServerConfig } from './canonicalCatalog.js';

export type AdminRole = 'admin' | 'super_admin' | 'manager' | 'cashier' | 'inventory_clerk';

export const POS_CHECKOUT_ROLES = new Set<AdminRole>([
  'super_admin',
  'admin',
  'manager',
  'cashier'
]);

export const CATALOG_ADMIN_ROLES = new Set<AdminRole>([
  'super_admin',
  'admin',
  'manager'
]);

export const INVENTORY_ADJUST_ROLES = new Set<AdminRole>([
  'super_admin',
  'admin',
  'manager',
  'inventory_clerk'
]);

export interface VerifiedAdminIdentity {
  authorized: boolean;
  authMethod?: 'supabase_jwt';
  role?: AdminRole;
  email?: string;
  fullName?: string;
  userId?: string;
  reason?: string;
  configError?: boolean;
}

export function extractBearerToken(req: IncomingMessage): string | null {
  const authHeader = req.headers['authorization'];
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.substring(7).trim();
    return token || null;
  }
  return null;
}

const VALID_PROFILE_ROLES = new Set<AdminRole>([
  'super_admin',
  'admin',
  'manager',
  'cashier',
  'inventory_clerk'
]);

export async function verifyAdminRequest(
  req: IncomingMessage,
  envSource: Record<string, string | undefined> = process.env
): Promise<VerifiedAdminIdentity> {
  const token = extractBearerToken(req);
  if (!token) {
    return { authorized: false, reason: 'Missing individual Supabase Auth Authorization token.' };
  }

  // Strictly require Supabase Auth JWT format (3 segments separated by dots)
  const isJwtFormat = token.split('.').length === 3;
  if (!isJwtFormat) {
    return {
      authorized: false,
      reason: 'Legacy session tokens are not accepted. Individual Supabase Auth JWT is required.'
    };
  }

  // Check Supabase Auth JWT + active public.admin_profiles authorization (fail-closed)
  const sbConfig = getSupabaseServerConfig(envSource);
  if (!sbConfig.url || (!sbConfig.anonKey && !sbConfig.apiKey)) {
    return {
      authorized: false,
      configError: true,
      reason: 'Supabase server configuration is missing required URL and API keys.'
    };
  }

  const candidateKeys = [sbConfig.anonKey, sbConfig.serviceRoleKey].filter(
    (k, idx, arr): k is string => Boolean(k) && arr.indexOf(k) === idx
  );
  if (candidateKeys.length === 0 && sbConfig.apiKey) {
    candidateKeys.push(sbConfig.apiKey);
  }

  try {
    let userResp: Response | null = null;
    let workingApiKey = candidateKeys[0] || '';
    let lastAuthErrMsg = '';
    let allFailedWithInvalidApiKey = true;

    for (const key of candidateKeys) {
      const resp = await fetchWithTimeout(
        `${sbConfig.url}/auth/v1/user`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            apikey: key
          }
        },
        8000
      );

      if (resp.ok) {
        userResp = resp;
        workingApiKey = key;
        allFailedWithInvalidApiKey = false;
        break;
      }

      const errBody = await resp.json().catch(() => ({}));
      const errMsg = String(
        errBody?.msg || errBody?.message || errBody?.error_description || errBody?.error || ''
      ).trim();
      lastAuthErrMsg = errMsg;

      const isApiKeyErr =
        errMsg.toLowerCase().includes('invalid api key') ||
        errMsg.toLowerCase().includes('no api key');
      if (!isApiKeyErr) {
        allFailedWithInvalidApiKey = false;
        userResp = resp;
        break;
      }
    }

    if (!userResp || !userResp.ok) {
      if (allFailedWithInvalidApiKey && lastAuthErrMsg) {
        return {
          authorized: false,
          configError: true,
          reason:
            'Supabase server API key (SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY) was rejected by Supabase Auth (Invalid API key). Verify the server environment keys match your Supabase project.'
        };
      }
      const isExpired = lastAuthErrMsg.toLowerCase().includes('expired');
      return {
        authorized: false,
        reason: isExpired
          ? 'Invalid or expired Supabase Auth session token. Please refresh or sign in again.'
          : 'Invalid or expired Supabase Auth session token.'
      };
    }

    const user = await userResp.json();
    if (!user?.id) {
      return { authorized: false, reason: 'Could not resolve user identity from Supabase Auth.' };
    }

    const profileResp = await fetchWithTimeout(
      `${sbConfig.url}/rest/v1/admin_profiles?user_id=eq.${encodeURIComponent(user.id)}&select=role,full_name,email,is_active`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: workingApiKey
        }
      },
      8000
    );

    if (!profileResp.ok) {
      const errBody = await profileResp.json().catch(() => ({}));
      const errCode = String(errBody?.code || '');
      const errMsg = String(errBody?.message || '');
      if (errCode === '42703' || errMsg.includes('is_active')) {
        return {
          authorized: false,
          configError: true,
          reason: 'Staff profile verification requires database migration 20261120_pos_physical_checkout.sql (missing is_active column).'
        };
      }
      return {
        authorized: false,
        reason: 'Failed to verify active staff profile in Supabase.'
      };
    }

    const profiles = await profileResp.json().catch(() => []);
    if (!Array.isArray(profiles) || profiles.length === 0) {
      return {
        authorized: false,
        reason: 'This user account is not assigned an active NOVALUXE staff profile.'
      };
    }

    const activeProfiles = profiles.filter((p: any) => p?.is_active === true);
    if (activeProfiles.length === 0) {
      return {
        authorized: false,
        reason: 'This staff account has been deactivated or lacks active status.'
      };
    }

    const priorityOrder: AdminRole[] = ['super_admin', 'admin', 'manager', 'cashier', 'inventory_clerk'];
    for (const role of priorityOrder) {
      const matched = activeProfiles.find((p: any) => p?.role === role && VALID_PROFILE_ROLES.has(p.role));
      if (matched) {
        return {
          authorized: true,
          authMethod: 'supabase_jwt',
          role,
          email: matched.email || user.email || '',
          fullName: matched.full_name || user.user_metadata?.full_name || user.email || '',
          userId: user.id
        };
      }
    }

    return { authorized: false, reason: 'Assigned staff role is not recognized.' };
  } catch {
    return { authorized: false, reason: 'Failed to verify administrator token against Supabase Auth.' };
  }
}

export async function requireIndividualStaffAuth(
  req: IncomingMessage,
  envSource: Record<string, string | undefined> = process.env,
  allowedRoles: Set<AdminRole> = POS_CHECKOUT_ROLES
): Promise<
  | {
      ok: true;
      identity: VerifiedAdminIdentity & {
        authMethod: 'supabase_jwt';
        userId: string;
        role: AdminRole;
      };
    }
  | { ok: false; status: number; error: string }
> {
  const identity = await verifyAdminRequest(req, envSource);
  if (!identity.authorized || !identity.role) {
    return {
      ok: false,
      status: identity.configError ? 503 : 401,
      error: identity.reason || 'Individual staff authentication is required.'
    };
  }

  if (identity.authMethod !== 'supabase_jwt' || !identity.userId) {
    return {
      ok: false,
      status: 403,
      error: 'Individual Supabase Auth staff sign-in is required for all administrative actions.'
    };
  }

  if (!allowedRoles.has(identity.role)) {
    return {
      ok: false,
      status: 403,
      error: `Role '${identity.role}' is not authorized to perform this action.`
    };
  }

  return {
    ok: true,
    identity: {
      ...identity,
      authMethod: 'supabase_jwt',
      userId: identity.userId,
      role: identity.role
    }
  };
}
