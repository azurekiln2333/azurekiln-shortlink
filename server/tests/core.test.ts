import crypto from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { resetSchemaReadyForTesting } from '../src/schema.js';
import { hashPassword } from '../src/services/password.js';
import type { DbClient, DbQueryResult } from '../src/types.js';

interface FakeLink {
  id: number;
  URL: string;
  link: string;
  date: string;
  hits: number;
  pass: string;
  custom: number;
  last_visit: string;
  owner_user_id: number | null;
  status: 'active' | 'paused';
  expires_at: string | null;
  max_hits: number | null;
}

interface FakeUser {
  id: number;
  provider: string;
  subject: string;
  email: string;
  display_name: string;
  status: 'pending' | 'approved' | 'suspended' | 'rejected';
  created_at: string;
  last_login_at: string | null;
  approved_at: string | null;
  approved_by: string;
}

interface FakeApiKey {
  id: number;
  user_id: number;
  label: string;
  key_prefix: string;
  key_hash: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

function createCoreFakeDb() {
  const settings = {
    name: 'AzureKiln Link',
    URL: 'https://short.test',
    redirect: 0,
    admin_user: 'admin',
    admin_pass: '',
    logo_url: 'img/logo-light.png;img/logo-dark.png',
    logo_type: 1,
    email: 'ops@example.com',
    'cstm-style': '',
    wait: 5,
  };

  const ads = {
    ad1: '<p>ad1</p>',
    ad2: '<p>error-ad2</p>',
    ad3: '<p>splash-ad3</p>',
    ad4: '<p>splash-ad4</p>',
  };

  const users: FakeUser[] = [
    {
      id: 7,
      provider: 'oauth2',
      subject: 'sub-7',
      email: 'alice@example.com',
      display_name: 'Alice',
      status: 'approved',
      created_at: '2026-01-01 00:00:00',
      last_login_at: '2026-01-02 00:00:00',
      approved_at: '2026-01-01 01:00:00',
      approved_by: 'admin',
    },
  ];

  const apiKeyPlain = 'ak_0123456789abcdef0123456789abcdef0123456789abcdef';
  const apiKeys: FakeApiKey[] = [
    {
      id: 3,
      user_id: 7,
      label: 'CLI',
      key_prefix: apiKeyPlain.slice(0, 12),
      key_hash: crypto.createHash('sha256').update(apiKeyPlain).digest('hex'),
      created_at: '2026-01-01 00:00:00',
      last_used_at: null,
      revoked_at: null,
    },
  ];

  const links: FakeLink[] = [];
  const clicks: Array<{
    id: number;
    link_id: number;
    clicked_at: string;
    day: string;
    referrer: string;
    device_type: string;
    browser: string;
    operating_system: string;
  }> = [];
  const blockedDomains: Array<{ hostname: string; enabled: number }> = [
    { hostname: 'blocked.test', enabled: 1 },
  ];
  const rateLimits = new Map<string, number>();
  const auditLogs: Array<{ action: string; targetType: string }> = [];
  let nextLinkId = 100;

  const db: DbClient = {
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      const s = sql.replace(/\s+/g, ' ').trim();

      if (s.includes('information_schema.COLUMNS') || s.includes('information_schema.STATISTICS')) {
        return [{ total: 1 }] as T[];
      }
      if (s.startsWith('SELECT * FROM settings')) {
        return [{ ...settings }] as T[];
      }
      if (s.startsWith('SELECT * FROM ads')) {
        return [{ ...ads }] as T[];
      }
      if (s.includes('FROM shortny_blocked_domains')) {
        return blockedDomains.filter((d) => d.enabled === 1) as T[];
      }
      if (s.includes('FROM shortny_api_keys WHERE key_hash')) {
        const hash = String(params[0] ?? '');
        const found = apiKeys.find((k) => k.key_hash === hash && k.revoked_at === null);
        return (found ? [{ ...found }] : []) as T[];
      }
      if (s.includes('FROM shortny_users WHERE id = ?')) {
        const id = Number(params[0]);
        const found = users.find((u) => u.id === id);
        return (found ? [{ ...found }] : []) as T[];
      }
      if (s.includes('SELECT hits FROM shortny_rate_limits')) {
        const key = `${params[0]}|${params[1]}|${params[2]}`;
        return [{ hits: rateLimits.get(key) ?? 0 }] as T[];
      }
      if (s.includes('COUNT(*) AS total') && s.includes('FROM links')) {
        return [{ total: links.length, totalClicks: links.reduce((a, l) => a + l.hits, 0) }] as T[];
      }
      if (s.includes('SUM(hits)') && s.includes('FROM links')) {
        return [
          {
            totalLinks: links.length,
            todayLinks: links.length,
            totalClicks: links.reduce((a, l) => a + l.hits, 0),
          },
        ] as T[];
      }
      if (s.includes('FROM links WHERE BINARY link = ?')) {
        const alias = String(params[0] ?? '');
        const found = links.find((l) => l.link === alias);
        return (found ? [{ ...found }] : []) as T[];
      }
      if (s.includes('FROM shortny_clicks WHERE link_id = ?')) {
        const linkId = Number(params[0]);
        return clicks.filter((c) => c.link_id === linkId) as T[];
      }
      if (s.includes('FROM links WHERE') && s.includes("pass = ''")) {
        const active = links.filter((l) => l.pass === '' && l.status === 'active');
        return active as T[];
      }
      return [] as T[];
    },

    async execute(sql: string, params: unknown[] = []): Promise<DbQueryResult> {
      const s = sql.replace(/\s+/g, ' ').trim();

      if (s.startsWith('CREATE TABLE') || s.startsWith('ALTER TABLE') || s.startsWith('CREATE INDEX')) {
        return { affectedRows: 0, insertId: 0 };
      }
      if (s.startsWith('INSERT INTO shortny_rate_limits')) {
        const key = `${params[0]}|${params[1]}|${params[2]}`;
        rateLimits.set(key, (rateLimits.get(key) ?? 0) + 1);
        return { affectedRows: 1, insertId: 0 };
      }
      if (s.startsWith('UPDATE shortny_api_keys SET last_used_at')) {
        return { affectedRows: 1, insertId: 0 };
      }
      if (s.startsWith('INSERT INTO shortny_audit_logs')) {
        auditLogs.push({ action: String(params[2] ?? ''), targetType: String(params[3] ?? '') });
        return { affectedRows: 1, insertId: auditLogs.length };
      }
      if (s.startsWith('INSERT INTO links')) {
        const id = nextLinkId++;
        links.push({
          id,
          URL: String(params[0]),
          link: String(params[1]),
          pass: String(params[2] ?? ''),
          custom: Number(params[3] ?? 0),
          owner_user_id: params[4] === null ? null : Number(params[4]),
          expires_at: params[5] ? String(params[5]) : null,
          max_hits: params[6] === null || params[6] === undefined ? null : Number(params[6]),
          date: '2026-01-10 10:00:00',
          hits: 0,
          last_visit: '2026-01-10 10:00:00',
          status: 'active',
        });
        return { affectedRows: 1, insertId: id };
      }
      if (s.startsWith('UPDATE links SET hits = hits + 1')) {
        const id = Number(params[0]);
        const target = links.find((l) => l.id === id);
        if (!target || target.status !== 'active') {
          return { affectedRows: 0, insertId: 0 };
        }
        if (target.max_hits !== null && target.hits >= target.max_hits) {
          return { affectedRows: 0, insertId: 0 };
        }
        target.hits += 1;
        return { affectedRows: 1, insertId: 0 };
      }
      if (s.startsWith('INSERT INTO shortny_clicks')) {
        clicks.push({
          id: clicks.length + 1,
          link_id: Number(params[0]),
          clicked_at: '2026-01-10 12:00:00',
          day: '2026-01-10',
          referrer: String(params[1] ?? ''),
          device_type: String(params[2] ?? 'desktop'),
          browser: String(params[3] ?? 'Chrome'),
          operating_system: String(params[4] ?? 'Windows'),
        });
        return { affectedRows: 1, insertId: clicks.length };
      }
      return { affectedRows: 0, insertId: 0 };
    },

    async close(): Promise<void> {},
  };

