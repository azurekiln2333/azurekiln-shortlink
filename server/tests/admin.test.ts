import express from 'express';
import session from 'express-session';
import request from 'supertest';
import type { Express } from 'express';
import bcrypt from 'bcryptjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAdminRouter } from '../src/routes/admin.js';
import { getCsrfToken } from '../src/middleware/csrf.js';
import { verifyPassword } from '../src/services/password.js';
import type {
  AdsRow,
  AuditLogRow,
  BlockedDomainRow,
  DbClient,
  LinkRow,
  SettingsRow,
  UserRow,
} from '../src/types.js';

interface RecordedCall {
  sql: string;
  params: unknown[];
}

interface FakeState {
  links: LinkRow[];
  users: UserRow[];
  domains: BlockedDomainRow[];
  audits: AuditLogRow[];
  clicks: Array<{ id: number; link_id: number; clicked_at: string }>;
  rateLimits: Array<{ bucket_start: string }>;
  settings: SettingsRow;
  ads: AdsRow;
  queries: RecordedCall[];
  executes: RecordedCall[];
  nextId: number;
}

const RETENTION_ENV = 'SHORTNY_ANALYTICS_RETENTION_DAYS';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function mysqlDateTime(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function daysAgo(days: number): string {
  return mysqlDateTime(new Date(Date.now() - days * 86_400_000));
}

function makeLink(overrides: Partial<LinkRow> = {}): LinkRow {
  return {
    id: 1,
    URL: 'https://example.com/page',
    link: 'abc123',
    date: daysAgo(1),
    hits: 3,
    pass: '',
    custom: 0,
    last_visit: daysAgo(1),
    owner_user_id: null,
    status: 'active',
    expires_at: null,
    max_hits: null,
    ...overrides,
  } as LinkRow;
}

function makeUser(overrides: Partial<UserRow> = {}): UserRow {
  return {
    id: 1,
    provider: 'oauth2',
    subject: 'sub-1',
    email: 'user@example.com',
    display_name: 'Test User',
    status: 'pending',
    created_at: daysAgo(2),
    last_login_at: daysAgo(1),
    approved_at: null,
    approved_by: '',
    ...overrides,
  } as UserRow;
}

function makeDomain(overrides: Partial<BlockedDomainRow> = {}): BlockedDomainRow {
  return {
    id: 1,
    hostname: 'evil.example',
    note: '',
    enabled: 1,
    created_at: daysAgo(3),
    created_by: 'admin',
    ...overrides,
  } as BlockedDomainRow;
}

function createState(): FakeState {
  return {
    links: [
      makeLink({ id: 1, link: 'alpha', URL: 'https://example.com/alpha', hits: 10, date: daysAgo(1) }),
      makeLink({ id: 2, link: 'bravo', URL: 'https://example.com/bravo', hits: 5, status: 'paused' }),
      makeLink({ id: 3, link: 'carol', URL: 'https://other.test/carol', hits: 1, date: daysAgo(9) }),
      makeLink({ id: 4, link: 'delta', URL: 'https://expired.test/delta', expires_at: daysAgo(0) }),
      makeLink({ id: 5, link: 'echo', URL: 'https://limit.test/echo', hits: 4, max_hits: 4 }),
      makeLink({ id: 6, link: 'old', URL: 'https://old.test/old', last_visit: daysAgo(200) }),
    ],
    users: [
      makeUser({ id: 1, status: 'pending', display_name: 'Pending One' }),
      makeUser({ id: 2, status: 'approved', display_name: 'Approved Two' }),
      makeUser({ id: 3, status: 'suspended', display_name: 'Suspended Three' }),
    ],
    domains: [makeDomain({ id: 1, hostname: 'evil.example', enabled: 1 })],
    audits: [],
    clicks: [
      { id: 1, link_id: 1, clicked_at: daysAgo(1) },
      { id: 2, link_id: 1, clicked_at: daysAgo(400) },
      { id: 3, link_id: 2, clicked_at: daysAgo(1) },
    ],
    rateLimits: [{ bucket_start: daysAgo(1) }, { bucket_start: daysAgo(30) }],
    settings: {
      name: 'AzureKiln Link',
      URL: 'https://link.example.com',
      redirect: 1,
      admin_user: 'admin',
      admin_pass: bcrypt.hashSync('old-pass', 10),
      logo_url: 'img/logo-light.png;img/logo-dark.png',
      logo_type: 1,
      email: 'hi@example.com',
      'cstm-style': 'body { color: red; }',
      wait: 10,
    } as SettingsRow,
    ads: { ad1: 'a1', ad2: 'a2', ad3: 'a3', ad4: 'a4' } as AdsRow,
    queries: [],
    executes: [],
    nextId: 100,
  };
}

function matchLike(value: string, pattern: string): boolean {
  const needle = pattern.replace(/^%/, '').replace(/%$/, '').replace(/\\(.)/g, '$1').toLowerCase();
  return value.toLowerCase().includes(needle);
}

function selectLinks(state: FakeState, sql: string, params: unknown[]): LinkRow[] {
  let rows = [...state.links];
  let p = 0;

  if (sql.includes('(link LIKE ? OR URL LIKE ?)')) {
    const linkPattern = String(params[p++]);
    const urlPattern = String(params[p++]);
    rows = rows.filter((row) => matchLike(row.link, linkPattern) || matchLike(row.URL, urlPattern));
  }
  if (sql.includes("status = 'paused'")) {
    rows = rows.filter((row) => row.status === 'paused');
  }
  if (sql.includes("(status = 'active' OR status IS NULL)")) {
    rows = rows.filter((row) => row.status === 'active');
    const nowSql = String(params[p++]);
    rows = rows.filter((row) => !row.expires_at || String(row.expires_at) > nowSql);
    rows = rows.filter((row) => row.max_hits === null || Number(row.hits) < Number(row.max_hits));
  }
  if (sql.includes('expires_at IS NOT NULL AND expires_at <= ?')) {
    const nowSql = String(params[p++]);
    rows = rows.filter((row) => row.expires_at && String(row.expires_at) <= nowSql);
  }
  if (sql.includes('max_hits IS NOT NULL AND hits >= max_hits')) {
    rows = rows.filter((row) => row.max_hits !== null && Number(row.hits) >= Number(row.max_hits));
  }

  const orderMatch = /ORDER BY (\w+) (ASC|DESC)/.exec(sql);
  if (orderMatch) {
    const [, column, direction] = orderMatch;
    rows.sort((a, b) => {
      const left = (a as unknown as Record<string, unknown>)[column];
      const right = (b as unknown as Record<string, unknown>)[column];
      const cmp =
        typeof left === 'number' && typeof right === 'number'
          ? left - right
          : String(left ?? '').localeCompare(String(right ?? ''));
      return direction === 'ASC' ? cmp : -cmp;
    });
  }

  if (sql.includes('LIMIT ? OFFSET ?')) {
    const limit = Number(params[params.length - 2]);
    const offset = Number(params[params.length - 1]);
    rows = rows.slice(offset, offset + limit);
  }
  return rows;
}

function createFakeDb(state: FakeState): DbClient {
  const db: DbClient = {
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      state.queries.push({ sql, params });
      const result = (() => {
        if (sql.startsWith('SELECT SUM(hits) AS total FROM links')) {
          return [{ total: state.links.reduce((sum, row) => sum + Number(row.hits ?? 0), 0) }];
        }
        if (sql.startsWith('SELECT COUNT(*) AS total FROM links WHERE DATE(date) = ?')) {
          const day = String(params[0]);
          return [{ total: state.links.filter((row) => String(row.date).startsWith(day)).length }];
        }
        if (sql.startsWith('SELECT COUNT(*) AS total FROM links')) {
          return [{ total: selectLinks(state, sql, params).length }];
        }
        if (sql.startsWith('SELECT COUNT(*) AS total FROM shortny_users')) {
          const pendingOnly = sql.includes("WHERE status = 'pending'");
          return [
            { total: state.users.filter((row) => !pendingOnly || row.status === 'pending').length },
          ];
        }
        if (sql.startsWith('SELECT COUNT(*) AS total FROM shortny_audit_logs')) {
          const action = sql.includes('WHERE action = ?') ? String(params[0]) : '';
          return [{ total: state.audits.filter((row) => !action || row.action === action).length }];
        }
        if (sql.startsWith('SELECT * FROM links ORDER BY date DESC LIMIT 10')) {
          return [...state.links].sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 10);
        }
        if (sql.startsWith('SELECT * FROM links WHERE id = ?')) {
          return state.links.filter((row) => row.id === Number(params[0]));
        }
        if (sql.startsWith('SELECT link FROM links WHERE id = ?')) {
          return state.links.filter((row) => row.id === Number(params[0]));
        }
        if (sql.startsWith('SELECT * FROM links')) {
          return selectLinks(state, sql, params);
        }
        if (sql.startsWith('SELECT * FROM shortny_users')) {
          const where = sql.includes('WHERE status = ?') ? String(params[0]) : '';
          const order = ['pending', 'approved', 'suspended', 'rejected'];
          return state.users
            .filter((row) => !where || row.status === where)
            .sort((a, b) => {
              const byStatus = order.indexOf(a.status) - order.indexOf(b.status);
              return byStatus !== 0 ? byStatus : String(b.created_at).localeCompare(String(a.created_at));
            });
        }
        if (sql.startsWith('SELECT * FROM shortny_blocked_domains')) {
          return [...state.domains].sort((a, b) => Number(b.enabled) - Number(a.enabled));
        }
        if (sql.startsWith('SELECT hostname FROM shortny_blocked_domains WHERE id = ?')) {
          return state.domains.filter((row) => row.id === Number(params[0]));
        }
        if (sql.startsWith('SELECT * FROM shortny_audit_logs')) {
          const action = sql.includes('WHERE action = ?') ? String(params[0]) : '';
          let rows = state.audits.filter((row) => !action || row.action === action);
          rows = [...rows].sort((a, b) => b.id - a.id);
          if (sql.includes('LIMIT ? OFFSET ?')) {
            const limit = Number(params[params.length - 2]);
            const offset = Number(params[params.length - 1]);
            rows = rows.slice(offset, offset + limit);
          }
          return rows;
        }
        if (sql.startsWith('SELECT * FROM settings')) {
          return [state.settings];
        }
        if (sql.startsWith('SELECT * FROM ads')) {
          return [state.ads];
        }
        return [];
      })();
      return result as T[];
    },
    async execute(sql: string, params: unknown[] = []) {
      state.executes.push({ sql, params });

      if (sql.startsWith('DELETE FROM links WHERE last_visit < DATE_SUB(CURDATE(), INTERVAL ? DAY)')) {
        const days = Number(params[0]);
        const cutoff = new Date();
        cutoff.setHours(0, 0, 0, 0);
        cutoff.setTime(cutoff.getTime() - days * 86_400_000);
        const cutoffSql = mysqlDateTime(cutoff);
        const before = state.links.length;
        state.links = state.links.filter((row) => String(row.last_visit) >= cutoffSql);
        return { affectedRows: before - state.links.length, insertId: 0 };
      }
      if (sql.startsWith('DELETE FROM shortny_clicks WHERE link_id = ?')) {
        const linkId = Number(params[0]);
        const before = state.clicks.length;
        state.clicks = state.clicks.filter((row) => row.link_id !== linkId);
        return { affectedRows: before - state.clicks.length, insertId: 0 };
      }
      if (sql.startsWith('DELETE FROM shortny_clicks WHERE clicked_at <')) {
        const days = Number(params[0]);
        const cutoff = mysqlDateTime(new Date(Date.now() - days * 86_400_000));
        const before = state.clicks.length;
        state.clicks = state.clicks.filter((row) => row.clicked_at >= cutoff);
        return { affectedRows: before - state.clicks.length, insertId: 0 };
      }
      if (sql.startsWith('DELETE FROM shortny_rate_limits WHERE bucket_start <')) {
        const cutoff = mysqlDateTime(new Date(Date.now() - 2 * 86_400_000));
        const before = state.rateLimits.length;
        state.rateLimits = state.rateLimits.filter((row) => row.bucket_start >= cutoff);
        return { affectedRows: before - state.rateLimits.length, insertId: 0 };
      }
      if (sql.startsWith('DELETE FROM links WHERE id = ?')) {
        const before = state.links.length;
        state.links = state.links.filter((row) => row.id !== Number(params[0]));
        return { affectedRows: before - state.links.length, insertId: 0 };
      }
      if (sql.startsWith('DELETE FROM shortny_blocked_domains WHERE id = ?')) {
        const before = state.domains.length;
        state.domains = state.domains.filter((row) => row.id !== Number(params[0]));
        return { affectedRows: before - state.domains.length, insertId: 0 };
      }
      if (sql.startsWith('UPDATE links SET status = ?')) {
        const row = state.links.find((item) => item.id === Number(params[1]));
        if (row) row.status = String(params[0]) as LinkRow['status'];
        return { affectedRows: row ? 1 : 0, insertId: 0 };
      }
      if (sql.startsWith('UPDATE shortny_users SET status = ?')) {
        const row = state.users.find((item) => item.id === Number(params[2]));
        if (row) {
          row.status = String(params[0]) as UserRow['status'];
          row.approved_by = String(params[1]);
          row.approved_at = sql.includes('approved_at = NOW()') ? mysqlDateTime(new Date()) : null;
        }
        return { affectedRows: row ? 1 : 0, insertId: 0 };
      }
      if (sql.startsWith('INSERT INTO shortny_blocked_domains')) {
        const hostname = String(params[0]);
        const existing = state.domains.find((row) => row.hostname === hostname);
        if (existing) {
          existing.note = String(params[3]);
          existing.created_by = String(params[4]);
          existing.enabled = 1;
          return { affectedRows: 2, insertId: 0 };
        }
        state.nextId += 1;
        state.domains.push(
          makeDomain({
            id: state.nextId,
            hostname,
            note: String(params[1]),
            created_by: String(params[2]),
            enabled: 1,
          })
        );
        return { affectedRows: 1, insertId: state.nextId };
      }
      if (sql.startsWith('UPDATE shortny_blocked_domains SET enabled = ?')) {
        const row = state.domains.find((item) => item.id === Number(params[1]));
        if (row) row.enabled = Number(params[0]);
        return { affectedRows: row ? 1 : 0, insertId: 0 };
      }
      if (sql.startsWith('UPDATE settings SET name = ?')) {
        state.settings.name = String(params[0]);
        state.settings.URL = String(params[1]);
        state.settings.logo_url = String(params[2]);
        state.settings.email = String(params[3]);
        state.settings.redirect = Number(params[4]);
        state.settings.logo_type = Number(params[5]);
        state.settings.wait = Number(params[6]);
        return { affectedRows: 1, insertId: 0 };
      }
      if (sql.startsWith('UPDATE settings SET `cstm-style` = ?')) {
        state.settings['cstm-style'] = String(params[0]);
        return { affectedRows: 1, insertId: 0 };
      }
      if (sql.startsWith('UPDATE settings SET admin_user = ?')) {
        state.settings.admin_user = String(params[0]);
        state.settings.admin_pass = String(params[1]);
        return { affectedRows: 1, insertId: 0 };
      }
      if (sql.startsWith('UPDATE ads SET ad1 = ?')) {
        state.ads = {
          ad1: String(params[0]),
          ad2: String(params[1]),
          ad3: String(params[2]),
          ad4: String(params[3]),
        } as AdsRow;
        return { affectedRows: 1, insertId: 0 };
      }
      if (sql.startsWith('INSERT INTO shortny_audit_logs')) {
        state.nextId += 1;
        state.audits.push({
          id: state.nextId,
          actor_type: String(params[0]),
          actor_user_id: params[1] === null ? null : Number(params[1]),
          action: String(params[2]),
          target_type: String(params[3]),
          target_id: params[4] === null ? null : Number(params[4]),
          metadata_json: String(params[5]),
          ip_hash: String(params[6]),
          created_at: mysqlDateTime(new Date()),
        } as AuditLogRow);
        return { affectedRows: 1, insertId: state.nextId };
      }
      return { affectedRows: 0, insertId: 0 };
    },
    async close() {},
  };
  return db;
}

