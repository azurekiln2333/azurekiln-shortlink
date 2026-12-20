import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  appConfig,
  parseCommaList,
  parseDbHostAndPort,
  platformEnv,
  resetConfigCache,
  setConfigFilePathForTesting,
} from '../src/config.js';
import { privacyHash, rateLimitSubject } from '../src/services/platform.js';
import type { Request } from 'express';

const MANAGED_KEYS = [
  'PORT',
  'APP_DEBUG',
  'SHORTNY_DB_HOST',
  'SHORTNY_DB_PORT',
  'SHORTNY_DB_PASS',
  'SHORTNY_DB_USER',
  'SHORTNY_DB_NAME',
  'SHORTNY_ANALYTICS_SALT',
  'SHORTNY_ANALYTICS_ENABLED',
];

let tmpDir = '';

function writeConfigFile(contents: Record<string, unknown>): string {
  const filePath = path.join(tmpDir, 'config.json');
  fs.writeFileSync(filePath, JSON.stringify(contents), 'utf8');
  return filePath;
}

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shortny-config-'));
  for (const key of MANAGED_KEYS) {
    delete process.env[key];
  }
  resetConfigCache();
  // Point at a non-existent file so the repository config.json never leaks in.
  setConfigFilePathForTesting(path.join(tmpDir, 'missing.json'));
});

