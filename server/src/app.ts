import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Express, NextFunction, Request, Response } from 'express';
import session from 'express-session';
import { appConfig, platformEnv, REPO_ROOT } from './config.js';
import { getDb } from './db.js';
import { getCsrfToken } from './middleware/csrf.js';
import { createAdminRouter } from './routes/admin.js';
import { createAuthRouter, createLegacyAuthRouter } from './routes/auth.js';
import { createExternalApiRouter } from './routes/api.js';
import { createInstallRouter } from './routes/install.js';
import { createPublicRouter } from './routes/public.js';
import { createQrRouter } from './routes/qr.js';
import { createRedirectRouter } from './routes/redirect.js';
import { createUserRouter } from './routes/user.js';
import type { DbClient } from './types.js';

const FRONTEND_DIST = path.join(REPO_ROOT, 'frontend', 'dist');
const IMG_ROOT = path.join(REPO_ROOT, 'img');
const SPA_INDEX = path.join(FRONTEND_DIST, 'index.html');

function sessionSecret(): string {
  const configured = appConfig('SESSION_SECRET');
  if (configured && configured.length >= 16) {
    return configured;
  }
  // Ephemeral fallback keeps local runs working; production should set SESSION_SECRET.
  return crypto.randomBytes(32).toString('hex');
}

function trustProxySetting(): boolean | number | string {
  const raw = platformEnv('TRUST_PROXY', '1');
  if (raw === '' || raw === '0' || raw.toLowerCase() === 'false') {
    return false;
  }
  if (raw === '1' || raw.toLowerCase() === 'true') {
    return 1;
  }
  const numeric = Number.parseInt(raw, 10);
  if (Number.isFinite(numeric) && numeric > 0) {
    return numeric;
  }
  return raw;
}

function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
}

function spaHtml(): string {
  if (fs.existsSync(SPA_INDEX)) {
    return fs.readFileSync(SPA_INDEX, 'utf8');
  }
  return (
    '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>AzureKiln Link</title></head><body><div id="app"></div>' +
    '<p style="font-family:system-ui;padding:24px">前端尚未构建，请运行 <code>npm run build:frontend</code>。</p>' +
    '</body></html>'
  );
}

export function createApp(dbOverride?: DbClient): Express {
  const resolveDb = (): DbClient => dbOverride ?? getDb();
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', trustProxySetting());
  app.use(securityHeaders);
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));
  app.use(
    session({
      name: 'ak.sid',
      secret: sessionSecret(),
      resave: false,
      saveUninitialized: false,
      rolling: true,
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: 'auto',
        path: '/',
        maxAge: 1000 * 60 * 60 * 24 * 7,
      },
    })
  );

  // Health probes intentionally avoid touching the database.
  const healthHandler = (_req: Request, res: Response): void => {
    res.type('text/plain').send('ok');
  };
  app.get('/health', healthHandler);
  app.get('/health.php', healthHandler);
  app.get('/api/health', healthHandler);

  app.get('/api/csrf', (req, res) => {
    res.json({ csrfToken: getCsrfToken(req) });
  });

  app.use('/img', express.static(IMG_ROOT, { index: false, fallthrough: true, maxAge: '7d' }));

  app.use('/api', createPublicRouter(resolveDb));
  app.use('/api/auth', createAuthRouter(resolveDb));
  app.use('/api/me', createUserRouter(resolveDb));
  app.use('/api/admin', createAdminRouter(resolveDb));
  app.use(createQrRouter());
  app.use(createInstallRouter());
  app.use(createExternalApiRouter(resolveDb));
  app.use(createLegacyAuthRouter(resolveDb));
  app.use(createRedirectRouter(resolveDb));

  if (fs.existsSync(FRONTEND_DIST)) {
    app.use(
      express.static(FRONTEND_DIST, {
        index: false,
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
  }

  app.use('/api', (req, res) => {
    res.status(404).json({ success: false, error: 'API endpoint not found.' });
  });

  const LEGACY_SPA_PATHS = new Set<string>([
    '/index.php',
    '/about.php',
    '/api-about.php',
    '/contact.php',
    '/tos.php',
    '/statics.php',
    '/stats.php',
    '/account.php',
    '/my-links.php',
    '/404.php',
    '/install/index.html',
    '/admin/index.php',
    '/admin/login.php',
    '/admin/links.php',
    '/admin/users.php',
    '/admin/blocked-domains.php',
    '/admin/audit.php',
    '/admin/settings.php',
  ]);

  // SPA history fallback.
  app.get('*', (req, res, next) => {
    const isLegacySpa = LEGACY_SPA_PATHS.has(req.path);
    if (
      req.method !== 'GET' ||
      req.path.startsWith('/api/') ||
      (!isLegacySpa && path.extname(req.path) !== '') ||
      req.path.startsWith('/img/') ||
      req.path.startsWith('/qr/')
    ) {
      next();
      return;
    }
    res.type('text/html; charset=utf-8').send(spaHtml());
  });

  app.use((req, res) => {
    if (req.path.startsWith('/api/')) {
      res.status(404).json({ success: false, error: 'Not found.' });
      return;
    }
    res.status(404).type('text/html; charset=utf-8').send(spaHtml());
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal Server Error.';
    console.error('[server] Unhandled error:', message);
    if (res.headersSent) {
      return;
    }
    res.status(500).json({
      success: false,
      error: platformEnv('APP_DEBUG') === '1' ? message : 'Internal Server Error.',
    });
  });

  return app;
}