function buildApp(db: DbClient): Express {
  const app = express();
  app.use(express.json());
  app.use(
    session({
      secret: 'test-secret',
      resave: false,
      saveUninitialized: true,
      cookie: { secure: false },
    })
  );
  app.use((req, _res, next) => {
    if (req.get('x-test-admin') === '1') {
      req.session.adminUser = true;
      req.session.validUser = 'admin';
    }
    next();
  });
  app.get('/test/csrf', (req, res) => {
    res.json({ token: getCsrfToken(req) });
  });
  app.use('/api/admin', createAdminRouter(() => db));
  return app;
}

interface Harness {
  app: Express;
  state: FakeState;
  agent: ReturnType<typeof request.agent>;
  csrf: string;
  admin: ReturnType<typeof request.agent>;
  adminCsrf: string;
}

async function createHarness(): Promise<Harness> {
  const state = createState();
  const app = buildApp(createFakeDb(state));

  const agent = request.agent(app);
  const csrfRes = await agent.get('/test/csrf');
  const csrf = String(csrfRes.body.token);

  const admin = request.agent(app).set('x-test-admin', '1');
  const adminCsrfRes = await admin.get('/test/csrf');
  const adminCsrf = String(adminCsrfRes.body.token);

  return { app, state, agent, csrf, admin, adminCsrf };
}

