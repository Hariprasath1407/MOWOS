import 'dotenv/config';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { getDb } from './server/db.ts';
import { seedDatabase } from './server/seed.ts';
import { publicRoutes } from './server/routes/publicRoutes.ts';
import { adminRoutes } from './server/routes/adminRoutes.ts';
import { backofficeRoutes } from './server/routes/backofficeRoutes.ts';
import { registerSseClient } from './server/realtime.ts';

export function createApp() {
  const db = getDb();
  seedDatabase(db);

  const app = express();
  app.disable('x-powered-by');
  if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    next();
  });
  app.use(express.json({ limit: '1mb' }));

  // Per-process rate limits. Keep the Render service to one instance while using SQLite.
  const requestBuckets = new Map<string, { count: number; resetAt: number }>();
  const limiter = (limit: number, windowMs: number) => (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const now = Date.now();
    const key = `${req.baseUrl}${req.path}:${req.ip}`;
    const current = requestBuckets.get(key);
    if (!current || current.resetAt <= now) requestBuckets.set(key, { count: 1, resetAt: now + windowMs });
    else current.count += 1;
    const bucket = requestBuckets.get(key)!;
    if (bucket.count > limit) {
      res.status(429).json({ error: 'Too many requests. Please try again later.' });
      return;
    }
    next();
  };
  app.use('/api/public', limiter(120, 60_000));
  app.use('/api/auth/login', limiter(10, 15 * 60_000));
  app.use('/api/auth/bootstrap', limiter(5, 15 * 60_000));

  // SSE Real-time Stream
  app.get('/api/events', (req, res) => {
    const channel = String(req.query.channel || 'all');
    const cleanup = registerSseClient(res, channel);
    req.on('close', cleanup);
  });

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'MOW OS', business: 'MEALS ON WHEELS' });
  });

  app.use('/api/public', publicRoutes);
  app.use('/api', adminRoutes);
  app.use('/api', backofficeRoutes);

  return app;
}

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (isProd) {
    if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) throw new Error('Set SESSION_SECRET to a random value of at least 32 characters.');
    if (!process.env.MOW_ADMIN_PASSWORD || process.env.MOW_ADMIN_PASSWORD.length < 12) throw new Error('Set MOW_ADMIN_PASSWORD to a unique password of at least 12 characters.');
    const publicUrl = process.env.APP_URL || process.env.RENDER_EXTERNAL_URL;
    if (!publicUrl || !publicUrl.startsWith('https://')) throw new Error('A public HTTPS URL must be available through APP_URL or RENDER_EXTERNAL_URL.');
  }
  const app = createApp();
  const PORT = Number(process.env.PORT || 3000);

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MOW OS server listening on http://localhost:${PORT}`);
  });
}

// Only start HTTP listener when executed directly (allows Vitest to import createApp)
if (process.env.VITEST !== 'true') {
  startServer().catch((err) => {
    console.error('Failed to start MOW OS server:', err);
    process.exit(1);
  });
}
