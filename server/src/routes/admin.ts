import crypto from 'node:crypto';
import { Router } from 'express';
import type { Request, Response } from 'express';
import { platformEnv } from '../config.js';
import { getDb } from '../db.js';
import { requireCsrf } from '../middleware/csrf.js';
import { requireAdmin } from '../services/auth.js';
import { hashPassword } from '../services/password.js';
import { auditEvent } from '../services/platform.js';
import { formatDateValue, timeAgo } from '../services/time.js';
import { shortLinkUrl, statsUrl } from '../services/url.js';
import type {
  AdsRow,
  AuditLogRow,
  BlockedDomainRow,
  DbClient,
  LinkRow,
  SettingsRow,
  UserRow,
  UserStatus,
} from '../types.js';

type EffectiveStatus = 'active' | 'paused' | 'expired' | 'limit_reached';
type LinkSortField = 'id' | 'hits' | 'date' | 'last_visit';
type SortDir = 'asc' | 'desc';

const LINK_STATUS_FILTERS = ['all', 'active', 'paused', 'expired', 'limit_reached'] as const;
type LinkStatusFilter = (typeof LINK_STATUS_FILTERS)[number];

const USER_STATUS_FILTERS: UserStatus[] = ['pending', 'approved', 'suspended', 'rejected'];

const APPROVAL_ACTIONS: Record<string, UserStatus> = {
  approve: 'approved',
  suspend: 'suspended',
  reject: 'rejected',
};

const LINK_SORT_COLUMNS: Record<LinkSortField, string> = {
  id: 'id',
  hits: 'hits',
  date: 'date',
  last_visit: 'last_visit',
};

const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE_SIZE = 10;
const AUDIT_PAGE_SIZE = 50;
const MAX_NOTE_LENGTH = 255;

function adminUsername(req: Request): string {
  return String(req.session?.validUser || '').trim() || 'admin';
}

function toSafePositiveInt(value: unknown, fallback: number): number {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
}

function toNonNegativeInt(value: unknown, fallback: number): number {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return fallback;
  }
  return parsed;
}

function asString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return fallback;
}

function toBoolFlag(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  const normalized = asString(value).trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'on' || normalized === 'yes';
}

function toNumericFlag(value: unknown): number {
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number') return value !== 0 ? 1 : 0;
  const normalized = asString(value).trim().toLowerCase();
  if (normalized === '1' || normalized === 'true' || normalized === 'on' || normalized === 'yes') {
    return 1;
  }
  return 0;
}

function paginationMeta(total: number, page: number, pageSize: number) {
  const totalPages = total > 0 ? Math.ceil(total / pageSize) : 0;
  return { total, page, pageSize, totalPages };
}