let harness: Harness;

beforeEach(async () => {
  process.env[RETENTION_ENV] = '180';
  harness = await createHarness();
});

afterEach(() => {
  delete process.env[RETENTION_ENV];
});

function auditActions(state: FakeState): string[] {
  return state.audits.map((row) => row.action);
}

describe('authorisation and CSRF', () => {
  it('rejects anonymous requests to every admin route with 401', async () => {
    const { agent } = harness;
    const routes: Array<[string, string]> = [
      ['get', '/api/admin/overview'],
      ['get', '/api/admin/links'],
      ['get', '/api/admin/users'],
      ['get', '/api/admin/blocked-domains'],
      ['get', '/api/admin/audit'],
      ['get', '/api/admin/settings'],
    ];
    for (const [method, url] of routes) {
      const res = method === 'get' ? await agent.get(url) : await agent.post(url);
      expect(res.status, `${method.toUpperCase()} ${url}`).toBe(401);
      expect(res.body.success).toBe(false);
    }
  });

  it('rejects mutating requests without a CSRF token with 419', async () => {
    const { app } = harness;
    const admin = request.agent(app).set('x-test-admin', '1');
    await admin.get('/test/csrf');

    const mutations: Array<['post' | 'put' | 'patch' | 'delete', string, Record<string, unknown>]> = [
      ['post', '/api/admin/clean', { days: 30 }],
      ['post', '/api/admin/links/1/toggle', {}],
      ['delete', '/api/admin/links/1', {}],
      ['post', '/api/admin/users/1/status', { action: 'approve' }],
      ['post', '/api/admin/blocked-domains', { hostname: 'bad.example' }],
      ['patch', '/api/admin/blocked-domains/1', { enabled: false }],
      ['delete', '/api/admin/blocked-domains/1', {}],
      ['put', '/api/admin/settings/general', { name: 'x' }],
      ['put', '/api/admin/settings/ads', { ad1: 'x' }],
      ['put', '/api/admin/settings/css', { css: 'x' }],
      ['put', '/api/admin/settings/admin', { username: 'a', password: 'b', passwordConfirmation: 'b' }],
    ];

    for (const [method, url, body] of mutations) {
      const res = await admin[method](url).send(body);
      expect(res.status, `${method.toUpperCase()} ${url}`).toBe(419);
    }
  });

  it('accepts the CSRF token from the body as well as the header', async () => {
    const { admin, adminCsrf } = harness;

    const headerRes = await admin
      .post('/api/admin/links/1/toggle')
      .set('x-csrf-token', adminCsrf);
    expect(headerRes.status).toBe(200);

    const bodyRes = await admin
      .post('/api/admin/clean')
      .send({ days: 30, csrf_token: adminCsrf });
    expect(bodyRes.status).toBe(200);
  });
});

