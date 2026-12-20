import crypto from 'node:crypto';
import type { Request } from 'express';
import { ensurePlatformSchema } from '../schema.js';
import { hashPassword } from './password.js';
import { isDestinationDomainBlocked, normalizedUrlHost } from './platform.js';
import { publicUrl, shortLinkUrl } from './url.js';
import { formatMysqlDateTime } from './time.js';
import type { DbClient, LinkRow } from '../types.js';

export const RANDOM_ALIAS_LENGTH = 5;
export const RANDOM_ALIAS_CHARSET =
  '1234567890QWERTYUOPASDFGHJKLZXCVBNM1234567890qwertyuiopasdfghjkzxcvbnm';

export const RESERVED_ALIASES = [
  'admin',
  'contact',
  'tos',
  'about',
  'api-about',
  '404',
  'api',
  'stats',
  'statics',
  'account',
  'my-links',
] as const;

const RESERVED_SET = new Set<string>(RESERVED_ALIASES.map((item) => item.toLowerCase()));
const ALIAS_PATTERN = /^[A-Za-z0-9_-]{1,16}$/;
const MAX_HITS_LIMIT = 2147483647;
const MAX_URL_LENGTH = 255;

export function isReservedAlias(alias: string): boolean {
  return RESERVED_SET.has(alias.trim().toLowerCase());
}

export function generateRandomAlias(length = RANDOM_ALIAS_LENGTH): string {
  let result = '';
  for (let i = 0; i < length; i++) {
    const idx = crypto.randomInt(0, RANDOM_ALIAS_CHARSET.length);
    result += RANDOM_ALIAS_CHARSET[idx];
  }
  return result;
}

export function validateDestinationUrl(longUrl: string): string {
  const value = String(longUrl ?? '').trim();
  if (value === '' || Buffer.byteLength(value, 'utf8') > MAX_URL_LENGTH) {
    return 'URL is invalid.';
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return 'URL is invalid.';
  }
  const scheme = parsed.protocol.replace(/:$/, '').toLowerCase();
  if ((scheme !== 'http' && scheme !== 'https') || !parsed.hostname) {
    return 'URL is invalid.';
  }
  return '';
}

export interface NormalizedLinkOptions {
  success: boolean;
  error?: string;
  expires_at?: string;
  max_hits?: number | null;
}

export function normalizeLinkOptions(
  expiresAt: unknown = '',
  maxHits: unknown = null
): NormalizedLinkOptions {
  const expiryRaw = expiresAt === null || expiresAt === undefined ? '' : String(expiresAt).trim();
  let normalizedExpiry = '';
  if (expiryRaw !== '') {
    const normalized = expiryRaw.includes('T') ? expiryRaw : expiryRaw.replace(' ', 'T');
    const timestamp = Date.parse(normalized);
    if (Number.isNaN(timestamp) || timestamp <= Date.now()) {
      return { success: false, error: 'Expiration must be a future date and time.' };
    }
    normalizedExpiry = formatMysqlDateTime(new Date(timestamp));
  }

  let normalizedHits: number | null = null;
  if (maxHits === null || maxHits === undefined || maxHits === '') {
    normalizedHits = null;
  } else {
    const raw = String(maxHits).trim();
    if (!/^-?\d+$/.test(raw)) {
      return { success: false, error: 'Maximum clicks must be a positive integer.' };
    }
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > MAX_HITS_LIMIT) {
      return { success: false, error: 'Maximum clicks must be a positive integer.' };
    }
    normalizedHits = parsed;
  }

  return {
    success: true,
    expires_at: normalizedExpiry,
    max_hits: normalizedHits,
  };
}

export type EffectiveStatus = 'active' | 'paused' | 'expired' | 'limit_reached';

export function computeEffectiveStatus(
  link: Pick<LinkRow, 'status' | 'expires_at' | 'max_hits' | 'hits'>,
  nowMs = Date.now()
): EffectiveStatus {
  const status: string = link.status;
  if (status !== 'active') {
    return 'paused';
  }
  if (link.expires_at) {
    const normalized =
      typeof link.expires_at === 'string'
        ? link.expires_at.includes('T')
          ? link.expires_at
          : link.expires_at.replace(' ', 'T')
        : link.expires_at;
    const ts =
      normalized instanceof Date ? normalized.getTime() : Date.parse(normalized as string);
    if (!Number.isNaN(ts) && ts <= nowMs) {
      return 'expired';
    }
  }
  if (link.max_hits !== null && link.max_hits !== undefined && String(link.max_hits) !== '') {
    if (Number(link.hits) >= Number(link.max_hits)) {
      return 'limit_reached';
    }
  }
  return 'active';
}

