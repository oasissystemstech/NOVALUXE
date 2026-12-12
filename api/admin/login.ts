import type { IncomingMessage, ServerResponse } from 'http';
import { applyCors } from '../_lib/cors.js';

interface VercelRequest extends IncomingMessage {
  body?: any;
}

interface VercelResponse extends ServerResponse {
  status: (code: number) => VercelResponse;
  json: (data: any) => VercelResponse;
}

export async function processAdminLogin(
  req: VercelRequest,
  res: VercelResponse
): Promise<void> {
  if (applyCors(req, res, 'POST,OPTIONS') === 'ended') return;
  res.status(410).json({
    success: false,
    error: 'Legacy HMAC admin login is deprecated. Please sign in using Supabase Auth.'
  });
}