describe('GET /api/admin/overview', () => {
  it('returns stats, admin user and the ten latest links', async () => {
    const res = await harness.admin.get('/api/admin/overview');
    expect(res.status).toBe(200);

    const totalHits = harness.state.links.reduce((sum, row) => sum + Number(row.hits), 0);
    expect(res.body.adminUser).toBe('admin');
    expect(res.body.stats.totalClicks).toBe(totalHits);
    expect(res.body.stats.totalLinks).toBe(harness.state.links.length);
    expect(res.body.stats.pendingUsers).toBe(1);
    expect(Array.isArray(res.body.latestLinks)).toBe(true);
    expect(res.body.latestLinks.length).toBeLessThanOrEqual(10);
    expect(res.body.latestLinks[0]).toHaveProperty('shortUrl');
    expect(res.body.latestLinks[0]).toHaveProperty('effectiveStatus');
  });

  it('reports zero total clicks when the links table is empty', async () => {
    harness.state.links = [];
    const res = await harness.admin.get('/api/admin/overview');
    expect(res.status).toBe(200);
    expect(res.body.stats.totalClicks).toBe(0);
    expect(res.body.latestLinks).toEqual([]);
  });
});

describe('POST /api/admin/clean', () => {
  it('deletes stale links, old clicks and stale rate limits and writes an audit log', async () => {
    const before = harness.state.links.length;
    const res = await harness.admin
      .post('/api/admin/clean')
      .set('x-csrf-token', harness.adminCsrf)
      .send({ days: 30 });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.days).toBe(30);
    expect(res.body.retentionDays).toBe(180);
    expect(res.body.message).toContain('30');

    // The 200-day-old link is removed, the rest survive.
    expect(res.body.deletedLinks).toBe(1);
    expect(harness.state.links.length).toBe(before - 1);
    expect(harness.state.links.some((row) => row.link === 'old')).toBe(false);

    // Clicks older than the retention window are removed.
    expect(res.body.deletedClicks).toBe(1);
    expect(harness.state.clicks.length).toBe(2);

    // Rate-limit buckets older than two days are removed.
    expect(res.body.deletedRateLimits).toBe(1);
    expect(harness.state.rateLimits.length).toBe(1);

    expect(auditActions(harness.state)).toContain('links.cleaned');
    const audit = harness.state.audits.find((row) => row.action === 'links.cleaned');
    expect(JSON.parse(String(audit?.metadata_json))).toEqual({
      days: 30,
      analytics_retention_days: 180,
    });
  });

  it('never deletes rows from shortny_audit_logs', async () => {
    await harness.admin.post('/api/admin/clean').set('x-csrf-token', harness.adminCsrf).send({ days: 0 });

    const auditDeletes = harness.state.executes.filter((call) =>
      /DELETE\s+FROM\s+`?shortny_audit_logs`?/i.test(call.sql)
    );
    expect(auditDeletes).toEqual([]);
    expect(harness.state.audits.length).toBeGreaterThan(0);
  });

  it('skips the click purge when the retention window is disabled', async () => {
    process.env[RETENTION_ENV] = '0';
    const res = await harness.admin
      .post('/api/admin/clean')
      .set('x-csrf-token', harness.adminCsrf)
      .send({ days: 10 });

    expect(res.status).toBe(200);
    expect(res.body.retentionDays).toBe(0);
    expect(res.body.deletedClicks).toBe(0);
    expect(harness.state.clicks.length).toBe(3);
    expect(
      harness.state.executes.some((call) => call.sql.startsWith('DELETE FROM shortny_clicks WHERE clicked_at'))
    ).toBe(false);
  });

  it('binds the day count as a query parameter', async () => {
    await harness.admin.post('/api/admin/clean').set('x-csrf-token', harness.adminCsrf).send({ days: 45 });
    const deleteCall = harness.state.executes.find((call) =>
      call.sql.startsWith('DELETE FROM links WHERE last_visit')
    );
    expect(deleteCall?.sql).toContain('DATE_SUB(CURDATE(), INTERVAL ? DAY)');
    expect(deleteCall?.params).toEqual([45]);
  });

  it('rejects a negative or missing day count', async () => {
    const negative = await harness.admin
      .post('/api/admin/clean')
      .set('x-csrf-token', harness.adminCsrf)
      .send({ days: -1 });
    expect(negative.status).toBe(400);

    const missing = await harness.admin.post('/api/admin/clean').set('x-csrf-token', harness.adminCsrf).send({});
    expect(missing.status).toBe(400);

    const bogus = await harness.admin
      .post('/api/admin/clean')
      .set('x-csrf-token', harness.adminCsrf)
      .send({ days: 'abc' });
    expect(bogus.status).toBe(400);
  });
});

