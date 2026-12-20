import { Router } from 'express';
import type { Request, Response } from 'express';
import { ensurePlatformSchema } from '../schema.js';
import { isCsrfValid } from '../middleware/csrf.js';
import {
  auditEvent,
  createUserApiKey,
  isDestinationDomainBlocked,
  normalizedUrlHost,
  rateLimitAllow,
} from '../services/platform.js';
import { getCurrentUserRecord } from '../services/auth.js';
import {
  computeEffectiveStatus,
  normalizeLinkOptions,
  validateDestinationUrl,
} from '../services/shortlink.js';
import { shortLinkUrl, statsUrl } from '../services/url.js';
import { formatDateValue, timeAgo } from '../services/time.js';
import type { ApiKeyRow, DbClient, LinkRow, UserRow } from '../types.js';

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

function serializeUserLink(req: Request, row: LinkRow) {
  const dateValue = formatDateValue(row.date) ?? '';
  const lastVisit = formatDateValue(row.last_visit) ?? '';
  return {
    id: Number(row.id),
    alias: row.link,
    url: row.URL,
    shortUrl: shortLinkUrl(req, row.link),
    statsUrl: statsUrl(req, row.link),
    hits: Number(row.hits ?? 0),
    status: row.status === 'paused' ? 'paused' : ('active' as const),
    effectiveStatus: computeEffectiveStatus(row),
    date: dateValue,
    lastVisit,
    lastVisitAgo: timeAgo(lastVisit),
    expiresAt: formatDateValue(row.expires_at),
    maxHits: row.max_hits === null || row.max_hits === undefined ? null : Number(row.max_hits),
    hasPassword: String(row.pass ?? '') !== '',
  };
}

function serializeApiKey(key: ApiKeyRow) {
  return {
    id: Number(key.id),
    label: key.label,
    keyPrefix: key.key_prefix,
    createdAt: formatDateValue(key.created_at) ?? '',
    lastUsedAt: formatDateValue(key.last_used_at),
    revokedAt: formatDateValue(key.revoked_at),
  };
}

