import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { REPO_ROOT } from '../config.js';
import { ensurePlatformSchema } from '../schema.js';
import { rateLimitAllow, recordClickEvent } from '../services/platform.js';
import { computeEffectiveStatus } from '../services/shortlink.js';
import { verifyPassword } from '../services/password.js';
import { shortLinkUrl } from '../services/url.js';
import type { AdsRow, DbClient, LinkRow, SettingsRow } from '../types.js';

const ALIAS_ROUTE_PATTERN = /^[A-Za-z0-9_-]{1,16}$/;

const RESERVED_PATH_SEGMENTS = new Set<string>([
  'admin',
  'api',
  'api.php',
  'link.php',
  'health',
  'health.php',
  'account',
  'account.php',
  'my-links',
  'my-links.php',
  'stats',
  'stats.php',
  'statics',
  'statics.php',
  'contact',
  'contact.php',
  'about',
  'about.php',
  'api-about',
  'api-about.php',
  'tos',
  'tos.php',
  'create',
  'create.php',
  'index.php',
  '404.php',
  'install',
  'qr',
  'img',
  'css',
  'js',
  'font',
  'assets',
  'favicon.ico',
  'robots.txt',
  'api-docs',
  'r',
]);

function serializeForInlineScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

const SPA_INDEX_PATH = path.join(REPO_ROOT, 'frontend', 'dist', 'index.html');

function buildSpaHtml(payload: Record<string, unknown> | null): string {
  const injection =
    payload === null
      ? ''
      : `<script>window.__AK_REDIRECT__=${serializeForInlineScript(payload)};</script>`;

  if (fs.existsSync(SPA_INDEX_PATH)) {
    const template = fs.readFileSync(SPA_INDEX_PATH, 'utf8');
    if (injection === '') {
      return template;
    }
    if (template.includes('</head>')) {
      return template.replace('</head>', `${injection}</head>`);
    }
    return `${injection}${template}`;
  }

  return (
    '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    `<title>AzureKiln Link</title>${injection}</head><body class="ak-no-anim">` +
    '<div id="app"></div>' +
    '</body></html>'
  );
}

type CheckOutcome =
  | { kind: 'ok'; link: LinkRow; settings: SettingsRow | null }
  | { kind: 'error'; status: number; message: string; settings: SettingsRow | null };

