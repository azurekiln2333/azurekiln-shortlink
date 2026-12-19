import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import {
  authenticateApiKey,
  createUserApiKey,
  isDestinationDomainBlocked,
  normalizedUrlHost,
  parseUserAgent,
} from '../src/services/platform.js';
import { hashPassword, verifyPassword } from '../src/services/password.js';
import { formatDateValue, parseDateTimestamp, timeAgo } from '../src/services/time.js';
import { resetSchemaReadyForTesting } from '../src/schema.js';
import type { DbClient } from '../src/types.js';

interface RecordedCall {
  sql: string;
  params: unknown[];
}

function createMockDb(handlers: {
  query?: (sql: string, params: unknown[]) => unknown[];
  execute?: (sql: string, params: unknown[]) => { affectedRows: number; insertId: number };
}) {
  const queries: RecordedCall[] = [];
  const executes: RecordedCall[] = [];
  const db: DbClient = {
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      queries.push({ sql, params });
      return (handlers.query ? handlers.query(sql, params) : []) as T[];
    },
    async execute(sql: string, params: unknown[] = []) {
      executes.push({ sql, params });
      return handlers.execute ? handlers.execute(sql, params) : { affectedRows: 1, insertId: 0 };
    },
    async close() {},
  };
  return { db, queries, executes };
}

function schemaQueryStub(): unknown[] {
  // ensureUserSchema / ensurePlatformSchema probe information_schema first.
  return [{ total: 0 }];
}

beforeEach(() => {
  resetSchemaReadyForTesting();
});

afterEach(() => {
  vi.useRealTimers();
  delete process.env.SHORTNY_ANALYTICS_SALT;
});

describe('parseUserAgent', () => {
  it('classifies desktop Chrome on Windows', () => {
    const ua =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
    expect(parseUserAgent(ua)).toEqual({ device: 'desktop', browser: 'Chrome', os: 'Windows' });
  });

  it('classifies mobile Safari on iOS', () => {
    const ua =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
    expect(parseUserAgent(ua)).toEqual({ device: 'mobile', browser: 'Safari', os: 'iOS' });
  });

  it('classifies tablets as tablet rather than mobile', () => {
    const ua =
      'Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Tablet';
    expect(parseUserAgent(ua).device).toBe('tablet');
    expect(parseUserAgent(ua).browser).toBe('Chrome');
    expect(parseUserAgent(ua).os).toBe('Android');
  });

  it('prefers Edge and Opera over Chrome tokens', () => {
    const edgeUa =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0';
    expect(parseUserAgent(edgeUa).browser).toBe('Edge');

    const operaUa =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 OPR/109.0.0.0';
    expect(parseUserAgent(operaUa).browser).toBe('Opera');
  });

  it('detects Firefox on Linux', () => {
    const ua = 'Mozilla/5.0 (X11; Linux x86_64; rv:125.0) Gecko/20100101 Firefox/125.0';
    expect(parseUserAgent(ua)).toEqual({ device: 'desktop', browser: 'Firefox', os: 'Linux' });
  });

  it('detects macOS', () => {
    const ua =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15';
    expect(parseUserAgent(ua)).toEqual({ device: 'desktop', browser: 'Safari', os: 'macOS' });
  });

  it('falls back to Other for empty or unknown user agents', () => {
    expect(parseUserAgent('')).toEqual({ device: 'desktop', browser: 'Other', os: 'Other' });
    expect(parseUserAgent('curl/8.5.0')).toEqual({ device: 'desktop', browser: 'Other', os: 'Other' });
  });
});

describe('normalizedUrlHost', () => {
  it('returns the lowercase host of a URL', () => {
    expect(normalizedUrlHost('https://Example.COM/foo?bar=1')).toBe('example.com');
  });

  it('strips trailing dots from the host', () => {
    expect(normalizedUrlHost('https://example.com.../')).toBe('example.com');
  });

  it('returns an empty string for invalid URLs', () => {
    expect(normalizedUrlHost('not a url')).toBe('');
    expect(normalizedUrlHost('')).toBe('');
  });
});