export interface CreateShortLinkOptions {
  expires_at?: unknown;
  max_hits?: unknown;
}

export interface CreateShortLinkResult {
  success: boolean;
  error?: string;
  id?: number;
  alias?: string;
  longurl?: string;
  shorturl?: string;
  stats?: string;
  expires_at?: string;
  max_hits?: number | null;
}

const STATUS_FOR_INSERT = 'active';

export async function createShortLinkRecord(
  db: DbClient,
  req: Request,
  longUrl: string,
  customAlias = '',
  password = '',
  ownerUserId = 0,
  options: CreateShortLinkOptions = {}
): Promise<CreateShortLinkResult> {
  await ensurePlatformSchema(db);

  const url = String(longUrl ?? '').trim();
  const aliasInput = String(customAlias ?? '').trim();
  const pass = String(password ?? '');

  const urlError = validateDestinationUrl(url);
  if (urlError !== '') {
    return { success: false, error: urlError };
  }

  if (Buffer.byteLength(pass, 'utf8') > MAX_URL_LENGTH) {
    return { success: false, error: 'Link password is too long.' };
  }

  const linkOptions = normalizeLinkOptions(options.expires_at ?? '', options.max_hits ?? null);
  if (!linkOptions.success) {
    return { success: false, error: linkOptions.error };
  }

  if (await isDestinationDomainBlocked(db, normalizedUrlHost(url))) {
    return { success: false, error: 'This destination domain is blocked.' };
  }

  if (aliasInput !== '') {
    if (!ALIAS_PATTERN.test(aliasInput)) {
      return { success: false, error: 'Invalid custom alias.' };
    }
    if (isReservedAlias(aliasInput)) {
      return { success: false, error: 'Invalid custom alias.' };
    }
  }

  let alias = aliasInput;
  if (alias === '') {
    for (let attempt = 0; attempt < 20; attempt++) {
      const candidate = generateRandomAlias();
      const existing = await db.query<{ link: string }>(
        'SELECT link FROM links WHERE BINARY link = ? LIMIT 1',
        [candidate]
      );
      if (existing.length === 0) {
        alias = candidate;
        break;
      }
    }
    if (alias === '') {
      return { success: false, error: 'Unable to allocate a short alias.' };
    }
  } else {
    const existing = await db.query<{ link: string }>(
      'SELECT link FROM links WHERE BINARY link = ? LIMIT 1',
      [alias]
    );
    if (existing.length !== 0) {
      return { success: false, error: 'Custom alias already exists.' };
    }
  }

  const storedPassword = pass === '' ? '' : await hashPassword(pass);
  const isCustom = aliasInput === '' ? 0 : 1;
  const owner = Number(ownerUserId) > 0 ? Number(ownerUserId) : null;
  const expiresAt = linkOptions.expires_at && linkOptions.expires_at !== '' ? linkOptions.expires_at : null;
  const maxHits = linkOptions.max_hits ?? null;

  const inserted = await db.execute(
    `INSERT INTO links (URL, link, pass, custom, last_visit, owner_user_id, status, expires_at, max_hits)
     VALUES (?, ?, ?, ?, NOW(), ?, ?, ?, ?)`,
    [url, alias, storedPassword, isCustom, owner, STATUS_FOR_INSERT, expiresAt, maxHits]
  );
  if (!inserted.insertId) {
    return { success: false, error: 'Internal Server Error.' };
  }

  const linkId = Number(inserted.insertId);
  return {
    success: true,
    id: linkId,
    alias,
    longurl: url,
    shorturl: shortLinkUrl(req, alias),
    stats: publicUrl(req, `stats/${encodeURIComponent(alias)}`),
    expires_at: expiresAt ?? '',
    max_hits: maxHits,
  };
}
