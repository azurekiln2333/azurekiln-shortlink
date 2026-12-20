import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const REPO_ROOT = path.resolve(__dirname, '..', '..');

const DEFAULTS: Record<string, string> = {
  PORT: '3000',
  APP_DEBUG: '0',
  APP_INSTALL_LOCK: '0',
  TRUST_PROXY: '1',
  SESSION_SECRET: '',
  SHORTNY_DB_HOST: '127.0.0.1',
  SHORTNY_DB_PORT: '3306',
  SHORTNY_DB_USER: '',
  SHORTNY_DB_PASS: '',
  SHORTNY_DB_NAME: '',
  OAUTH2_ISSUER: '',
  OAUTH2_AUTHORIZATION_ENDPOINT: '',
  OAUTH2_TOKEN_ENDPOINT: '',
  OAUTH2_USERINFO_ENDPOINT: '',
  OAUTH2_CLIENT_ID: '',
  OAUTH2_CLIENT_SECRET: '',
  OAUTH2_REDIRECT_URI: '',
  OAUTH2_USER_REDIRECT_URI: '',
  OAUTH2_SCOPES: 'openid profile email',
  OAUTH2_ADMIN_EMAILS: '',
  OAUTH2_ADMIN_SUBJECTS: '',
  ALLOW_LEGACY_ADMIN_LOGIN: '0',
  SHORTNY_API_ORIGINS: '',
  SHORTNY_ANALYTICS_ENABLED: '1',
  SHORTNY_ANALYTICS_SALT: '',
  SHORTNY_ANALYTICS_RETENTION_DAYS: '180',
  SMTP_HOST: '',
  SMTP_PORT: '587',
  SMTP_SECURE: '0',
  SMTP_USER: '',
  SMTP_PASS: '',
  SMTP_FROM: '',
};

let dotenvLoaded = false;
let cachedFileConfig: Record<string, string> | null = null;
let customConfigPath: string | null = null;

export function setConfigFilePathForTesting(filePath: string | null): void {
  customConfigPath = filePath;
  cachedFileConfig = null;
}

export function resetConfigCache(): void {
  cachedFileConfig = null;
}

function loadDotenvOnce(): void {
  if (dotenvLoaded) return;
  dotenvLoaded = true;
  const envPath = path.join(REPO_ROOT, '.env');
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath, override: false });
  }
}

function loadFileConfig(): Record<string, string> {
  if (cachedFileConfig !== null) {
    return cachedFileConfig;
  }

  const candidatePath = customConfigPath ?? path.join(REPO_ROOT, 'config.json');
  const result: Record<string, string> = {};
  if (fs.existsSync(candidatePath)) {
    try {
      const raw = fs.readFileSync(candidatePath, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [k, v] of Object.entries(parsed)) {
          if (v !== undefined && v !== null) {
            result[k] = String(v);
          }
        }
      }
    } catch {
      // Ignore malformed optional config file; defaults and env vars remain active.
    }
  }
  cachedFileConfig = result;
  return result;
}

/**
 * Precedence: process.env (including explicit empty string) > config.json > defaults > caller fallback.
 * Preserves whitespace (important for DB passwords).
 */
export function appConfig(name: string, fallback = ''): string {
  loadDotenvOnce();
  const envVal = process.env[name];
  if (envVal !== undefined) {
    return envVal;
  }

  const fileCfg = loadFileConfig();
  if (Object.prototype.hasOwnProperty.call(fileCfg, name)) {
    return fileCfg[name];
  }

  if (Object.prototype.hasOwnProperty.call(DEFAULTS, name)) {
    return DEFAULTS[name];
  }

  return fallback;
}

export function platformEnv(name: string, fallback = ''): string {
  return appConfig(name, fallback).trim();
}

export function parseDbHostAndPort(): { host: string; port: number } {
  const rawHost = appConfig('SHORTNY_DB_HOST', '127.0.0.1').trim() || '127.0.0.1';
  const rawPort = Number.parseInt(appConfig('SHORTNY_DB_PORT', '3306').trim(), 10);
  const defaultPort = Number.isFinite(rawPort) && rawPort > 0 ? rawPort : 3306;

  // Support legacy host:port notation when not an IPv6 bracketed address without port.
  if (rawHost.includes(':') && !rawHost.startsWith('[')) {
    const parts = rawHost.split(':');
    if (parts.length === 2) {
      const parsedPort = Number.parseInt(parts[1], 10);
      if (Number.isFinite(parsedPort) && parsedPort > 0) {
        return { host: parts[0], port: parsedPort };
      }
    }
  }
  return { host: rawHost, port: defaultPort };
}

export function parseCommaList(value: string): string[] {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}