describe('isDestinationDomainBlocked', () => {
  it('blocks exact host matches', async () => {
    const { db } = createMockDb({ query: () => [{ hostname: 'evil.example' }] });
    expect(await isDestinationDomainBlocked(db, 'evil.example')).toBe(true);
  });

  it('blocks subdomains of a blocked host', async () => {
    const { db } = createMockDb({ query: () => [{ hostname: 'evil.example' }] });
    expect(await isDestinationDomainBlocked(db, 'cdn.evil.example')).toBe(true);
    expect(await isDestinationDomainBlocked(db, 'EVIL.EXAMPLE.')).toBe(true);
  });

  it('does not block lookalike hosts that merely end with the same suffix', async () => {
    const { db } = createMockDb({ query: () => [{ hostname: 'evil.example' }] });
    expect(await isDestinationDomainBlocked(db, 'notevil.example')).toBe(false);
  });

  it('returns false when no blocked domains exist or the host is empty', async () => {
    const { db } = createMockDb({ query: () => [] });
    expect(await isDestinationDomainBlocked(db, 'example.com')).toBe(false);
    expect(await isDestinationDomainBlocked(db, '   ')).toBe(false);
  });
});

describe('verifyPassword', () => {
  it('verifies PHP $2y$ bcrypt hashes', async () => {
    const hash = bcrypt.hashSync('secret-pass', 10).replace(/^\$2[ab]\$/, '$2y$');
    expect(hash.startsWith('$2y$')).toBe(true);
    expect(await verifyPassword('secret-pass', hash)).toBe(true);
    expect(await verifyPassword('wrong-pass', hash)).toBe(false);
  });

  it('verifies $2a$ and $2b$ bcrypt hashes', async () => {
    const hash = bcrypt.hashSync('another-secret', 10);
    expect(await verifyPassword('another-secret', hash)).toBe(true);
    expect(await verifyPassword('not-it', hash)).toBe(false);
  });

  it('rejects legacy plaintext unless explicitly allowed', async () => {
    expect(await verifyPassword('plain-pass', 'plain-pass')).toBe(false);
    expect(await verifyPassword('plain-pass', 'plain-pass', true)).toBe(true);
    expect(await verifyPassword('other', 'plain-pass', true)).toBe(false);
  });

  it('returns false for empty stored hashes', async () => {
    expect(await verifyPassword('x', '')).toBe(false);
    expect(await verifyPassword('x', '', true)).toBe(false);
  });
});

describe('hashPassword', () => {
  it('produces a bcrypt hash that verifies with the original password', async () => {
    const hash = await hashPassword('my-password');
    expect(hash.startsWith('$2')).toBe(true);
    expect(hash).not.toBe('my-password');
    expect(await verifyPassword('my-password', hash)).toBe(true);
    expect(await verifyPassword('my-password!', hash)).toBe(false);
  });
});

describe('time helpers', () => {
  it('formats dates as MySQL datetime strings', () => {
    const date = new Date(2025, 0, 2, 3, 4, 5);
    expect(formatDateValue(date)).toBe('2025-01-02 03:04:05');
    expect(formatDateValue(null)).toBeNull();
    expect(formatDateValue('2025-01-02 03:04:05')).toBe('2025-01-02 03:04:05');
  });

  it('parses MySQL datetime strings', () => {
    expect(parseDateTimestamp('2025-01-02 03:04:05')).toBe(new Date('2025-01-02T03:04:05').getTime());
    expect(parseDateTimestamp('nonsense')).toBeNull();
    expect(parseDateTimestamp(null)).toBeNull();
  });

  it('describes relative times in Chinese', () => {
    const now = new Date(2025, 5, 10, 12, 0, 0).getTime();
    const ago = (seconds: number) => new Date(now - seconds * 1000);
    expect(timeAgo(ago(5), now)).toBe('5 秒前');
    expect(timeAgo(ago(125), now)).toBe('2 分钟前');
    expect(timeAgo(ago(3 * 3600), now)).toBe('3 小时前');
    expect(timeAgo(ago(2 * 86400), now)).toBe('2 天前');
    expect(timeAgo(ago(90 * 86400), now)).toBe('3 个月前');
    expect(timeAgo(ago(400 * 86400), now)).toBe('1 年前');
    expect(timeAgo(null, now)).toBe('未知');
  });
});

