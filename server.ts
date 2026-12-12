import 'dotenv/config';
import dotenv from 'dotenv';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { applyCors } from './api/_lib/cors.js';
import { processOrderLookup } from './api/orders/lookup.js';
import { processCheckoutOrder } from './api/orders/checkout.js';
import { processSignedStorageRequest } from './api/admin/storage-sign.js';
import { processAdminPersist } from './api/admin/persist.js';
import { processAdminLogin } from './api/admin/login.js';
import { processAdminVerify } from './api/admin/verify.js';
import { processAnalyzeProduct } from './api/admin/analyze-product.js';
import { processPosCheckout } from './api/pos/checkout.js';
import { processPosExchangeRate } from './api/pos/exchange-rate.js';
import { processPosVoid } from './api/pos/void.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env.local without overriding platform/system environment secrets
const envLocalPath = path.resolve(__dirname, '.env.local');
if (fs.existsSync(envLocalPath)) {
  dotenv.config({ path: envLocalPath, override: false });
}

function sendJson(
  res: Response,
  status: number,
  body: Record<string, any>,
  headers?: Record<string, string>
) {
  if (headers) {
    for (const [k, v] of Object.entries(headers)) {
      res.setHeader(k, v);
    }
  }
  return res.status(status).json(body);
}

export function createApiRouter() {
  const router = express.Router();

  router.use(express.json({ limit: '5mb' }));
  router.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    if (err && (err.type === 'entity.parse.failed' || err instanceof SyntaxError)) {
      return res.status(400).json({ error: 'Malformed JSON request body.' });
    }
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request payload is too large.' });
    }
    return next(err);
  });

  router.all('/orders/lookup', async (req: Request, res: Response) => {
    if (applyCors(req, res, 'POST,OPTIONS', process.env) === 'ended') return;
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method Not Allowed' });
    const result = await processOrderLookup(req as any, process.env);
    return sendJson(res, result.status, result.body, result.headers);
  });

  router.all('/orders/checkout', async (req: Request, res: Response) => {
    if (applyCors(req, res, 'POST,OPTIONS', process.env) === 'ended') return;
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method Not Allowed' });
    const result = await processCheckoutOrder(req as any, process.env);
    return sendJson(res, result.status, result.body, result.headers);
  });

  router.all('/pos/checkout', async (req: Request, res: Response) => {
    if (applyCors(req, res, 'GET,POST,OPTIONS', process.env) === 'ended') return;
    if (req.method !== 'GET' && req.method !== 'POST') {
      return sendJson(res, 405, { error: 'Method Not Allowed' });
    }
    const result = await processPosCheckout(req as any, process.env);
    return sendJson(res, result.status, result.body);
  });

  router.all('/pos/exchange-rate', async (req: Request, res: Response) => {
    if (applyCors(req, res, 'GET,POST,OPTIONS', process.env) === 'ended') return;
    if (req.method !== 'GET' && req.method !== 'POST') {
      return sendJson(res, 405, { error: 'Method Not Allowed' });
    }
    const result = await processPosExchangeRate(req as any, process.env);
    return sendJson(res, result.status, result.body);
  });

  router.all('/pos/void', async (req: Request, res: Response) => {
    if (applyCors(req, res, 'POST,OPTIONS', process.env) === 'ended') return;
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method Not Allowed' });
    const result = await processPosVoid(req as any, process.env);
    return sendJson(res, result.status, result.body);
  });

  router.all('/admin/storage-sign', async (req: Request, res: Response) => {
    if (applyCors(req, res, 'POST,OPTIONS', process.env) === 'ended') return;
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method Not Allowed' });
    const result = await processSignedStorageRequest(req as any, process.env);
    return sendJson(res, result.status, result.body);
  });

  router.all('/admin/persist', async (req: Request, res: Response) => {
    if (applyCors(req, res, 'GET,POST,OPTIONS', process.env) === 'ended') return;
    if (req.method !== 'GET' && req.method !== 'POST') {
      return sendJson(res, 405, { error: 'Method Not Allowed' });
    }
    const result = await processAdminPersist(req as any, process.env);
    return sendJson(res, result.status, result.body);
  });

  router.all('/admin/login', async (req: Request, res: Response) => {
    if (applyCors(req, res, 'POST,OPTIONS', process.env) === 'ended') return;
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method Not Allowed' });
    await processAdminLogin(req as any, res as any);
  });

  router.all('/admin/verify', async (req: Request, res: Response) => {
    if (applyCors(req, res, 'GET,POST,OPTIONS', process.env) === 'ended') return;
    if (req.method !== 'GET' && req.method !== 'POST') {
      return sendJson(res, 405, { error: 'Method Not Allowed' });
    }
    const result = await processAdminVerify(req as any, process.env);
    return sendJson(res, result.status, result.body);
  });

  router.all('/admin/analyze-product', async (req: Request, res: Response) => {
    if (applyCors(req, res, 'POST,OPTIONS', process.env) === 'ended') return;
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method Not Allowed' });
    const result = await processAnalyzeProduct(req as any, process.env);
    return sendJson(res, result.status, result.body);
  });

  // Never allow unknown /api/* paths to fall through to SPA HTML
  router.use((_req: Request, res: Response) => {
    return res.status(404).json({ error: 'API endpoint not found.' });
  });

  router.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (!res.headersSent) {
      return res.status(500).json({ error: err?.message || 'Internal API server error.' });
    }
  });

  return router;
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Always mount /api/* first so API requests return JSON, never index.html
  app.use('/api', createApiRouter());

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req: Request, res: Response) => {
      if (fs.existsSync(indexHtmlPath)) {
        return res.sendFile(indexHtmlPath);
      }
      return res.status(503).send('Application build not found. Run npm run build first.');
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NOVALUXE server listening on http://0.0.0.0:${PORT} (${isProd ? 'production' : 'development'})`);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  startServer().catch(err => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