describe('GET /api/admin/links', () => {
  it('returns a paginated payload with derived fields', async () => {
    const res = await harness.admin.get('/api/admin/links').set('x-test-admin', '1');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(harness.state.links.length);
    expect(res.body.page).toBe(1);
    expect(res.body.pageSize).toBe(10);
    expect(res.body.items).toHaveLength(harness.state.links.length);

    const paused = res.body.items.find((item: { alias: string }) => item.alias === 'bravo');
    expect(paused.effectiveStatus).toBe('paused');
    expect(paused.ownerLabel).toBe('历史链接');

    const expired = res.body.items.find((item: { alias: string }) => item.alias === 'delta');
    expect(expired.effectiveStatus).toBe('expired');

    const limited = res.body.items.find((item: { alias: string }) => item.alias === 'echo');
    expect(limited.effectiveStatus).toBe('limit_reached');
  });

  it('filters by search term across alias and destination URL', async () => {
    const byAlias = await harness.admin.get('/api/admin/links?q=alpha');
    expect(byAlias.body.items).toHaveLength(1);
    expect(byAlias.body.items[0].alias).toBe('alpha');

    const byUrl = await harness.admin.get('/api/admin/links?q=other.test');
    expect(byUrl.body.items).toHaveLength(1);
    expect(byUrl.body.items[0].alias).toBe('carol');

    const none = await harness.admin.get('/api/admin/links?q=does-not-exist');
    expect(none.body.items).toEqual([]);
    expect(none.body.total).toBe(0);
  });

  it('escapes LIKE wildcards in the search term', async () => {
    await harness.admin.get('/api/admin/links?q=100%25off');
    const call = harness.state.queries.find((item) => item.sql.includes('LIKE ?'));
    expect(call?.params[0]).toBe('%100\\%off%');
  });

  it('applies the status filter', async () => {
    const active = await harness.admin.get('/api/admin/links?status=active');
    const aliases = active.body.items.map((item: { alias: string }) => item.alias);
    expect(aliases).toContain('alpha');
    expect(aliases).not.toContain('bravo');
    expect(aliases).not.toContain('delta');
    expect(aliases).not.toContain('echo');

    const paused = await harness.admin.get('/api/admin/links?status=paused');
    expect(paused.body.items.map((item: { alias: string }) => item.alias)).toEqual(['bravo']);

    const expired = await harness.admin.get('/api/admin/links?status=expired');
    expect(expired.body.items.map((item: { alias: string }) => item.alias)).toEqual(['delta']);

    const limited = await harness.admin.get('/api/admin/links?status=limit_reached');
    expect(limited.body.items.map((item: { alias: string }) => item.alias)).toEqual(['echo']);

    const all = await harness.admin.get('/api/admin/links?status=all');
    expect(all.body.total).toBe(harness.state.links.length);

    const unknown = await harness.admin.get('/api/admin/links?status=bogus');
    expect(unknown.body.total).toBe(harness.state.links.length);
  });

  it('whitelists the sort column and direction', async () => {
    const byHits = await harness.admin.get('/api/admin/links?sortBy=hits&sortDir=asc');
    const hits = byHits.body.items.map((item: { hits: number }) => item.hits);
    expect(hits).toEqual([...hits].sort((a: number, b: number) => a - b));
    expect(
      harness.state.queries.some((call) => call.sql.includes('ORDER BY hits ASC'))
    ).toBe(true);

    const byId = await harness.admin.get('/api/admin/links?sortBy=id&sortDir=desc');
    expect(harness.state.queries.some((call) => call.sql.includes('ORDER BY id DESC'))).toBe(true);
    expect(byId.body.items[0].id).toBe(6);

    // Unknown columns fall back to the safe default instead of reaching SQL.
    await harness.admin.get('/api/admin/links?sortBy=hits%3B%20DROP%20TABLE%20links&sortDir=sideways');
    const injectionCalls = harness.state.queries.filter((call) => call.sql.includes('DROP TABLE'));
    expect(injectionCalls).toEqual([]);
    expect(harness.state.queries.some((call) => call.sql.includes('ORDER BY date DESC'))).toBe(true);
  });

  it('paginates with bounded page and page size', async () => {
    const page1 = await harness.admin.get('/api/admin/links?page=1&pageSize=2&sortBy=id&sortDir=asc');
    expect(page1.body.items).toHaveLength(2);
    expect(page1.body.totalPages).toBe(3);
    expect(page1.body.items[0].id).toBe(1);

    const page2 = await harness.admin.get('/api/admin/links?page=2&pageSize=2&sortBy=id&sortDir=asc');
    expect(page2.body.items[0].id).toBe(3);

    const clamped = await harness.admin.get('/api/admin/links?page=1&pageSize=9999');
    expect(clamped.body.pageSize).toBe(100);

    const zeros = await harness.admin.get('/api/admin/links?page=0&pageSize=0');
    expect(zeros.body.page).toBe(1);
    expect(zeros.body.pageSize).toBe(10);
  });
});