describe('API keys', () => {
  it('createUserApiKey generates an ak_ token, stores only its sha256 hash and prefix', async () => {
    const { db, executes } = createMockDb({
      execute: () => ({ affectedRows: 1, insertId: 7 }),
    });
    const created = await createUserApiKey(db, 12, '  my laptop  ');

    expect(created.id).toBe(7);
    expect(created.label).toBe('my laptop');
    expect(created.token).toMatch(/^ak_[0-9a-f]{48}$/);
    expect(created.keyPrefix).toBe(created.token.slice(0, 12));

    const insert = executes.find((call) => call.sql.startsWith('INSERT INTO shortny_api_keys'));
    expect(insert).toBeDefined();
    expect(insert?.params[0]).toBe(12);
    expect(insert?.params[1]).toBe('my laptop');
    expect(insert?.params[2]).toBe(created.keyPrefix);
    expect(insert?.params[3]).toBe(crypto.createHash('sha256').update(created.token).digest('hex'));
    // The raw token must never be persisted.
    expect(insert?.params).not.toContain(created.token);
  });

  it('authenticateApiKey looks up by hash, touches last_used_at and returns the approved user', async () => {
    const token = 'ak_' + 'ab'.repeat(24);
    const keyHash = crypto.createHash('sha256').update(token).digest('hex');
    const keyRow = { id: 5, user_id: 12, key_hash: keyHash, revoked_at: null };
    const userRow = { id: 12, status: 'approved', display_name: 'Tester' };

    const { db, queries, executes } = createMockDb({
      query: (sql, params) => {
        if (sql.includes('information_schema')) return schemaQueryStub();
        if (sql.startsWith('CREATE TABLE')) return [];
        if (sql.includes('FROM shortny_api_keys')) {
          return params[0] === keyHash ? [keyRow] : [];
        }
        if (sql.includes('FROM shortny_users')) {
          return params[0] === 12 ? [userRow] : [];
        }
        return [];
      },
    });

    const result = await authenticateApiKey(db, token);
    expect(result?.user).toEqual(userRow);
    expect(result?.key).toEqual(keyRow);
    expect(
      queries.some((call) => call.sql.includes('FROM shortny_api_keys') && call.params[0] === keyHash)
    ).toBe(true);
    expect(
      executes.some(
        (call) => call.sql.startsWith('UPDATE shortny_api_keys SET last_used_at') && call.params[0] === 5
      )
    ).toBe(true);
  });

  it('authenticateApiKey rejects unknown, oversized and unapproved keys', async () => {
    const { db } = createMockDb({
      query: (sql) => {
        if (sql.includes('information_schema')) return schemaQueryStub();
        if (sql.startsWith('CREATE TABLE')) return [];
        return [];
      },
    });
    expect(await authenticateApiKey(db, '')).toBeNull();
    expect(await authenticateApiKey(db, 'ak_' + 'x'.repeat(250))).toBeNull();
    expect(await authenticateApiKey(db, 'ak_' + 'cd'.repeat(24))).toBeNull();

    const pendingKeyHash = crypto.createHash('sha256').update('ak_pending').digest('hex');
    const pendingDb = createMockDb({
      query: (sql, params) => {
        if (sql.includes('information_schema')) return schemaQueryStub();
        if (sql.startsWith('CREATE TABLE')) return [];
        if (sql.includes('FROM shortny_api_keys') && params[0] === pendingKeyHash) {
          return [{ id: 9, user_id: 3, key_hash: pendingKeyHash, revoked_at: null }];
        }
        if (sql.includes('FROM shortny_users')) {
          return [{ id: 3, status: 'pending' }];
        }
        return [];
      },
    }).db;
    expect(await authenticateApiKey(pendingDb, 'ak_pending')).toBeNull();
  });
});