  return { db, settings, ads, links, clicks, apiKeyPlain, auditLogs };
}

const savedEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  resetSchemaReadyForTesting();
  for (const key of ['APP_INSTALL_LOCK', 'SHORTNY_API_ORIGINS', 'SHORTNY_ANALYTICS_ENABLED']) {
    savedEnv[key] = process.env[key];
  }
  process.env.APP_INSTALL_LOCK = '0';
  process.env.SHORTNY_API_ORIGINS = 'https://trusted.example.com';
  process.env.SHORTNY_ANALYTICS_ENABLED = '1';
});

afterEach(() => {
  for (const [key, val] of Object.entries(savedEnv)) {
    if (val === undefined) delete process.env[key];
    else process.env[key] = val;
  }
});

describe('Core server integration', () => {
  it('serves no-DB health probes and QR PNG endpoint', async () => {
    const { db } = createCoreFakeDb();
    const app = createApp(db);

    for (const path of ['/health', '/health.php', '/api/health']) {
      const res = await request(app).get(path);
      expect(res.status).toBe(200);
      expect(res.text).toBe('ok');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
    }

    const qrRes = await request(app).get('/api/qr?text=https://example.com&size=220');
    expect(qrRes.status).toBe(200);
    expect(qrRes.headers['content-type']).toContain('image/png');
    expect(Buffer.isBuffer(qrRes.body)).toBe(true);
    expect(qrRes.body.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    const qrUsage = await request(app).get('/qr/api.php');
    expect(qrUsage.status).toBe(200);
    expect(qrUsage.text).toContain('text');
  });

  it('enforces APP_INSTALL_LOCK on /api/install and /install/i.php', async () => {
    process.env.APP_INSTALL_LOCK = '1';
    const { db } = createCoreFakeDb();
    const app = createApp(db);

    const statusRes = await request(app).get('/api/install/status');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body).toEqual({ locked: true });

    const legacyRes = await request(app)
      .post('/install/i.php')
      .send({ req: 'poop', dbhost: '127.0.0.1', dbuser: 'u', dbname: 'd', option: 0 });
    expect(legacyRes.body).toBe(403);
  });

  it('handles external API CORS, Bearer API key creation, batch limit, and blocked domains', async () => {
    const { db, apiKeyPlain, auditLogs } = createCoreFakeDb();
    const app = createApp(db);

    // Disallowed origin -> 403
    const badOrigin = await request(app)
      .post('/api.php')
      .set('Origin', 'https://evil.example.com')
      .send({ url: 'https://example.com' });
    expect(badOrigin.status).toBe(403);

    // Unauthenticated -> 401
    const unauth = await request(app).post('/api.php').send({ url: 'https://example.com' });
    expect(unauth.status).toBe(401);

    // Single create with allowed origin & Bearer API key
    const created = await request(app)
      .post('/api/v1/links')
      .set('Origin', 'https://trusted.example.com')
      .set('Authorization', `Bearer ${apiKeyPlain}`)
      .send({ url: 'https://example.com/docs', cust: 'docs' });
    expect(created.status).toBe(200);
    expect(created.headers['access-control-allow-origin']).toBe('https://trusted.example.com');
    expect(created.body.longurl).toBe('https://example.com/docs');
    expect(created.body.shorturl).toContain('/docs');
    expect(auditLogs.some((a) => a.action === 'link.created')).toBe(true);

    // Blocked subdomain rejected with 422
    const blocked = await request(app)
      .post('/api.php')
      .set('Authorization', `Bearer ${apiKeyPlain}`)
      .send({ url: 'https://sub.blocked.test/phish' });
    expect(blocked.status).toBe(422);

    // Batch > 50 rejected with 413
    const tooMany = await request(app)
      .post('/api.php')
      .set('Authorization', `Bearer ${apiKeyPlain}`)
      .send({ urls: Array.from({ length: 51 }, (_, i) => `https://example.com/${i}`) });
    expect(tooMany.status).toBe(413);
  });

  it('redirects active links (302 & splash), enforces password gate ($2y$), and aggregates 30-day stats', async () => {
    const { db, settings, links, clicks } = createCoreFakeDb();
    const bcryptHash = await hashPassword('secret123');
    const php2yHash = `$2y$${bcryptHash.slice(4)}`;

    links.push(
      {
        id: 1,
        URL: 'https://example.com/direct',
        link: 'go1',
        date: '2026-01-01 00:00:00',
        hits: 0,
        pass: '',
        custom: 1,
        last_visit: '2026-01-01 00:00:00',
        owner_user_id: 7,
        status: 'active',
        expires_at: null,
        max_hits: null,
      },
      {
        id: 2,
        URL: 'https://example.com/secret',
        link: 'locked1',
        date: '2026-01-01 00:00:00',
        hits: 0,
        pass: php2yHash,
        custom: 1,
        last_visit: '2026-01-01 00:00:00',
        owner_user_id: 7,
        status: 'active',
        expires_at: null,
        max_hits: null,
      },
      {
        id: 3,
        URL: 'https://example.com/paused',
        link: 'paused1',
        date: '2026-01-01 00:00:00',
        hits: 0,
        pass: '',
        custom: 1,
        last_visit: '2026-01-01 00:00:00',
        owner_user_id: 7,
        status: 'paused',
        expires_at: null,
        max_hits: null,
      }
    );

    const app = createApp(db);

    // Direct 302 redirect + click recorded
    const directRes = await request(app)
      .get('/go1')
      .set('User-Agent', 'Mozilla/5.0 (Windows NT 10.0) Chrome/120.0')
      .set('Referer', 'https://news.example.org/post');
    expect(directRes.status).toBe(302);
    expect(directRes.headers.location).toBe('https://example.com/direct');
    expect(links[0].hits).toBe(1);
    expect(clicks.length).toBe(1);

    // Stats endpoint aggregates 30-day clicks using link.id
    const statsRes = await request(app).get('/api/stats/go1');
    expect(statsRes.status).toBe(200);
    expect(statsRes.body.id).toBe(1);
    expect(statsRes.body.hits).toBe(1);
    expect(statsRes.body.analytics.totalClicks30d).toBe(1);
    expect(statsRes.body.analytics.browsers[0].label).toBe('Chrome');

    // Legacy /link.php?id=go1 with splash enabled injects __AK_REDIRECT__ splash state
    settings.redirect = 1;
    const splashRes = await request(app).get('/link.php?id=go1');
    expect(splashRes.status).toBe(200);
    expect(splashRes.text).toContain('window.__AK_REDIRECT__=');
    expect(splashRes.text).toContain('"kind":"splash"');
    expect(splashRes.text).toContain('splash-ad3');

    // Password protected link returns password gate HTML, unlocks with PHP $2y$ hash
    const gateRes = await request(app).get('/locked1');
    expect(gateRes.status).toBe(200);
    expect(gateRes.text).toContain('"kind":"password_required"');

    const wrongUnlock = await request(app)
      .post('/api/redirect/locked1/unlock')
      .send({ password: 'wrong' });
    expect(wrongUnlock.status).toBe(401);

    const okUnlock = await request(app)
      .post('/api/redirect/locked1/unlock')
      .send({ password: 'secret123' });
    expect(okUnlock.status).toBe(200);
    expect(okUnlock.body.url).toBe('https://example.com/secret');
    expect(okUnlock.body.splash).toBe(true);

    // Paused link returns 410 with ad2 error state
    const pausedRes = await request(app).get('/paused1');
    expect(pausedRes.status).toBe(410);
    expect(pausedRes.text).toContain('error-ad2');

    // Legacy PHP SPA paths return 200 (not 404)
    const legacyAbout = await request(app).get('/about.php');
    expect(legacyAbout.status).toBe(200);
    const legacyStats = await request(app).get('/stats.php?id=go1');
    expect(legacyStats.status).toBe(200);
  });
});