describe('POST /api/admin/links/:id/toggle', () => {
  it('pauses an active link and audits it', async () => {
    const res = await harness.admin
      .post('/api/admin/links/1/toggle')
      .set('x-csrf-token', harness.adminCsrf);

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('paused');
    expect(harness.state.links.find((row) => row.id === 1)?.status).toBe('paused');
    expect(auditActions(harness.state)).toContain('link.paused');
  });

  it('resumes a paused link and audits it', async () => {
    const res = await harness.admin
      .post('/api/admin/links/2/toggle')
      .set('x-csrf-token', harness.adminCsrf);

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('active');
    expect(harness.state.links.find((row) => row.id === 2)?.status).toBe('active');
    expect(auditActions(harness.state)).toContain('link.resumed');
  });

  it('returns 404 for an unknown link', async () => {
    const res = await harness.admin
      .post('/api/admin/links/999/toggle')
      .set('x-csrf-token', harness.adminCsrf);
    expect(res.status).toBe(404);
  });
});

describe('DELETE /api/admin/links/:id', () => {
  it('removes the link together with its clicks and audits the deletion', async () => {
    const res = await harness.admin
      .delete('/api/admin/links/1')
      .set('x-csrf-token', harness.adminCsrf);

    expect(res.status).toBe(200);
    expect(harness.state.links.some((row) => row.id === 1)).toBe(false);
    expect(harness.state.clicks.some((row) => row.link_id === 1)).toBe(false);
    // Other links keep their click history.
    expect(harness.state.clicks).toHaveLength(1);

    const audit = harness.state.audits.find((row) => row.action === 'link.deleted');
    expect(audit?.target_id).toBe(1);
    expect(JSON.parse(String(audit?.metadata_json))).toEqual({ alias: 'alpha' });
  });
});

describe('users', () => {
  it('lists users ordered by moderation priority', async () => {
    const res = await harness.admin.get('/api/admin/users');
    expect(res.status).toBe(200);
    expect(res.body.items.map((item: { status: string }) => item.status)).toEqual([
      'pending',
      'approved',
      'suspended',
    ]);
    expect(harness.state.queries.some((call) => call.sql.includes("FIELD(status, 'pending'"))).toBe(true);
    expect(res.body.items[0].displayName).toBe('Pending One');
  });

  it('filters users by status', async () => {
    const res = await harness.admin.get('/api/admin/users?status=approved');
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].id).toBe(2);

    const ignored = await harness.admin.get('/api/admin/users?status=nonsense');
    expect(ignored.body.items).toHaveLength(3);
  });

  it('approves a user and stamps approved_at/approved_by', async () => {
    const res = await harness.admin
      .post('/api/admin/users/1/status')
      .set('x-csrf-token', harness.adminCsrf)
      .send({ action: 'approve' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('approved');
    const user = harness.state.users.find((row) => row.id === 1);
    expect(user?.status).toBe('approved');
    expect(user?.approved_by).toBe('admin');
    expect(user?.approved_at).not.toBeNull();
    expect(auditActions(harness.state)).toContain('user.approve');
  });

  it('suspends and rejects users with the matching audit action', async () => {
    await harness.admin
      .post('/api/admin/users/2/status')
      .set('x-csrf-token', harness.adminCsrf)
      .send({ action: 'suspend' });
    expect(harness.state.users.find((row) => row.id === 2)?.status).toBe('suspended');
    expect(harness.state.users.find((row) => row.id === 2)?.approved_at).toBeNull();

    await harness.admin
      .post('/api/admin/users/3/status')
      .set('x-csrf-token', harness.adminCsrf)
      .send({ action: 'reject' });
    expect(harness.state.users.find((row) => row.id === 3)?.status).toBe('rejected');

    expect(auditActions(harness.state)).toEqual(
      expect.arrayContaining(['user.suspend', 'user.reject'])
    );
  });

  it('rejects unsupported actions and invalid ids', async () => {
    const badAction = await harness.admin
      .post('/api/admin/users/1/status')
      .set('x-csrf-token', harness.adminCsrf)
      .send({ action: 'promote' });
    expect(badAction.status).toBe(400);

    const badId = await harness.admin
      .post('/api/admin/users/0/status')
      .set('x-csrf-token', harness.adminCsrf)
      .send({ action: 'approve' });
    expect(badId.status).toBe(400);
  });
});

