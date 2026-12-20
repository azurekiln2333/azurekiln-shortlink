import { Router } from 'express';
import type { Request } from 'express';
import { platformEnv } from '../config.js';
import { ensurePlatformSchema } from '../schema.js';
import { getCsrfToken, isCsrfValid } from '../middleware/csrf.js';
import {
  auditEvent,
  rateLimitAllow,
  requestIpAddress,
} from '../services/platform.js';
import {
  getApprovedUserOrAdmin,
  getCurrentUserRecord,
  isAdminSessionActive,
} from '../services/auth.js';
import {
  computeEffectiveStatus,
  createShortLinkRecord,
} from '../services/shortlink.js';
import { oauth2Enabled } from '../services/oauth2.js';
import { sendContactMail } from '../services/mail.js';
import { publicBaseUrl, shortLinkUrl, statsUrl } from '../services/url.js';
import { formatDateValue, timeAgo } from '../services/time.js';
import type {
  AdsRow,
  DbClient,
  LinkRow,
  SettingsRow,
  UserRow,
} from '../types.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function boolEnv(value: string): boolean {
  return value === '1' || value.toLowerCase() === 'true';
}

async function loadSettings(db: DbClient): Promise<SettingsRow | null> {
  const rows = await db.query<SettingsRow>('SELECT * FROM settings LIMIT 1');
  return rows[0] ?? null;
}

async function loadAds(db: DbClient): Promise<AdsRow | null> {
  const rows = await db.query<AdsRow>('SELECT * FROM ads LIMIT 1');
  return rows[0] ?? null;
}

function splitLogoUrls(logoUrl: string): [string, string] {
  if (logoUrl.includes(';')) {
    const parts = logoUrl.split(';');
    const light = parts[0] ?? '';
    const dark = parts[1] && parts[1] !== '' ? parts[1] : light;
    return [light, dark];
  }
  return [logoUrl, logoUrl];
}

function serializeUser(user: UserRow | null) {
  if (!user) return null;
  return {
    id: Number(user.id),
    provider: user.provider,
    subject: user.subject,
    email: user.email,
    displayName: user.display_name,
    status: user.status,
    createdAt: formatDateValue(user.created_at) ?? '',
    lastLoginAt: formatDateValue(user.last_login_at),
  };
}

function serializePublicLink(req: Request, row: LinkRow) {
  const dateValue = formatDateValue(row.date) ?? '';
  const lastVisit = formatDateValue(row.last_visit) ?? '';
  return {
    id: Number(row.id),
    alias: row.link,
    url: row.URL,
    shortUrl: shortLinkUrl(req, row.link),
    statsUrl: statsUrl(req, row.link),
    hits: Number(row.hits ?? 0),
    date: dateValue,
    lastVisit,
    lastVisitAgo: timeAgo(lastVisit),
  };
}

function mapBreakdown(entries: Map<string, number>) {
  return Array.from(entries.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count);
}

