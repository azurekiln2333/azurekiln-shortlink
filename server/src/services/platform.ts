import crypto from 'node:crypto';
import type { Request } from 'express';
import { platformEnv } from '../config.js';
import { ensurePlatformSchema } from '../schema.js';
import { formatMysqlDateTime } from './time.js';
import type { ApiKeyRow, DbClient, UserRow } from '../types.js';

export function requestIpAddress(req: Request): string {
  return (req.ip || req.socket?.remoteAddress || '').trim();
}

export function privacyHash(value: string): string {
  const salt = platformEnv('SHORTNY_ANALYTICS_SALT');
  if (!salt) {
    return '';
  }
  return crypto.createHash('sha256').update(`${salt}|${value}`).digest('hex');
}

export function rateLimitSubject(req: Request, suffix = ''): string {
  const userId = req.session?.userId;
  let identity = userId ? `user:${userId}` : `ip:${requestIpAddress(req)}`;
  if (suffix) {
    identity += `:${suffix}`;
  }
  const salt = platformEnv('SHORTNY_ANALYTICS_SALT') || 'shortny-rate-limit';
  return crypto.createHash('sha256').update(`${salt}|${identity}`).digest('hex');
}

export async function rateLimitAllow(
  db: DbClient,
  req: Request,
  action: string,
  limit: number,
  windowSeconds = 3600,
  suffix = ''
): Promise<boolean> {
  const nowSec = Math.floor(Date.now() / 1000);
  const bucketTs = Math.floor(nowSec / windowSeconds) * windowSeconds;
  const bucket = formatMysqlDateTime(new Date(bucketTs * 1000));
  const subject = rateLimitSubject(req, suffix);

  await db.execute(
    `INSERT INTO shortny_rate_limits (subject_hash, action, bucket_start, hits)
     VALUES (?, ?, ?, 1)
     ON DUPLICATE KEY UPDATE hits = hits + 1`,
    [subject, action, bucket]
  );

  const rows = await db.query<{ hits: number }>(
    `SELECT hits FROM shortny_rate_limits
     WHERE subject_hash = ? AND action = ? AND bucket_start = ?
     LIMIT 1`,
    [subject, action, bucket]
  );

  return rows.length > 0 && Number(rows[0].hits) <= limit;
}

export function normalizedUrlHost(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname.toLowerCase().replace(/\.+$/, '');
  } catch {
    return '';
  }
}

export async function isDestinationDomainBlocked(db: DbClient, hostname: string): Promise<boolean> {
  const normalized = hostname.trim().toLowerCase().replace(/\.+$/, '');
  if (!normalized) {
    return false;
  }
  const rows = await db.query<{ hostname: string }>(
    'SELECT hostname FROM shortny_blocked_domains WHERE enabled = 1'
  );
  for (const row of rows) {
    const blocked = String(row.hostname || '').trim().toLowerCase().replace(/\.+$/, '');
    if (!blocked) continue;
    if (normalized === blocked || normalized.endsWith(`.${blocked}`)) {
      return true;
    }
  }
  return false;
}

export function parseUserAgent(userAgent: string): {
  device: string;
  browser: string;
  os: string;
} {
  const ua = (userAgent || '').toLowerCase();
  const device = /mobile|iphone|android(?!.*tablet)/.test(ua)
    ? 'mobile'
    : /tablet|ipad/.test(ua)
      ? 'tablet'
      : 'desktop';

  let browser = 'Other';
  if (ua.includes('edg/')) browser = 'Edge';
  else if (ua.includes('opr/') || ua.includes('opera')) browser = 'Opera';
  else if (ua.includes('chrome/') || ua.includes('crios/')) browser = 'Chrome';
  else if (ua.includes('firefox/')) browser = 'Firefox';
  else if (ua.includes('safari/')) browser = 'Safari';

  let os = 'Other';
  if (ua.includes('windows')) os = 'Windows';
  else if (ua.includes('android')) os = 'Android';
  else if (ua.includes('iphone') || ua.includes('ipad')) os = 'iOS';
  else if (ua.includes('mac os')) os = 'macOS';
  else if (ua.includes('linux')) os = 'Linux';

  return { device, browser, os };
}

export async function recordClickEvent(db: DbClient, req: Request, linkId: number): Promise<void> {
  if (platformEnv('SHORTNY_ANALYTICS_ENABLED', '1') === '0') {
    return;
  }
  const facts = parseUserAgent(req.get('user-agent') || '');
  let referrer = '';
  const rawRef = req.get('referer') || '';
  if (rawRef) {
    try {
      const refUrl = new URL(rawRef);
      if (refUrl.host) {
        referrer = `${refUrl.protocol}//${refUrl.host}`.toLowerCase();
      }
    } catch {
      referrer = '';
    }
  }

  const ipHash = privacyHash(requestIpAddress(req));
  await db.execute(
    `INSERT INTO shortny_clicks (link_id, referrer, device_type, browser, operating_system, ip_hash)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [linkId, referrer.slice(0, 512), facts.device, facts.browser, facts.os, ipHash]
  );
}

export async function auditEvent(
  db: DbClient,
  req: Request,
  actorType: string,
  actorUserId: number | null,
  action: string,
  targetType = '',
  targetId: number | null = null,
  metadata: Record<string, unknown> = {}
): Promise<void> {
  const ipHash = privacyHash(requestIpAddress(req));
  await db.execute(
    `INSERT INTO shortny_audit_logs (actor_type, actor_user_id, action, target_type, target_id, metadata_json, ip_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      actorType,
      actorUserId,
      action,
      targetType,
      targetId,
      JSON.stringify(metadata),
      ipHash,
    ]
  );
}

export function extractBearerToken(req: Request): string {
  const header = req.get('authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : '';
}

export async function authenticateApiKey(
  db: DbClient,
  token: string
): Promise<{ user: UserRow; key: ApiKeyRow } | null> {
  await ensurePlatformSchema(db);
  if (!token || token.length > 200) {
    return null;
  }
  const keyHash = crypto.createHash('sha256').update(token).digest('hex');
  const keys = await db.query<ApiKeyRow>(
    'SELECT * FROM shortny_api_keys WHERE key_hash = ? AND revoked_at IS NULL LIMIT 1',
    [keyHash]
  );
  const key = keys[0];
  if (!key) {
    return null;
  }
  await db.execute('UPDATE shortny_api_keys SET last_used_at = NOW() WHERE id = ?', [key.id]);
  const users = await db.query<UserRow>('SELECT * FROM shortny_users WHERE id = ? LIMIT 1', [
    key.user_id,
  ]);
  const user = users[0];
  if (!user || user.status !== 'approved') {
    return null;
  }
  return { user, key };
}

export async function createUserApiKey(
  db: DbClient,
  userId: number,
  label: string
): Promise<{ id: number; token: string; keyPrefix: string; label: string }> {
  const cleanLabel = label.trim().slice(0, 100);
  const token = `ak_${crypto.randomBytes(24).toString('hex')}`;
  const keyPrefix = token.slice(0, 12);
  const keyHash = crypto.createHash('sha256').update(token).digest('hex');
  const result = await db.execute(
    'INSERT INTO shortny_api_keys (user_id, label, key_prefix, key_hash) VALUES (?, ?, ?, ?)',
    [userId, cleanLabel, keyPrefix, keyHash]
  );
  return {
    id: result.insertId,
    token,
    keyPrefix,
    label: cleanLabel,
  };
}