describe('blocked domains', () => {
  it('lists domains with enabled first', async () => {
    harness.state.domains.push(makeDomain({ id: 2, hostname: 'off.example', enabled: 0 }));
    const res = await harness.admin.get('/api/admin/blocked-domains');
    expect(res.status).toBe(200);
    expect(res.body.items[0].enabled).toBe(true);
    expect(harness.state.queries.some((call) => call.sql.includes('ORDER BY enabled DESC'))).toBe(true);
  });

  it('normalises a submitted hostname before inserting', async () => {
    const res = await harness.admin
      .post('/api/admin/blocked-domains')
      .set('x-csrf-token', harness.adminCsrf)
      .send({ hostname: '  https://Evil.Example./path/to?x=1  ', note: 'spam' });

    expect(res.status).toBe(200);
    const insert = harness.state.executes.find((call) => call.sql.startsWith('INSERT INTO shortny_blocked_domains'));
    expect(insert?.params[0]).toBe('evil.example');
    expect(insert?.params[1]).toBe('spam');
    expect(insert?.params[2]).toBe('admin');
    expect(insert?.params[3]).toBe('spam');
    expect(insert?.params[4]).toBe('admin');
    expect(insert?.sql).toContain('ON DUPLICATE KEY UPDATE');
    expect(insert?.sql).toContain('enabled = 1');
    expect(auditActions(harness.state)).toContain('blocked_domain.created');
  });

  it('re-enables an existing rule and updates its note', async () => {
    const res = await harness.admin
      .post('/api/admin/blocked-domains')
      .set('x-csrf-token', harness.adminCsrf)
      .send({ hostname: 'evil.example', note: 're-added' });

    expect(res.status).toBe(200);
    expect(harness.state.domains).toHaveLength(1);
    expect(harness.state.domains[0].note).toBe('re-added');
    expect(harness.state.domains[0].enabled).toBe(1);
  });

  it('rejects hostnames that are not plausible DNS names', async () => {
    for (const hostname of ['', '   ', 'not a host', '-bad.example', 'x'.repeat(300), 'http://']) {
      const res = await harness.admin
        .post('/api/admin/blocked-domains')
        .set('x-csrf-token', harness.adminCsrf)
        .send({ hostname });
      expect(res.status, `hostname=${JSON.stringify(hostname)}`).toBe(400);
    }
  });

  it('toggles the enabled flag and audits both directions', async () => {
    await harness.admin
      .patch('/api/admin/blocked-domains/1')
      .set('x-csrf-token', harness.adminCsrf)
      .send({ enabled: false });
    expect(harness.state.domains[0].enabled).toBe(0);
    expect(auditActions(harness.state)).toContain('blocked_domain.disable');

    await harness.admin
      .patch('/api/admin/blocked-domains/1')
      .set('x-csrf-token', harness.adminCsrf)
      .send({ enabled: true });
    expect(harness.state.domains[0].enabled).toBe(1);
    expect(auditActions(harness.state)).toContain('blocked_domain.enable');
  });

  it('deletes a rule and audits the hostname', async () => {
    const res = await harness.admin
      .delete('/api/admin/blocked-domains/1')
      .set('x-csrf-token', harness.adminCsrf);

    expect(res.status).toBe(200);
    expect(harness.state.domains).toHaveLength(0);
    const audit = harness.state.audits.find((row) => row.action === 'blocked_domain.delete');
    expect(audit?.target_id).toBe(1);
    expect(JSON.parse(String(audit?.metadata_json))).toEqual({ hostname: 'evil.example' });
  });
});

describe('GET /api/admin/audit', () => {
  it('defaults to fifty rows per page', async () => {
    await harness.admin.get('/api/admin/audit');
    const call = harness.state.queries.find((item) => item.sql.startsWith('SELECT * FROM shortny_audit_logs'));
    expect(call?.sql).toContain('LIMIT ? OFFSET ?');
    expect(call?.params.slice(-2)).toEqual([50, 0]);
  });

  it('filters by action and parses metadata safely', async () => {
    harness.state.audits.push(
      {
        id: 1,
        actor_type: 'admin',
        actor_user_id: null,
        action: 'link.deleted',
        target_type: 'link',
        target_id: 7,
        metadata_json: '{"alias":"abc"}',
        ip_hash: '',
        created_at: daysAgo(0),
      } as AuditLogRow,
      {
        id: 2,
        actor_type: 'admin',
        actor_user_id: null,
        action: 'settings.updated',
        target_type: 'settings',
        target_id: null,
        metadata_json: 'not-json',
        ip_hash: '',
        created_at: daysAgo(0),
      } as AuditLogRow
    );

    const filtered = await harness.admin.get('/api/admin/audit?action=link.deleted');
    expect(filtered.body.total).toBe(1);
    expect(filtered.body.items[0].metadata).toEqual({ alias: 'abc' });
    expect(harness.state.queries.some((call) => call.sql.includes('WHERE action = ?'))).toBe(true);

    const all = await harness.admin.get('/api/admin/audit?pageSize=2');
    expect(all.body.pageSize).toBe(2);
    expect(all.body.totalPages).toBe(1);
    const broken = all.body.items.find((item: { action: string }) => item.action === 'settings.updated');
    expect(broken.metadata).toEqual({ raw: 'not-json' });
  });
});