export function createPublicRouter(getDb: () => DbClient): Router {
  const router = Router();

  router.get('/bootstrap', async (req, res, next) => {
    try {
      const db = getDb();
      await ensurePlatformSchema(db);

      const settings = await loadSettings(db);
      const ads = await loadAds(db);
      const [logoLight, logoDark] = splitLogoUrls(settings?.logo_url ?? '');

      const countRows = await db.query<{ total_links: number; total_clicks: number | null }>(
        'SELECT COUNT(*) AS total_links, COALESCE(SUM(hits), 0) AS total_clicks FROM links'
      );
      const todayRows = await db.query<{ total: number }>(
        'SELECT COUNT(*) AS total FROM links WHERE DATE(date) = CURDATE()'
      );

      const currentUser = await getCurrentUserRecord(db, req);
      const creator = await getApprovedUserOrAdmin(db, req);
      const adminActive = isAdminSessionActive(req);

      res.json({
        csrfToken: getCsrfToken(req),
        baseUrl: publicBaseUrl(req),
        site: {
          name: settings?.name ? settings.name : 'AzureKiln Link',
          url: settings?.URL ?? '',
          logoLight,
          logoDark,
          logoType: Number(settings?.logo_type ?? 0),
          redirectEnabled: Number(settings?.redirect ?? 0) === 1,
          waitSeconds: Number(settings?.wait ?? 3),
          customCss: settings?.['cstm-style'] ?? '',
          email: settings?.email ?? '',
        },
        ads: {
          ad1: ads?.ad1 ?? '',
          ad2: ads?.ad2 ?? '',
          ad3: ads?.ad3 ?? '',
          ad4: ads?.ad4 ?? '',
        },
        stats: {
          totalClicks: Number(countRows[0]?.total_clicks ?? 0),
          totalLinks: Number(countRows[0]?.total_links ?? 0),
          todayLinks: Number(todayRows[0]?.total ?? 0),
        },
        auth: {
          user: serializeUser(currentUser),
          admin: adminActive
            ? { username: String(req.session.validUser || 'admin'), oauth2: Boolean(req.session.oauth2Identity) }
            : null,
          canCreate: creator !== null,
          oauth2UserEnabled: oauth2Enabled(false),
          oauth2AdminEnabled: oauth2Enabled(true),
          allowLegacyAdminLogin: boolEnv(platformEnv('ALLOW_LEGACY_ADMIN_LOGIN', '0')),
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/statics', async (req, res, next) => {
    try {
      const db = getDb();
      await ensurePlatformSchema(db);

      const publicFilter =
        "pass = '' AND status = 'active' AND (expires_at IS NULL OR expires_at > NOW())";
      const latest = await db.query<LinkRow>(
        `SELECT * FROM links WHERE ${publicFilter} ORDER BY date DESC LIMIT 10`
      );
      const popular = await db.query<LinkRow>(
        `SELECT * FROM links WHERE ${publicFilter} ORDER BY hits DESC, date DESC LIMIT 10`
      );
      const recent = await db.query<LinkRow>(
        `SELECT * FROM links WHERE ${publicFilter} ORDER BY last_visit DESC LIMIT 10`
      );

      res.json({
        latest: latest.map((row) => serializePublicLink(req, row)),
        popular: popular.map((row) => serializePublicLink(req, row)),
        recent: recent.map((row) => serializePublicLink(req, row)),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/stats/:alias', async (req, res, next) => {
    try {
      const db = getDb();
      await ensurePlatformSchema(db);

      const alias = String(req.params.alias ?? '').trim();
      const rows = await db.query<LinkRow>(
        'SELECT id, URL, link, date, hits, pass, status, expires_at, max_hits, last_visit FROM links WHERE BINARY link = ? LIMIT 1',
        [alias]
      );
      const link = rows[0];
      if (!link || link.URL === '') {
        res.status(404).json({ success: false, error: '找不到您跳转的链接' });
        return;
      }

      const clicks = await db.query<{
        day: string;
        referrer: string;
        device_type: string;
        browser: string;
        operating_system: string;
      }>(
        `SELECT DATE(clicked_at) AS day, referrer, device_type, browser, operating_system
         FROM shortny_clicks
         WHERE link_id = ? AND clicked_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
         ORDER BY clicked_at DESC`,
        [Number(link.id)]
      );

      const daily = new Map<string, number>();
      const referrers = new Map<string, number>();
      const devices = new Map<string, number>();
      const browsers = new Map<string, number>();
      const operatingSystems = new Map<string, number>();

      for (const click of clicks) {
        const day = String(click.day ?? '');
        daily.set(day, (daily.get(day) ?? 0) + 1);

        const rawReferrer = String(click.referrer ?? '').trim();
        let referrerLabel = '直接访问';
        if (rawReferrer !== '') {
          try {
            referrerLabel = new URL(rawReferrer).hostname || '其他来源';
          } catch {
            referrerLabel = '其他来源';
          }
        }
        referrers.set(referrerLabel, (referrers.get(referrerLabel) ?? 0) + 1);

        const device = String(click.device_type ?? 'unknown');
        devices.set(device, (devices.get(device) ?? 0) + 1);

        const browser = String(click.browser ?? 'unknown');
        browsers.set(browser, (browsers.get(browser) ?? 0) + 1);

        const os = String(click.operating_system ?? 'unknown');
        operatingSystems.set(os, (operatingSystems.get(os) ?? 0) + 1);
      }

      const dailyPoints = Array.from(daily.entries())
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([day, count]) => ({ day, count }));

      const dateValue = formatDateValue(link.date) ?? '';
      const lastVisit = formatDateValue(link.last_visit) ?? '';
      const shortUrl = shortLinkUrl(req, link.link);

      res.json({
        id: Number(link.id),
        alias: link.link,
        url: link.URL,
        shortUrl,
        statsUrl: statsUrl(req, link.link),
        qrUrl: `${publicBaseUrl(req)}/api/qr?text=${encodeURIComponent(shortUrl)}&size=220`,
        hits: Number(link.hits ?? 0),
        hasPassword: String(link.pass ?? '') !== '',
        status: link.status === 'paused' ? 'paused' : 'active',
        effectiveStatus: computeEffectiveStatus(link),
        date: dateValue,
        lastVisit,
        lastVisitAgo: timeAgo(lastVisit),
        expiresAt: formatDateValue(link.expires_at),
        maxHits: link.max_hits === null || link.max_hits === undefined ? null : Number(link.max_hits),
        analytics: {
          totalClicks30d: clicks.length,
          daily: dailyPoints,
          referrers: mapBreakdown(referrers),
          devices: mapBreakdown(devices),
          browsers: mapBreakdown(browsers),
          operatingSystems: mapBreakdown(operatingSystems),
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/links', async (req, res, next) => {
    try {
      const db = getDb();
      await ensurePlatformSchema(db);

      const creator = await getApprovedUserOrAdmin(db, req);
      if (!creator) {
        res.status(403).json({
          success: false,
          error: '请先使用 OAuth2 登录，并等待管理员审核通过后再生成短链。',
        });
        return;
      }
      if (!isCsrfValid(req)) {
        res.status(419).json({
          success: false,
          error: '请求已过期，请返回首页后重新提交。',
        });
        return;
      }
      if (!(await rateLimitAllow(db, req, 'create', 30, 3600))) {
        res.status(429).json({ success: false, error: '创建请求过于频繁，请稍后再试。' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await createShortLinkRecord(
        db,
        req,
        typeof body.longurl === 'string' ? body.longurl : typeof body.url === 'string' ? body.url : '',
        typeof body.cust === 'string' ? body.cust : '',
        typeof body.pass === 'string' ? body.pass : '',
        creator.id,
        {
          expires_at: body.expires_at ?? '',
          max_hits: body.max_hits ?? null,
        }
      );
      if (!result.success) {
        res.status(422).json({ success: false, error: result.error });
        return;
      }

      await auditEvent(
        db,
        req,
        creator.isAdmin ? 'admin' : 'user',
        creator.isAdmin ? null : creator.id,
        'link.created',
        'link',
        result.id ?? null,
        { alias: result.alias }
      );

      res.status(201).json({
        success: true,
        id: result.id,
        alias: result.alias,
        longurl: result.longurl,
        shorturl: result.shorturl,
        stats: result.stats,
        expires_at: result.expires_at ? result.expires_at : null,
        max_hits: result.max_hits ?? null,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/contact', async (req, res, next) => {
    try {
      const db = getDb();
      if (!isCsrfValid(req)) {
        res.status(419).json({ success: false, error: '提交无效或已过期，请检查内容后重试。' });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const email = typeof body.email === 'string' ? body.email.trim() : '';
      const comment = typeof body.message === 'string' ? body.message.trim() : '';

      if (
        name === '' ||
        Buffer.byteLength(name, 'utf8') > 100 ||
        !EMAIL_PATTERN.test(email) ||
        Buffer.byteLength(email, 'utf8') > 255 ||
        comment === '' ||
        Buffer.byteLength(comment, 'utf8') > 5000
      ) {
        res.status(422).json({ success: false, error: '提交无效或已过期，请检查内容后重试。' });
        return;
      }

      const settings = await loadSettings(db);
      const to = settings?.email ?? '';
      await sendContactMail({
        name,
        email,
        message: comment,
        ip: requestIpAddress(req),
        to,
      });

      await auditEvent(db, req, 'visitor', null, 'contact.submitted', 'contact', null, {
        email: email.slice(0, 255),
        name: name.slice(0, 100),
      });

      res.json({ success: true, message: '感谢你的反馈，我们会尽快查看。' });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
