import type { IncomingMessage } from 'http';
import crypto from 'crypto';

export function cleanEnv(val: unknown, fallback: string): string {
  if (!val || typeof val !== 'string') return fallback;
  const cleaned = val.trim().replace(/^["']|["']$/g, '').trim();
  return cleaned || fallback;
}

function isPublishableOrAnonKey(key: string): boolean {
  if (!key) return false;
  if (key.startsWith('sb_publishable_')) return true;
  const parts = key.split('.');
  if (parts.length === 3) {
    try {
      const payloadJson = Buffer.from(
        parts[1].replace(/-/g, '+').replace(/_/g, '/'),
        'base64'
      ).toString('utf8');
      const payload = JSON.parse(payloadJson);
      if (payload?.role === 'anon') return true;
    } catch {
      // Not a decodable JWT payload; leave validation to Supabase
    }
  }
  return false;
}

export function buildSupabaseServiceHeaders(
  serviceRoleKey: string,
  extraHeaders?: Record<string, string>
): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: serviceRoleKey,
    ...(extraHeaders || {})
  };
  // Modern Supabase secret keys (sb_secret_...) are NOT JWTs and must be sent via `apikey` only.
  // Legacy service_role JWT keys require both `apikey` and `Authorization: Bearer`.
  if (!serviceRoleKey.startsWith('sb_secret_')) {
    headers.Authorization = `Bearer ${serviceRoleKey}`;
  }
  return headers;
}

export function getSupabaseServerConfig(envSource: Record<string, string | undefined> = process.env) {
  const rawUrl = cleanEnv(envSource.SUPABASE_URL || envSource.VITE_SUPABASE_URL, '');
  const url = rawUrl.replace(/\/rest\/v1\/?$/, '').replace(/\/+$/, '');
  const rawServiceKey = cleanEnv(
    envSource.SUPABASE_SERVICE_ROLE_KEY || envSource.SUPABASE_SECRET_KEY,
    ''
  );
  const anonKey = cleanEnv(
    envSource.SUPABASE_ANON_KEY ||
      envSource.VITE_SUPABASE_ANON_KEY ||
      envSource.SUPABASE_PUBLISHABLE_KEY ||
      envSource.VITE_SUPABASE_PUBLISHABLE_KEY,
    ''
  );

  const isWrongKeyType = isPublishableOrAnonKey(rawServiceKey);
  const serviceRoleKey = isWrongKeyType ? '' : rawServiceKey;
  const serviceRoleKeyError = isWrongKeyType
    ? 'SUPABASE_SERVICE_ROLE_KEY is currently set to a public/publishable key (sb_publishable_... or anon key). Replace it in Settings -> Secrets (and your hosting environment) with your Supabase Secret key (sb_secret_...) or legacy service_role key.'
    : null;

  return {
    url,
    apiKey: serviceRoleKey || anonKey,
    serviceRoleKey,
    anonKey,
    hasServiceRole: Boolean(serviceRoleKey),
    serviceRoleKeyError,
    isConfigured: Boolean(url && (serviceRoleKey || anonKey))
  };
}

export function getClientIp(req: IncomingMessage): string {
  const vercelFwd = req.headers['x-vercel-forwarded-for'];
  if (typeof vercelFwd === 'string' && vercelFwd.trim()) {
    return vercelFwd.split(',')[0].trim();
  }
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim();
  }
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  if (Array.isArray(xff) && xff.length > 0) {
    return String(xff[0]).split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

const EPHEMERAL_RATE_LIMIT_SALT = crypto.randomBytes(32).toString('hex');

export function hashClientIp(ip: string, envSource: Record<string, string | undefined> = process.env): string {
  const salt =
    cleanEnv(envSource.RATE_LIMIT_SALT, '') ||
    cleanEnv(envSource.ADMIN_SESSION_SECRET, '') ||
    EPHEMERAL_RATE_LIMIT_SALT;
  return crypto.createHmac('sha256', salt).update(ip || 'unknown').digest('hex').slice(0, 32);
}

export async function readJsonBody(req: IncomingMessage & { body?: any }): Promise<Record<string, any>> {
  const body = req.body;
  if (typeof body === 'string') {
    try {
      return JSON.parse(body || '{}');
    } catch {
      return {};
    }
  }
  if (body && typeof body === 'object' && Object.keys(body).length > 0) {
    return body;
  }
  try {
    const chunks: Buffer[] = [];
    for await (const chunk of req as any) {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    }
    if (chunks.length > 0) {
      return JSON.parse(Buffer.concat(chunks).toString('utf-8') || '{}');
    }
  } catch {
    return {};
  }
  return {};
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 10_000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }
}

export function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: string }).name;
  return name === 'AbortError' || name === 'TimeoutError';
}