export function createRedirectRouter(getDb: () => DbClient): Router {
  const router = Router();

  async function loadSettings(db: DbClient): Promise<SettingsRow | null> {
    const rows = await db.query<SettingsRow>('SELECT * FROM settings LIMIT 1');
    return rows[0] ?? null;
  }

  async function loadAds(db: DbClient): Promise<AdsRow | null> {
    const rows = await db.query<AdsRow>('SELECT * FROM ads LIMIT 1');
    return rows[0] ?? null;
  }

  /** Read-only state check: no rate-limit accounting and no click counting. */
  async function checkLink(db: DbClient, alias: string): Promise<CheckOutcome> {
    const settings = await loadSettings(db);
    if (alias === '') {
      return { kind: 'error', status: 404, message: '找不到您跳转的链接', settings };
    }
    const rows = await db.query<LinkRow>('SELECT * FROM links WHERE BINARY link = ? LIMIT 1', [
      alias,
    ]);
    const link = rows[0];
    if (!link || !link.URL) {
      return { kind: 'error', status: 404, message: '找不到您跳转的链接', settings };
    }
    const effective = computeEffectiveStatus(link);
    if (effective === 'paused') {
      return { kind: 'error', status: 410, message: '这个短链当前已暂停使用。', settings };
    }
    if (effective === 'expired') {
      return { kind: 'error', status: 410, message: '这个短链已经过期。', settings };
    }
    if (effective === 'limit_reached') {
      return { kind: 'error', status: 410, message: '这个短链的访问次数已用完。', settings };
    }
    return { kind: 'ok', link, settings };
  }

  function sendErrorPage(res: Response, status: number, message: string, ad2 = ''): void {
    res
      .status(status)
      .type('text/html; charset=utf-8')
      .send(
        buildSpaHtml({
          kind: 'error',
          httpStatus: status,
          errorMessage: message,
          ads: ad2 ? { ad2 } : undefined,
        })
      );
  }

  function sendPasswordGate(res: Response, alias: string, invalidPassword: boolean): void {
    res
      .status(200)
      .type('text/html; charset=utf-8')
      .send(buildSpaHtml({ kind: 'password_required', alias, invalidPassword }));
  }

  function sendSplashPage(
    res: Response,
    link: LinkRow,
    settings: SettingsRow | null,
    ads: AdsRow | null
  ): void {
    const waitSeconds = Number(settings?.wait ?? 3);
    res
      .status(200)
      .type('text/html; charset=utf-8')
      .send(
        buildSpaHtml({
          kind: 'splash',
          alias: link.link,
          targetUrl: link.URL,
          waitSeconds: Number.isFinite(waitSeconds) ? waitSeconds : 3,
          ads: { ad3: ads?.ad3 ?? '', ad4: ads?.ad4 ?? '' },
        })
      );
  }

  function splashEnabled(settings: SettingsRow | null): boolean {
    return Number(settings?.redirect ?? 0) === 1;
  }

  async function countHit(
    db: DbClient,
    req: Request,
    link: LinkRow
  ): Promise<boolean> {
    const result = await db.execute(
      `UPDATE links SET hits = hits + 1, last_visit = NOW()
       WHERE id = ?
         AND (status = 'active' OR status IS NULL)
         AND (expires_at IS NULL OR expires_at > NOW())
         AND (max_hits IS NULL OR hits < max_hits)`,
      [Number(link.id)]
    );
    if (result.affectedRows !== 1) {
      return false;
    }
    await recordClickEvent(db, req, Number(link.id));
    return true;
  }

  /** Full browser-serving path for /:alias and /link.php?id=:alias. */
  async function serveAlias(req: Request, res: Response, alias: string): Promise<void> {
    const db = getDb();
    await ensurePlatformSchema(db);

    const outcome = await checkLink(db, alias);
    if (outcome.kind === 'error') {
      const ads = await loadAds(db);
      sendErrorPage(res, outcome.status, outcome.message, ads?.ad2 ?? '');
      return;
    }
    const { link, settings } = outcome;

    if (!(await rateLimitAllow(db, req, 'redirect', 300, 600, `link-${link.id}`))) {
      const ads = await loadAds(db);
      sendErrorPage(res, 429, '访问过于频繁，请稍后再试。', ads?.ad2 ?? '');
      return;
    }

    const storedPass = String(link.pass ?? '');
    if (storedPass !== '') {
      const submitted =
        typeof req.body?.txtpass === 'string'
          ? req.body.txtpass
          : typeof req.query.txtpass === 'string'
            ? req.query.txtpass
            : '';
      if (submitted === '' || !(await verifyPassword(submitted, storedPass, true))) {
        sendPasswordGate(res, alias, submitted !== '');
        return;
      }
    }

    if (!(await countHit(db, req, link))) {
      sendErrorPage(res, 410, '这个短链已达到访问限制。');
      return;
    }

    if (splashEnabled(settings)) {
      sendSplashPage(res, link, settings, await loadAds(db));
      return;
    }
    res.status(302).setHeader('Location', link.URL);
    res.end();
  }

  // ---------- JSON API used by the SPA ----------
  router.get('/api/redirect/:alias', async (req, res, next) => {
    try {
      const db = getDb();
      await ensurePlatformSchema(db);
      const alias = String(req.params.alias ?? '').trim();
      const outcome = await checkLink(db, alias);
      if (outcome.kind === 'error') {
        res.status(outcome.status).json({
          kind: 'error',
          alias,
          httpStatus: outcome.status,
          errorMessage: outcome.message,
        });
        return;
      }
      const { link, settings } = outcome;
      if (String(link.pass ?? '') !== '') {
        res.json({ kind: 'password_required', alias, invalidPassword: false });
        return;
      }
      if (splashEnabled(settings)) {
        const ads = await loadAds(db);
        res.json({
          kind: 'splash',
          alias: link.link,
          targetUrl: link.URL,
          waitSeconds: Number(settings?.wait ?? 3),
          ads: { ad3: ads?.ad3 ?? '', ad4: ads?.ad4 ?? '' },
        });
        return;
      }
      // Plain redirect: hand the SPA the canonical short URL so the browser
      // navigates through the counting path instead of double-incrementing.
      res.json({
        kind: 'redirect',
        alias: link.link,
        targetUrl: link.URL,
        shortUrl: shortLinkUrl(req, link.link),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/redirect/:alias/unlock', async (req, res, next) => {
    try {
      const db = getDb();
      await ensurePlatformSchema(db);
      const alias = String(req.params.alias ?? '').trim();
      const outcome = await checkLink(db, alias);
      if (outcome.kind === 'error') {
        res.status(outcome.status).json({ success: false, error: outcome.message });
        return;
      }
      const { link, settings } = outcome;

      if (!(await rateLimitAllow(db, req, 'redirect', 300, 600, `link-${link.id}`))) {
        res.status(429).json({ success: false, error: '访问过于频繁，请稍后再试。' });
        return;
      }

      const storedPass = String(link.pass ?? '');
      const submitted =
        typeof req.body?.password === 'string'
          ? req.body.password
          : typeof req.body?.txtpass === 'string'
            ? req.body.txtpass
            : '';
      if (storedPass !== '') {
        if (submitted === '' || !(await verifyPassword(submitted, storedPass, true))) {
          res.status(401).json({ success: false, error: '访问密码不正确。' });
          return;
        }
      }

      if (!(await countHit(db, req, link))) {
        res.status(410).json({ success: false, error: '这个短链已达到访问限制。' });
        return;
      }

      const splash = splashEnabled(settings);
      const ads = await loadAds(db);
      res.json({
        success: true,
        url: link.URL,
        splash,
        waitSeconds: splash ? Number(settings?.wait ?? 3) : 0,
        ads: { ad3: ads?.ad3 ?? '', ad4: ads?.ad4 ?? '' },
      });
    } catch (err) {
      next(err);
    }
  });

  // ---------- Legacy /link.php?id=:alias ----------
  const linkPhpHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const alias = typeof req.query.id === 'string' ? req.query.id.trim() : '';
      if (alias === '') {
        sendErrorPage(res, 404, '找不到您跳转的链接');
        return;
      }
      await serveAlias(req, res, alias);
    } catch (err) {
      next(err);
    }
  };
  router.get('/link.php', linkPhpHandler);
  router.post('/link.php', linkPhpHandler);

  // ---------- Clean /:alias ----------
  const cleanAliasHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const alias = String(req.params.alias ?? '');
      if (!ALIAS_ROUTE_PATTERN.test(alias) || RESERVED_PATH_SEGMENTS.has(alias.toLowerCase())) {
        next();
        return;
      }
      await serveAlias(req, res, alias);
    } catch (err) {
      next(err);
    }
  };
  router.get('/:alias', cleanAliasHandler);
  router.post('/:alias', cleanAliasHandler);

  return router;
}