export function createUserRouter(getDb: () => DbClient): Router {
  const router = Router();

  async function requireApprovedUser(
    req: Request,
    res: Response
  ): Promise<UserRow | null> {
    const db = getDb();
    await ensurePlatformSchema(db);
    const user = await getCurrentUserRecord(db, req);
    if (!user) {
      res.status(401).json({ success: false, error: '请先使用 OAuth2 登录。' });
      return null;
    }
    if (user.status !== 'approved') {
      res.status(403).json({ success: false, error: '账号通过审核后才能管理短链。' });
      return null;
    }
    return user;
  }

  router.get('/links', async (req, res, next) => {
    try {
      const user = await requireApprovedUser(req, res);
      if (!user) return;
      const db = getDb();

      const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const page = Math.max(0, Number.parseInt(String(req.query.page ?? '0'), 10) || 0);
      const requestedSize = Number.parseInt(String(req.query.pageSize ?? DEFAULT_PAGE_SIZE), 10);
      const pageSize = Math.min(
        MAX_PAGE_SIZE,
        Math.max(1, Number.isFinite(requestedSize) ? requestedSize : DEFAULT_PAGE_SIZE)
      );

      let where = 'owner_user_id = ?';
      const params: unknown[] = [Number(user.id)];
      if (search !== '') {
        where += ' AND (link LIKE ? OR URL LIKE ?)';
        params.push(`%${search}%`, `%${search}%`);
      }

      const countRows = await db.query<{ total: number }>(
        `SELECT COUNT(*) AS total FROM links WHERE ${where}`,
        params
      );
      const total = Number(countRows[0]?.total ?? 0);
      const offset = page * pageSize;
      const rows = await db.query<LinkRow>(
        `SELECT * FROM links WHERE ${where} ORDER BY date DESC LIMIT ? OFFSET ?`,
        [...params, pageSize, offset]
      );

      res.json({
        items: rows.map((row) => serializeUserLink(req, row)),
        total,
        page: page + 1,
        pageSize,
        totalPages: Math.ceil(total / pageSize),
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/links/:id', async (req, res, next) => {
    try {
      const user = await requireApprovedUser(req, res);
      if (!user) return;
      if (!isCsrfValid(req)) {
        res.status(419).json({ success: false, error: '请求已过期，请刷新页面后重试。' });
        return;
      }
      const db = getDb();
      const linkId = Number.parseInt(String(req.params.id ?? ''), 10);
      if (!Number.isFinite(linkId) || linkId < 1) {
        res.status(400).json({ success: false, error: '无效的短链。' });
        return;
      }

      const owned = await db.query<LinkRow>(
        'SELECT * FROM links WHERE id = ? AND owner_user_id = ? LIMIT 1',
        [linkId, Number(user.id)]
      );
      const link = owned[0];
      if (!link) {
        res.status(404).json({ success: false, error: '找不到这条短链，或你没有修改权限。' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const url = typeof body.longurl === 'string' ? body.longurl.trim() : '';
      const urlError = validateDestinationUrl(url);
      if (urlError !== '') {
        res.status(422).json({ success: false, error: urlError });
        return;
      }

      const options = normalizeLinkOptions(body.expires_at ?? '', body.max_hits ?? null);
      if (!options.success) {
        res.status(422).json({ success: false, error: options.error });
        return;
      }
      if (await isDestinationDomainBlocked(db, normalizedUrlHost(url))) {
        res.status(422).json({ success: false, error: '这个目标域名已被管理员禁止。' });
        return;
      }
      const normalizedHits = options.max_hits ?? null;
      if (normalizedHits !== null && normalizedHits < Number(link.hits ?? 0)) {
        res.status(422).json({
          success: false,
          error: '最大点击数不能小于已经产生的点击数。',
        });
        return;
      }

      const expiresAt =
        options.expires_at && options.expires_at !== '' ? options.expires_at : null;

      await db.execute(
        'UPDATE links SET URL = ?, expires_at = ?, max_hits = ? WHERE id = ? AND owner_user_id = ?',
        [url, expiresAt, normalizedHits, linkId, Number(user.id)]
      );

      await auditEvent(db, req, 'user', Number(user.id), 'link.updated', 'link', linkId, {
        alias: link.link,
      });

      res.json({ success: true, message: '短链设置已更新。' });
    } catch (err) {
      next(err);
    }
  });

  router.post('/links/:id/toggle', async (req, res, next) => {
    try {
      const user = await requireApprovedUser(req, res);
      if (!user) return;
      if (!isCsrfValid(req)) {
        res.status(419).json({ success: false, error: '请求已过期，请刷新页面后重试。' });
        return;
      }
      const db = getDb();
      const linkId = Number.parseInt(String(req.params.id ?? ''), 10);
      if (!Number.isFinite(linkId) || linkId < 1) {
        res.status(400).json({ success: false, error: '无效的短链。' });
        return;
      }
      const owned = await db.query<LinkRow>(
        'SELECT * FROM links WHERE id = ? AND owner_user_id = ? LIMIT 1',
        [linkId, Number(user.id)]
      );
      const link = owned[0];
      if (!link) {
        res.status(404).json({ success: false, error: '找不到这条短链，或你没有修改权限。' });
        return;
      }

      const nextStatus = link.status === 'paused' ? 'active' : 'paused';
      await db.execute('UPDATE links SET status = ? WHERE id = ? AND owner_user_id = ?', [
        nextStatus,
        linkId,
        Number(user.id),
      ]);
      await auditEvent(
        db,
        req,
        'user',
        Number(user.id),
        nextStatus === 'active' ? 'link.resumed' : 'link.paused',
        'link',
        linkId
      );

      res.json({
        success: true,
        status: nextStatus,
        message: nextStatus === 'active' ? '短链已恢复。' : '短链已暂停。',
      });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/links/:id', async (req, res, next) => {
    try {
      const user = await requireApprovedUser(req, res);
      if (!user) return;
      if (!isCsrfValid(req)) {
        res.status(419).json({ success: false, error: '请求已过期，请刷新页面后重试。' });
        return;
      }
      const db = getDb();
      const linkId = Number.parseInt(String(req.params.id ?? ''), 10);
      if (!Number.isFinite(linkId) || linkId < 1) {
        res.status(400).json({ success: false, error: '无效的短链。' });
        return;
      }
      const owned = await db.query<LinkRow>(
        'SELECT * FROM links WHERE id = ? AND owner_user_id = ? LIMIT 1',
        [linkId, Number(user.id)]
      );
      const link = owned[0];
      if (!link) {
        res.status(404).json({ success: false, error: '找不到这条短链，或你没有修改权限。' });
        return;
      }

      await db.execute('DELETE FROM shortny_clicks WHERE link_id = ?', [linkId]);
      await db.execute('DELETE FROM links WHERE id = ? AND owner_user_id = ?', [
        linkId,
        Number(user.id),
      ]);
      await auditEvent(db, req, 'user', Number(user.id), 'link.deleted', 'link', linkId, {
        alias: link.link,
      });

      res.json({ success: true, message: '短链已删除。' });
    } catch (err) {
      next(err);
    }
  });

  router.get('/api-keys', async (req, res, next) => {
    try {
      const user = await requireApprovedUser(req, res);
      if (!user) return;
      const db = getDb();
      const rows = await db.query<ApiKeyRow>(
        `SELECT id, label, key_prefix, created_at, last_used_at, revoked_at
         FROM shortny_api_keys WHERE user_id = ? ORDER BY created_at DESC`,
        [Number(user.id)]
      );
      res.json({ items: rows.map(serializeApiKey) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api-keys', async (req, res, next) => {
    try {
      const user = await requireApprovedUser(req, res);
      if (!user) return;
      if (!isCsrfValid(req)) {
        res.status(419).json({ success: false, error: '请求已过期，请刷新页面后重试。' });
        return;
      }
      const db = getDb();
      if (!(await rateLimitAllow(db, req, 'api-key-create', 5, 3600))) {
        res.status(429).json({ success: false, error: 'API Key 创建过于频繁，请稍后再试。' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const label = typeof body.label === 'string' ? body.label : '';
      const created = await createUserApiKey(db, Number(user.id), label);
      await auditEvent(db, req, 'user', Number(user.id), 'api_key.created', 'api_key', created.id, {
        label: created.label,
      });

      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/api-keys/:id', async (req, res, next) => {
    try {
      const user = await requireApprovedUser(req, res);
      if (!user) return;
      if (!isCsrfValid(req)) {
        res.status(419).json({ success: false, error: '请求已过期，请刷新页面后重试。' });
        return;
      }
      const db = getDb();
      const keyId = Number.parseInt(String(req.params.id ?? ''), 10);
      if (!Number.isFinite(keyId) || keyId < 1) {
        res.status(400).json({ success: false, error: '无效的 API Key。' });
        return;
      }

      const result = await db.execute(
        'UPDATE shortny_api_keys SET revoked_at = NOW() WHERE id = ? AND user_id = ? AND revoked_at IS NULL',
        [keyId, Number(user.id)]
      );
      if (result.affectedRows === 0) {
        res.status(404).json({ success: false, error: '找不到这个 API Key。' });
        return;
      }
      await auditEvent(db, req, 'user', Number(user.id), 'api_key.revoked', 'api_key', keyId);
      res.json({ success: true, message: 'API Key 已撤销。' });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