function parsePagination(req: Request, defaultSize: number) {
  const page = toSafePositiveInt(req.query.page, 1);
  const rawSize = toSafePositiveInt(req.query.pageSize, defaultSize);
  const pageSize = Math.min(Math.max(rawSize, 1), MAX_PAGE_SIZE);
  const offset = (page - 1) * pageSize;
  return { page, pageSize, offset };
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function parseLinkId(req: Request): number {
  return toSafePositiveInt(req.params.id, 0);
}

function splitLogoUrls(logoUrl: string | null | undefined): { logoLight: string; logoDark: string } {
  const value = asString(logoUrl);
  if (value.includes(';')) {
    const parts = value.split(';');
    return { logoLight: parts[0] ?? '', logoDark: parts[1] ?? '' };
  }
  return { logoLight: value, logoDark: '' };
}

/** Mirrors the redirect gate order: expiry first, then pause, then hit limit. */
function effectiveLinkStatus(row: LinkRow, nowMs: number): EffectiveStatus {
  if (row.expires_at) {
    const expiresMs = Date.parse(String(row.expires_at).replace(' ', 'T'));
    if (Number.isFinite(expiresMs) && expiresMs <= nowMs) {
      return 'expired';
    }
  }
  if (row.status === 'paused') return 'paused';
  if (row.max_hits !== null && row.max_hits !== undefined) {
    const maxHits = Number(row.max_hits);
    if (Number.isFinite(maxHits) && Number(row.hits) >= maxHits) {
      return 'limit_reached';
    }
  }
  return 'active';
}

function serializeLink(req: Request, row: LinkRow, nowMs: number) {
  const alias = asString(row.link);
  const aliasShortUrl = shortLinkUrl(req, alias);
  const lastVisitRaw = formatDateValue(row.last_visit);
  return {
    id: Number(row.id),
    alias,
    url: asString(row.URL),
    shortUrl: aliasShortUrl,
    statsUrl: statsUrl(req, alias),
    hits: Number(row.hits ?? 0),
    status: row.status === 'paused' ? ('paused' as const) : ('active' as const),
    effectiveStatus: effectiveLinkStatus(row, nowMs),
    date: formatDateValue(row.date) ?? '',
    dateAgo: timeAgo(row.date, nowMs),
    lastVisit: lastVisitRaw ?? '',
    lastVisitAgo: timeAgo(row.last_visit, nowMs),
    expiresAt: formatDateValue(row.expires_at),
    maxHits: row.max_hits === null || row.max_hits === undefined ? null : Number(row.max_hits),
    hasPassword: asString(row.pass) !== '',
    ownerUserId: row.owner_user_id === null || row.owner_user_id === undefined ? null : Number(row.owner_user_id),
    ownerLabel: row.owner_user_id ? `用户 #${Number(row.owner_user_id)}` : '历史链接',
    custom: Number(row.custom ?? 0) === 1,
  };
}

function serializeUser(row: UserRow) {
  return {
    id: Number(row.id),
    provider: asString(row.provider),
    subject: asString(row.subject),
    email: asString(row.email),
    displayName: asString(row.display_name),
    status: row.status,
    createdAt: formatDateValue(row.created_at) ?? '',
    lastLoginAt: formatDateValue(row.last_login_at),
    approvedAt: formatDateValue(row.approved_at),
    approvedBy: asString(row.approved_by),
  };
}

function serializeBlockedDomain(row: BlockedDomainRow) {
  return {
    id: Number(row.id),
    hostname: asString(row.hostname),
    note: asString(row.note),
    enabled: Number(row.enabled) === 1,
    createdAt: formatDateValue(row.created_at) ?? '',
    createdBy: asString(row.created_by),
  };
}

function parseMetadataJson(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'string' || raw.length === 0) {
    return {};
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return { value: parsed };
  } catch {
    return { raw };
  }
}

function serializeAuditRow(row: AuditLogRow) {
  return {
    id: Number(row.id),
    actorType: asString(row.actor_type),
    actorUserId: row.actor_user_id === null || row.actor_user_id === undefined ? null : Number(row.actor_user_id),
    action: asString(row.action),
    targetType: asString(row.target_type),
    targetId: row.target_id === null || row.target_id === undefined ? null : Number(row.target_id),
    metadata: parseMetadataJson(row.metadata_json),
    createdAt: formatDateValue(row.created_at) ?? '',
  };
}

/**
 * Normalizes a user-supplied hostname: lowercases, strips `http(s)://` scheme,
 * path/query/fragment and trailing dots. Returns '' when invalid.
 */