describe('settings', () => {
  it('returns all four sections with the logo split into light/dark', async () => {
    const res = await harness.admin.get('/api/admin/settings');
    expect(res.status).toBe(200);
    expect(res.body.general.logoLight).toBe('img/logo-light.png');
    expect(res.body.general.logoDark).toBe('img/logo-dark.png');
    expect(res.body.general.logoType).toBe(true);
    expect(res.body.general.redirect).toBe(true);
    expect(res.body.general.wait).toBe(10);
    expect(res.body.ads).toEqual({ ad1: 'a1', ad2: 'a2', ad3: 'a3', ad4: 'a4' });
    expect(res.body.css).toBe('body { color: red; }');
    expect(res.body.adminUser).toBe('admin');
  });

  it('treats a logo_url without a separator as light-only', async () => {
    harness.state.settings.logo_url = 'img/logo-light.png';
    const res = await harness.admin.get('/api/admin/settings');
    expect(res.body.general.logoLight).toBe('img/logo-light.png');
    expect(res.body.general.logoDark).toBe('');
  });

  it('updates the general section and joins the logo pair with a semicolon', async () => {
    const res = await harness.admin
      .put('/api/admin/settings/general')
      .set('x-csrf-token', harness.adminCsrf)
      .send({
        name: 'New Name',
        url: 'https://new.example.com',
        logoLight: 'img/l.png',
        logoDark: 'img/d.png',
        logoType: true,
        redirect: false,
        wait: 5,
        email: 'new@example.com',
      });

    expect(res.status).toBe(200);
    expect(harness.state.settings.name).toBe('New Name');
    expect(harness.state.settings.URL).toBe('https://new.example.com');
    expect(harness.state.settings.logo_url).toBe('img/l.png;img/d.png');
    expect(harness.state.settings.email).toBe('new@example.com');
    expect(harness.state.settings.redirect).toBe(0);
    expect(harness.state.settings.logo_type).toBe(1);
    expect(harness.state.settings.wait).toBe(5);

    const audit = harness.state.audits.find((row) => row.action === 'settings.updated');
    expect(JSON.parse(String(audit?.metadata_json))).toEqual({ section: 'general' });
  });

  it('updates the ads section', async () => {
    const res = await harness.admin
      .put('/api/admin/settings/ads')
      .set('x-csrf-token', harness.adminCsrf)
      .send({ ad1: 'b1', ad2: 'b2', ad3: 'b3', ad4: 'b4' });

    expect(res.status).toBe(200);
    expect(harness.state.ads).toEqual({ ad1: 'b1', ad2: 'b2', ad3: 'b3', ad4: 'b4' });
    expect(
      JSON.parse(String(harness.state.audits.at(-1)?.metadata_json))
    ).toEqual({ section: 'ads' });
  });

  it('updates the custom CSS on the backticked column', async () => {
    const res = await harness.admin
      .put('/api/admin/settings/css')
      .set('x-csrf-token', harness.adminCsrf)
      .send({ css: 'body { background: #fff; }' });

    expect(res.status).toBe(200);
    expect(harness.state.settings['cstm-style']).toBe('body { background: #fff; }');
    expect(
      harness.state.executes.some((call) => call.sql.includes('`cstm-style`'))
    ).toBe(true);
  });

  it('updates administrator credentials with a bcrypt hash', async () => {
    const res = await harness.admin
      .put('/api/admin/settings/admin')
      .set('x-csrf-token', harness.adminCsrf)
      .send({ username: 'root', password: 'brand-new-pass', passwordConfirmation: 'brand-new-pass' });

    expect(res.status).toBe(200);
    expect(harness.state.settings.admin_user).toBe('root');
    const stored = String(harness.state.settings.admin_pass);
    expect(stored).not.toBe('brand-new-pass');
    expect(stored.startsWith('$2')).toBe(true);
    expect(await verifyPassword('brand-new-pass', stored)).toBe(true);
    expect(
      JSON.parse(String(harness.state.audits.at(-1)?.metadata_json))
    ).toEqual({ section: 'admin' });
  });

  it('rejects mismatched, blank or missing administrator credentials', async () => {
    const mismatch = await harness.admin
      .put('/api/admin/settings/admin')
      .set('x-csrf-token', harness.adminCsrf)
      .send({ username: 'root', password: 'one', passwordConfirmation: 'two' });
    expect(mismatch.status).toBe(400);

    const blankPassword = await harness.admin
      .put('/api/admin/settings/admin')
      .set('x-csrf-token', harness.adminCsrf)
      .send({ username: 'root', password: '', passwordConfirmation: '' });
    expect(blankPassword.status).toBe(400);

    const blankUser = await harness.admin
      .put('/api/admin/settings/admin')
      .set('x-csrf-token', harness.adminCsrf)
      .send({ username: '  ', password: 'same', passwordConfirmation: 'same' });
    expect(blankUser.status).toBe(400);

    // Nothing was persisted by the rejected attempts.
    expect(harness.state.settings.admin_user).toBe('admin');
  });
});