afterEach(() => {
  for (const key of MANAGED_KEYS) {
    delete process.env[key];
  }
  setConfigFilePathForTesting(null);
  resetConfigCache();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('appConfig precedence', () => {
  it('falls back to built-in defaults when nothing is configured', () => {
    expect(appConfig('PORT')).toBe('3000');
    expect(appConfig('SHORTNY_DB_PORT')).toBe('3306');
    expect(appConfig('SHORTNY_DB_HOST')).toBe('127.0.0.1');
  });

  it('returns the caller fallback for unknown keys', () => {
    expect(appConfig('SHORTNY_UNKNOWN_SETTING', 'fallback-value')).toBe('fallback-value');
  });

  it('prefers config.json over built-in defaults', () => {
    const filePath = writeConfigFile({ PORT: '8080', SHORTNY_DB_HOST: 'db.internal' });
    setConfigFilePathForTesting(filePath);
    resetConfigCache();

    expect(appConfig('PORT')).toBe('8080');
    expect(appConfig('SHORTNY_DB_HOST')).toBe('db.internal');
    expect(appConfig('SHORTNY_DB_PORT')).toBe('3306');
  });

  it('prefers environment variables over config.json', () => {
    const filePath = writeConfigFile({ PORT: '8080', SHORTNY_DB_HOST: 'db.internal' });
    setConfigFilePathForTesting(filePath);
    resetConfigCache();
    process.env.PORT = '9090';

    expect(appConfig('PORT')).toBe('9090');
    expect(appConfig('SHORTNY_DB_HOST')).toBe('db.internal');
  });

  it('treats an empty environment variable as an explicit override', () => {
    const filePath = writeConfigFile({ SHORTNY_DB_USER: 'file-user' });
    setConfigFilePathForTesting(filePath);
    resetConfigCache();
    process.env.SHORTNY_DB_USER = '';

    expect(appConfig('SHORTNY_DB_USER')).toBe('');
  });

  it('preserves surrounding whitespace in database passwords', () => {
    process.env.SHORTNY_DB_PASS = '  p@ss word  ';
    expect(appConfig('SHORTNY_DB_PASS')).toBe('  p@ss word  ');
    // platformEnv trims, appConfig must not: DB auth breaks on trimmed secrets.
    expect(platformEnv('SHORTNY_DB_PASS')).toBe('p@ss word');
  });

  it('trims values through platformEnv', () => {
    process.env.APP_DEBUG = '  1  ';
    expect(appConfig('APP_DEBUG')).toBe('  1  ');
    expect(platformEnv('APP_DEBUG')).toBe('1');
  });

  it('ignores a malformed config.json file', () => {
    const filePath = path.join(tmpDir, 'broken.json');
    fs.writeFileSync(filePath, '{ not json', 'utf8');
    setConfigFilePathForTesting(filePath);
    resetConfigCache();

    expect(appConfig('PORT')).toBe('3000');
  });
});

describe('parseDbHostAndPort', () => {
  it('uses defaults when nothing is set', () => {
    expect(parseDbHostAndPort()).toEqual({ host: '127.0.0.1', port: 3306 });
  });

  it('reads host and port from separate keys', () => {
    process.env.SHORTNY_DB_HOST = 'mysql.internal';
    process.env.SHORTNY_DB_PORT = '3307';
    expect(parseDbHostAndPort()).toEqual({ host: 'mysql.internal', port: 3307 });
  });

  it('supports legacy host:port notation', () => {
    process.env.SHORTNY_DB_HOST = 'mysql.internal:3310';
    expect(parseDbHostAndPort()).toEqual({ host: 'mysql.internal', port: 3310 });
  });

  it('keeps bracketed IPv6 hosts intact', () => {
    process.env.SHORTNY_DB_HOST = '[::1]';
    process.env.SHORTNY_DB_PORT = '3308';
    expect(parseDbHostAndPort()).toEqual({ host: '[::1]', port: 3308 });
  });

  it('falls back to 3306 for invalid ports', () => {
    process.env.SHORTNY_DB_HOST = 'localhost';
    process.env.SHORTNY_DB_PORT = 'not-a-port';
    expect(parseDbHostAndPort()).toEqual({ host: 'localhost', port: 3306 });
  });

  it('falls back to 127.0.0.1 for a blank host', () => {
    process.env.SHORTNY_DB_HOST = '   ';
    expect(parseDbHostAndPort().host).toBe('127.0.0.1');
  });
});

describe('parseCommaList', () => {
  it('splits, trims and drops empty entries', () => {
    expect(parseCommaList(' a, b ,,c , ')).toEqual(['a', 'b', 'c']);
  });

  it('returns an empty array for blank input', () => {
    expect(parseCommaList('   ')).toEqual([]);
  });
});

describe('privacyHash', () => {
  it('returns an empty string when no analytics salt is configured', () => {
    process.env.SHORTNY_ANALYTICS_SALT = '';
    expect(privacyHash('203.0.113.7')).toBe('');
  });

  it('produces a stable sha256 hex digest salted with the configured value', () => {
    process.env.SHORTNY_ANALYTICS_SALT = 'test-salt';
    const first = privacyHash('203.0.113.7');
    const second = privacyHash('203.0.113.7');
    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(first).not.toBe(privacyHash('203.0.113.8'));
  });

  it('changes when the salt changes', () => {
    process.env.SHORTNY_ANALYTICS_SALT = 'salt-one';
    const first = privacyHash('203.0.113.7');
    process.env.SHORTNY_ANALYTICS_SALT = 'salt-two';
    expect(privacyHash('203.0.113.7')).not.toBe(first);
  });
});

describe('rateLimitSubject', () => {
  function fakeRequest(overrides: Partial<Request> & { session?: Record<string, unknown> } = {}): Request {
    return {
      ip: '198.51.100.9',
      socket: { remoteAddress: '198.51.100.9' },
      session: {},
      ...overrides,
    } as unknown as Request;
  }

  it('hashes the client IP when the request is anonymous', () => {
    process.env.SHORTNY_ANALYTICS_SALT = 'rate-salt';
    const subject = rateLimitSubject(fakeRequest());
    expect(subject).toMatch(/^[0-9a-f]{64}$/);
    expect(subject).not.toContain('198.51.100.9');
  });

  it('separates identifiers for different IPs', () => {
    process.env.SHORTNY_ANALYTICS_SALT = 'rate-salt';
    const other = fakeRequest({ ip: '198.51.100.10' });
    expect(rateLimitSubject(fakeRequest())).not.toBe(rateLimitSubject(other));
  });

  it('uses the user id when a session user is present', () => {
    process.env.SHORTNY_ANALYTICS_SALT = 'rate-salt';
    const asUser = rateLimitSubject(fakeRequest({ session: { userId: 42 } }));
    const asAnonymous = rateLimitSubject(fakeRequest());
    expect(asUser).not.toBe(asAnonymous);
  });

  it('appends the optional suffix to the hashed identity', () => {
    process.env.SHORTNY_ANALYTICS_SALT = 'rate-salt';
    const plain = rateLimitSubject(fakeRequest());
    const suffixed = rateLimitSubject(fakeRequest(), 'link-7');
    expect(suffixed).not.toBe(plain);
  });

  it('falls back to a built-in salt when none is configured', () => {
    process.env.SHORTNY_ANALYTICS_SALT = '';
    expect(rateLimitSubject(fakeRequest())).toMatch(/^[0-9a-f]{64}$/);
  });
});