export function normalizeBlockedHostname(input: unknown): string {
  let hostname = asString(input).trim().toLowerCase();
  if (!hostname) return '';
  hostname = hostname.replace(/^https?:\/\//i, '');
  hostname = hostname.split(/[/?#]/, 1)[0];
  hostname = hostname.replace(/^[a-z0-9+.-]+@/, '');
  hostname = hostname.replace(/:\d+$/, '');
  hostname = hostname.trim().replace(/\.+$/, '');
  if (hostname.length === 0 || hostname.length > 255) {
    return '';
  }
  const valid = /^(?=.{1,255}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/.test(
    hostname
  );
  return valid ? hostname : '';
}

async function loadSettingsRow(db: DbClient): Promise<SettingsRow | undefined> {
  const rows = await db.query<SettingsRow>('SELECT * FROM settings LIMIT 1');
  return rows[0];
}

async function loadAdsRow(db: DbClient): Promise<AdsRow | undefined> {
  const rows = await db.query<AdsRow>('SELECT * FROM ads LIMIT 1');
  return rows[0];
}

function adminAudit(
  db: DbClient,
  req: Request,
  action: string,
  targetType: string,
  targetId: number | null,
  metadata: Record<string, unknown> = {}
): Promise<void> {
  return auditEvent(db, req, 'admin', null, action, targetType, targetId, metadata);
}

/**
 * Admin API router mounted at /api/admin.
 * Every route requires an active admin session; every mutating route requires CSRF.
 */
export function createAdminRouter(getDbFn?: () => DbClient): Router {
  const resolveDb = (): DbClient => (getDbFn ?? getDb)();
  const router = Router();

  router.use(requireAdmin);

  // ---------------------------------------------------------------------------
  // Overview
  // ---------------------------------------------------------------------------
  router.get('/overview', async (req: Request, res: Response) => {
    try {
      const db = resolveDb();
      const today = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const todayStr = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;

      const [clickRows, totalLinkRows, todayLinkRows, pendingRows, latestRows] = await Promise.all([
        db.query<{ total: number | string | null }>('SELECT SUM(hits) AS total FROM links'),
        db.query<{ total: number | string }>('SELECT COUNT(*) AS total FROM links'),
        db.query<{ total: number | string }>('SELECT COUNT(*) AS total FROM links WHERE DATE(date) = ?', [
          todayStr,
        ]),
        db.query<{ total: number | string }>(
          "SELECT COUNT(*) AS total FROM shortny_users WHERE status = 'pending'"
        ),
        db.query<LinkRow>('SELECT * FROM links ORDER BY date DESC LIMIT 10'),
      ]);

      const nowMs = Date.now();
      const latestLinks = latestRows.map((row) => {
        const item = serializeLink(req, row, nowMs);
        return {
          id: item.id,
          alias: item.alias,
          url: item.url,
          shortUrl: item.shortUrl,
          hits: item.hits,
          status: item.status,
          effectiveStatus: item.effectiveStatus,
          date: item.date,
          dateAgo: item.dateAgo,
        };
      });

      res.json({
        success: true,
        adminUser: adminUsername(req),
        stats: {
          totalClicks: Number(clickRows[0]?.total ?? 0) || 0,
          totalLinks: Number(totalLinkRows[0]?.total ?? 0) || 0,
          todayLinks: Number(todayLinkRows[0]?.total ?? 0) || 0,
          pendingUsers: Number(pendingRows[0]?.total ?? 0) || 0,
        },
        latestLinks,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : '加载运营概览失败。',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Cleanup
  // ---------------------------------------------------------------------------
  router.post('/clean', requireCsrf, async (req: Request, res: Response) => {
    try {
      const db = resolveDb();
      const rawDays = (req.body as Record<string, unknown> | undefined)?.days;
      const days = Number.parseInt(String(rawDays ?? ''), 10);
      if (!Number.isFinite(days) || days < 0) {
        res.status(400).json({ success: false, error: '无效的清理天数。' });
        return;
      }

      const linkDelete = await db.execute(
        'DELETE FROM links WHERE last_visit < DATE_SUB(CURDATE(), INTERVAL ? DAY)',
        [days]
      );

      const retentionDays = toNonNegativeInt(platformEnv('SHORTNY_ANALYTICS_RETENTION_DAYS', '180'), 180);
      let deletedClicks = 0;
      if (retentionDays > 0) {
        const clickDelete = await db.execute(
          'DELETE FROM shortny_clicks WHERE clicked_at < DATE_SUB(NOW(), INTERVAL ? DAY)',
          [retentionDays]
        );
        deletedClicks = clickDelete.affectedRows;
      }

      // Never purge shortny_audit_logs here: audit history is retained indefinitely.
      const rateLimitDelete = await db.execute(
        'DELETE FROM shortny_rate_limits WHERE bucket_start < DATE_SUB(NOW(), INTERVAL 2 DAY)'
      );

      await adminAudit(db, req, 'links.cleaned', 'link', null, {
        days,
        analytics_retention_days: retentionDays,
      });

      res.json({
        success: true,
        days,
        retentionDays,
        deletedLinks: linkDelete.affectedRows,
        deletedClicks,
        deletedRateLimits: rateLimitDelete.affectedRows,
        message: `清理成功，已删除上次访问时间早于 ${days} 天的链接。`,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : '清理失败。',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Links
  // ---------------------------------------------------------------------------
  router.get('/links', async (req: Request, res: Response) => {
    try {
      const db = resolveDb();
      const { page, pageSize, offset } = parsePagination(req, DEFAULT_PAGE_SIZE);

      const q = asString(req.query.q).trim().slice(0, 200);
      const rawStatus = asString(req.query.status).trim().toLowerCase();
      const status: LinkStatusFilter = (LINK_STATUS_FILTERS as readonly string[]).includes(rawStatus)
        ? (rawStatus as LinkStatusFilter)
        : 'all';

      const rawSortBy = asString(req.query.sortBy).trim();
      const sortBy: LinkSortField = (Object.keys(LINK_SORT_COLUMNS) as LinkSortField[]).includes(
        rawSortBy as LinkSortField
      )
        ? (rawSortBy as LinkSortField)
        : 'date';
      const rawSortDir = asString(req.query.sortDir).trim().toLowerCase();
      const sortDir: SortDir = rawSortDir === 'asc' ? 'asc' : 'desc';

      const conditions: string[] = [];
      const params: unknown[] = [];

      if (q !== '') {
        const like = `%${escapeLikePattern(q)}%`;
        conditions.push('(link LIKE ? OR URL LIKE ?)');
        params.push(like, like);
      }

      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const nowSql = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(
        now.getHours()
      )}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

      switch (status) {
        case 'active':
          conditions.push(
            "(status = 'active' OR status IS NULL) AND (expires_at IS NULL OR expires_at > ?) AND (max_hits IS NULL OR hits < max_hits)"
          );
          params.push(nowSql);
          break;
        case 'paused':
          conditions.push("status = 'paused'");
          break;
        case 'expired':
          conditions.push('expires_at IS NOT NULL AND expires_at <= ?');
          params.push(nowSql);
          break;
        case 'limit_reached':
          conditions.push('max_hits IS NOT NULL AND hits >= max_hits');
          break;
        default:
          break;
      }

      const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const orderColumn = LINK_SORT_COLUMNS[sortBy];
      const orderSql = `ORDER BY ${orderColumn} ${sortDir === 'asc' ? 'ASC' : 'DESC'}, id DESC`;

      const countRows = await db.query<{ total: number | string }>(
        `SELECT COUNT(*) AS total FROM links ${whereSql}`,
        params
      );
      const total = Number(countRows[0]?.total ?? 0) || 0;

      const rows = await db.query<LinkRow>(
        `SELECT * FROM links ${whereSql} ${orderSql} LIMIT ? OFFSET ?`,
        [...params, pageSize, offset]
      );

      const nowMs = Date.now();
      res.json({
        success: true,
        items: rows.map((row) => serializeLink(req, row, nowMs)),
        ...paginationMeta(total, page, pageSize),
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : '加载链接列表失败。',
      });
    }
  });

  router.post('/links/:id/toggle', requireCsrf, async (req: Request, res: Response) => {
    try {
      const db = resolveDb();
      const id = parseLinkId(req);
      if (id < 1) {
        res.status(400).json({ success: false, error: '无效的链接 ID。' });
        return;
      }
      const rows = await db.query<LinkRow>('SELECT * FROM links WHERE id = ? LIMIT 1', [id]);
      const row = rows[0];
      if (!row) {
        res.status(404).json({ success: false, error: '短链不存在。' });
        return;
      }
      const nextStatus: 'active' | 'paused' = row.status === 'paused' ? 'active' : 'paused';
      await db.execute('UPDATE links SET status = ? WHERE id = ?', [nextStatus, id]);
      await adminAudit(db, req, nextStatus === 'paused' ? 'link.paused' : 'link.resumed', 'link', id, {
        alias: asString(row.link),
      });
      res.json({
        success: true,
        status: nextStatus,
        message: nextStatus === 'paused' ? '短链已暂停。' : '短链已恢复。',
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : '更新短链状态失败。',
      });
    }
  });

  router.delete('/links/:id', requireCsrf, async (req: Request, res: Response) => {
    try {
      const db = resolveDb();
      const id = parseLinkId(req);
      if (id < 1) {
        res.status(400).json({ success: false, error: '无效的链接 ID。' });
        return;
      }
      const rows = await db.query<LinkRow>('SELECT link FROM links WHERE id = ? LIMIT 1', [id]);
      const alias = asString(rows[0]?.link);
      await db.execute('DELETE FROM shortny_clicks WHERE link_id = ?', [id]);
      await db.execute('DELETE FROM links WHERE id = ?', [id]);
      await adminAudit(db, req, 'link.deleted', 'link', id, { alias });
      res.json({ success: true, message: '短链已删除。' });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : '删除短链失败。',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Users
  // ---------------------------------------------------------------------------
  router.get('/users', async (req: Request, res: Response) => {
    try {
      const db = resolveDb();
      const rawStatus = asString(req.query.status).trim().toLowerCase();
      const statusFilter = USER_STATUS_FILTERS.includes(rawStatus as UserStatus)
        ? (rawStatus as UserStatus)
        : '';
      const params: unknown[] = [];
      let whereSql = '';
      if (statusFilter) {
        whereSql = 'WHERE status = ?';
        params.push(statusFilter);
      }
      const rows = await db.query<UserRow>(
        `SELECT * FROM shortny_users ${whereSql} ORDER BY FIELD(status, 'pending', 'approved', 'suspended', 'rejected'), created_at DESC`,
        params
      );
      res.json({ success: true, items: rows.map(serializeUser) });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : '加载用户列表失败。',
      });
    }
  });

  router.post('/users/:id/status', requireCsrf, async (req: Request, res: Response) => {
    try {
      const db = resolveDb();
      const id = toSafePositiveInt(req.params.id, 0);
      const action = asString((req.body as Record<string, unknown> | undefined)?.action).trim();
      const nextStatus = APPROVAL_ACTIONS[action];
      if (id < 1 || !nextStatus) {
        res.status(400).json({ success: false, error: '无效的审核请求。' });
        return;
      }
      const adminName = adminUsername(req);
      const isApproved = nextStatus === 'approved';
      await db.execute(
        isApproved
          ? 'UPDATE shortny_users SET status = ?, approved_at = NOW(), approved_by = ? WHERE id = ?'
          : 'UPDATE shortny_users SET status = ?, approved_at = NULL, approved_by = ? WHERE id = ?',
        [nextStatus, adminName, id]
      );
      await adminAudit(db, req, `user.${action}`, 'user', id, { status: nextStatus });
      const message =
        nextStatus === 'approved' ? '用户已批准。' : nextStatus === 'suspended' ? '用户已暂停。' : '用户已拒绝。';
      res.json({ success: true, status: nextStatus, message });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : '更新用户状态失败。',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Blocked domains
  // ---------------------------------------------------------------------------
  router.get('/blocked-domains', async (_req: Request, res: Response) => {
    try {
      const db = resolveDb();
      const rows = await db.query<BlockedDomainRow>(
        'SELECT * FROM shortny_blocked_domains ORDER BY enabled DESC, created_at DESC'
      );
      res.json({ success: true, items: rows.map(serializeBlockedDomain) });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : '加载域名黑名单失败。',
      });
    }
  });

  router.post('/blocked-domains', requireCsrf, async (req: Request, res: Response) => {
    try {
      const db = resolveDb();
      const body = (req.body ?? {}) as Record<string, unknown>;
      const hostname = normalizeBlockedHostname(body.hostname);
      if (!hostname) {
        res.status(400).json({ success: false, error: '请输入有效的域名或主机名。' });
        return;
      }
      const note = asString(body.note).trim().slice(0, MAX_NOTE_LENGTH);
      const createdBy = adminUsername(req);
      await db.execute(
        `INSERT INTO shortny_blocked_domains (hostname, note, enabled, created_by)
         VALUES (?, ?, 1, ?)
         ON DUPLICATE KEY UPDATE note = ?, enabled = 1, created_by = ?`,
        [hostname, note, createdBy, note, createdBy]
      );
      await adminAudit(db, req, 'blocked_domain.created', 'blocked_domain', null, { hostname });
      res.json({ success: true, message: '域名已加入黑名单。' });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : '添加黑名单失败。',
      });
    }
  });

  router.patch('/blocked-domains/:id', requireCsrf, async (req: Request, res: Response) => {
    try {
      const db = resolveDb();
      const id = toSafePositiveInt(req.params.id, 0);
      if (id < 1) {
        res.status(400).json({ success: false, error: '无效的域名规则 ID。' });
        return;
      }
      const rows = await db.query<BlockedDomainRow>(
        'SELECT hostname FROM shortny_blocked_domains WHERE id = ? LIMIT 1',
        [id]
      );
      const hostname = asString(rows[0]?.hostname);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const enabled = body.enabled === undefined ? true : toBoolFlag(body.enabled);
      await db.execute('UPDATE shortny_blocked_domains SET enabled = ? WHERE id = ?', [enabled ? 1 : 0, id]);
      await adminAudit(
        db,
        req,
        enabled ? 'blocked_domain.enable' : 'blocked_domain.disable',
        'blocked_domain',
        id,
        { hostname }
      );
      res.json({
        success: true,
        message: enabled ? '域名规则已启用。' : '域名规则已停用。',
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : '更新黑名单规则失败。',
      });
    }
  });

  router.delete('/blocked-domains/:id', requireCsrf, async (req: Request, res: Response) => {
    try {
      const db = resolveDb();
      const id = toSafePositiveInt(req.params.id, 0);
      if (id < 1) {
        res.status(400).json({ success: false, error: '无效的域名规则 ID。' });
        return;
      }
      const rows = await db.query<BlockedDomainRow>(
        'SELECT hostname FROM shortny_blocked_domains WHERE id = ? LIMIT 1',
        [id]
      );
      const hostname = asString(rows[0]?.hostname);
      await db.execute('DELETE FROM shortny_blocked_domains WHERE id = ?', [id]);
      await adminAudit(db, req, 'blocked_domain.delete', 'blocked_domain', id, { hostname });
      res.json({ success: true, message: '域名规则已删除。' });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : '删除黑名单规则失败。',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Audit log
  // ---------------------------------------------------------------------------
  router.get('/audit', async (req: Request, res: Response) => {
    try {
      const db = resolveDb();
      const { page, pageSize, offset } = parsePagination(req, AUDIT_PAGE_SIZE);
      const action = asString(req.query.action).trim().slice(0, 64);
      const params: unknown[] = [];
      let whereSql = '';
      if (action !== '') {
        whereSql = 'WHERE action = ?';
        params.push(action);
      }
      const countRows = await db.query<{ total: number | string }>(
        `SELECT COUNT(*) AS total FROM shortny_audit_logs ${whereSql}`,
        params
      );
      const total = Number(countRows[0]?.total ?? 0) || 0;
      const rows = await db.query<AuditLogRow>(
        `SELECT * FROM shortny_audit_logs ${whereSql} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
        [...params, pageSize, offset]
      );
      res.json({
        success: true,
        items: rows.map(serializeAuditRow),
        ...paginationMeta(total, page, pageSize),
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : '加载审计日志失败。',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Settings
  // ---------------------------------------------------------------------------
  router.get('/settings', async (_req: Request, res: Response) => {
    try {
      const db = resolveDb();
      const [settings, ads] = await Promise.all([loadSettingsRow(db), loadAdsRow(db)]);
      const logo = splitLogoUrls(settings?.logo_url);
      res.json({
        success: true,
        general: {
          name: asString(settings?.name),
          url: asString(settings?.URL),
          logoLight: logo.logoLight,
          logoDark: logo.logoDark,
          logoType: Number(settings?.logo_type ?? 0) === 1,
          redirect: Number(settings?.redirect ?? 0) === 1,
          wait: Number(settings?.wait ?? 0) || 0,
          email: asString(settings?.email),
        },
        ads: {
          ad1: asString(ads?.ad1),
          ad2: asString(ads?.ad2),
          ad3: asString(ads?.ad3),
          ad4: asString(ads?.ad4),
        },
        css: asString(settings?.['cstm-style']),
        adminUser: asString(settings?.admin_user),
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : '加载设置失败。',
      });
    }
  });

  router.put('/settings/general', requireCsrf, async (req: Request, res: Response) => {
    try {
      const db = resolveDb();
      const body = (req.body ?? {}) as Record<string, unknown>;
      const logoLight = asString(body.logoLight ?? body.logo ?? body.logo_url);
      const logoDark = asString(body.logoDark ?? body['logo-dark'] ?? body.logoDarkUrl);
      const logoUrl = `${logoLight};${logoDark}`;
      const logoType = toNumericFlag(body.logoType ?? body.logo_type);
      const redirect = toNumericFlag(body.redirect);
      const wait = Math.max(0, toNonNegativeInt(body.wait, 0));
      await db.execute(
        'UPDATE settings SET name = ?, URL = ?, logo_url = ?, email = ?, redirect = ?, logo_type = ?, wait = ?',
        [
          asString(body.name ?? body.webname),
          asString(body.url),
          logoUrl,
          asString(body.email ?? body.webmail),
          redirect,
          logoType,
          wait,
        ]
      );
      await adminAudit(db, req, 'settings.updated', 'settings', null, { section: 'general' });
      res.json({ success: true, message: '设置已更新。' });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : '保存常规设置失败。',
      });
    }
  });

  router.put('/settings/ads', requireCsrf, async (req: Request, res: Response) => {
    try {
      const db = resolveDb();
      const body = (req.body ?? {}) as Record<string, unknown>;
      await db.execute('UPDATE ads SET ad1 = ?, ad2 = ?, ad3 = ?, ad4 = ?', [
        asString(body.ad1),
        asString(body.ad2),
        asString(body.ad3),
        asString(body.ad4),
      ]);
      await adminAudit(db, req, 'settings.updated', 'settings', null, { section: 'ads' });
      res.json({ success: true, message: '设置已更新。' });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : '保存广告设置失败。',
      });
    }
  });

  router.put('/settings/css', requireCsrf, async (req: Request, res: Response) => {
    try {
      const db = resolveDb();
      const body = (req.body ?? {}) as Record<string, unknown>;
      const css = asString(body.css);
      await db.execute('UPDATE settings SET `cstm-style` = ?', [css]);
      await adminAudit(db, req, 'settings.updated', 'settings', null, { section: 'css' });
      res.json({ success: true, message: '设置已更新。' });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : '保存自定义 CSS 失败。',
      });
    }
  });

  router.put('/settings/admin', requireCsrf, async (req: Request, res: Response) => {
    try {
      const db = resolveDb();
      const body = (req.body ?? {}) as Record<string, unknown>;
      const username = asString(body.username).trim();
      const password = asString(body.password ?? body.pass);
      const passwordConfirmation = asString(body.passwordConfirmation ?? body.pass_confirmation);

      if (!username) {
        res.status(400).json({ success: false, error: '管理员用户名不能为空。' });
        return;
      }
      if (!password) {
        res.status(400).json({ success: false, error: '管理员密码不能为空。' });
        return;
      }
      const passBuf = Buffer.from(password, 'utf8');
      const confirmBuf = Buffer.from(passwordConfirmation, 'utf8');
      if (passBuf.length !== confirmBuf.length || !crypto.timingSafeEqual(passBuf, confirmBuf)) {
        res.status(400).json({ success: false, error: '两次输入的密码不一致。' });
        return;
      }

      const passHash = await hashPassword(password);
      await db.execute('UPDATE settings SET admin_user = ?, admin_pass = ?', [username, passHash]);
      await adminAudit(db, req, 'settings.updated', 'settings', null, { section: 'admin' });
      res.json({ success: true, message: '设置已更新。' });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : '保存管理员账号失败。',
      });
    }
  });

  return router;
}
