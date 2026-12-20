import { Router } from 'express';
import type { Request, Response } from 'express';
import { parseCommaList, platformEnv } from '../config.js';
import { ensurePlatformSchema } from '../schema.js';
import { extractCsrfFromRequest, isCsrfValid } from '../middleware/csrf.js';
import {
  auditEvent,
  authenticateApiKey,
  extractBearerToken,
  rateLimitAllow,
} from '../services/platform.js';
import { getApprovedUserOrAdmin } from '../services/auth.js';
import { createShortLinkRecord } from '../services/shortlink.js';
import { requestHost, requestScheme } from '../services/url.js';
import type { DbClient, UserRow } from '../types.js';

interface CreatorContext {
  id: number;
  user: UserRow | null;
  isAdmin: boolean;
  actorType: 'api_key' | 'user' | 'admin';
}

function sameOrigin(req: Request): string {
  return `${requestScheme(req)}://${requestHost(req)}`;
}

function applyCors(req: Request, res: Response): boolean {
  const origin = (req.get('origin') || '').trim();
  if (origin === '') {
    return true;
  }
  const allowed = parseCommaList(platformEnv('SHORTNY_API_ORIGINS'));
  if (origin === sameOrigin(req) || allowed.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token, Authorization');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
    return true;
  }
  res.status(403).json({ success: false, error: 'This API origin is not allowed.' });
  return false;
}

function normalizeResult(result: Record<string, unknown>): Record<string, unknown> {
  return {
    ...result,
    expires_at: result.expires_at ? result.expires_at : null,
    max_hits: result.max_hits ?? null,
  };
}

export function createExternalApiRouter(getDb: () => DbClient): Router {
  const router = Router();

  async function handleOptions(req: Request, res: Response): Promise<void> {
    applyCors(req, res);
    res.status(204).end();
  }

  async function handleCreate(req: Request, res: Response): Promise<void> {
    if (!applyCors(req, res)) {
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const bearerToken = extractBearerToken(req);
    if (bearerToken === '' && !req.session?.userId && !req.session?.adminUser) {
      res.status(401).json({ success: false, error: 'An approved OAuth2 account is required.' });
      return;
    }

    const db = getDb();
    await ensurePlatformSchema(db);

    let creator: CreatorContext | null = null;
    if (bearerToken !== '') {
      const context = await authenticateApiKey(db, bearerToken);
      if (!context) {
        res.status(401).json({ success: false, error: 'Invalid or revoked API key.' });
        return;
      }
      creator = {
        id: Number(context.user.id),
        user: context.user,
        isAdmin: false,
        actorType: 'api_key',
      };
    } else {
      const approved = await getApprovedUserOrAdmin(db, req);
      if (!approved) {
        res
          .status(req.session?.userId ? 403 : 401)
          .json({ success: false, error: 'An approved OAuth2 account is required.' });
        return;
      }
      creator = {
        id: approved.isAdmin ? 0 : approved.id,
        user: null,
        isAdmin: approved.isAdmin,
        actorType: approved.isAdmin ? 'admin' : 'user',
      };
    }

    if (creator.actorType !== 'api_key') {
      const csrfValue = extractCsrfFromRequest(req);
      if (!isCsrfValid(req, csrfValue)) {
        res.status(419).json({ success: false, error: 'A valid CSRF token is required.' });
        return;
      }
    }

    const rateSuffix = creator.actorType === 'api_key' ? `key-${creator.id}` : '';
    if (!(await rateLimitAllow(db, req, 'api-create', 60, 3600, rateSuffix))) {
      res.status(429).json({ success: false, error: 'Too many API requests. Try again later.' });
      return;
    }

    const batchItems = Array.isArray(body.urls) ? body.urls : [];
    if (batchItems.length > 0) {
      if (batchItems.length > 50) {
        res.status(413).json({ success: false, error: 'A batch may contain at most 50 URLs.' });
        return;
      }

      const results: Array<Record<string, unknown>> = [];
      let allOk = true;
      for (const rawItem of batchItems) {
        const item: Record<string, unknown> =
          typeof rawItem === 'string'
            ? { url: rawItem }
            : rawItem && typeof rawItem === 'object' && !Array.isArray(rawItem)
              ? (rawItem as Record<string, unknown>)
              : {};
        const result = await createShortLinkRecord(
          db,
          req,
          typeof item.url === 'string' ? item.url : '',
          typeof item.cust === 'string' ? item.cust : '',
          typeof item.pass === 'string' ? item.pass : '',
          creator.id,
          {
            expires_at: item.expires_at ?? '',
            max_hits: item.max_hits ?? null,
          }
        );
        const normalized = normalizeResult(result as unknown as Record<string, unknown>);
        results.push(normalized);
        if (!result.success) {
          allOk = false;
        } else {
          await auditEvent(
            db,
            req,
            creator.actorType,
            creator.id > 0 ? creator.id : null,
            'link.created',
            'link',
            result.id ?? null,
            { alias: result.alias }
          );
        }
      }

      res.status(allOk ? 200 : 422).json({ success: allOk, results });
      return;
    }

    const result = await createShortLinkRecord(
      db,
      req,
      typeof body.url === 'string' ? body.url : typeof body.longurl === 'string' ? body.longurl : '',
      typeof body.cust === 'string' ? body.cust : '',
      typeof body.pass === 'string' ? body.pass : '',
      creator.id,
      {
        expires_at: body.expires_at ?? '',
        max_hits: body.max_hits ?? null,
      }
    );

    if (result.success) {
      await auditEvent(
        db,
        req,
        creator.actorType,
        creator.id > 0 ? creator.id : null,
        'link.created',
        'link',
        result.id ?? null,
        { alias: result.alias }
      );
      const payload = normalizeResult(result as unknown as Record<string, unknown>);
      delete payload.success;
      delete payload.alias;
      res.status(200).json(payload);
      return;
    }

    res.status(422).json({ success: false, error: result.error });
  }

  router.options('/api.php', handleOptions);
  router.options('/api/v1/links', handleOptions);

  router.post('/api.php', async (req, res, next) => {
    try {
      await handleCreate(req, res);
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/v1/links', async (req, res, next) => {
    try {
      await handleCreate(req, res);
    } catch (err) {
      next(err);
    }
  });

  // Non-POST methods for the legacy PHP endpoints mirror the original JSON contract.
  router.all('/api.php', (req, res) => {
    if (req.method === 'POST' || req.method === 'OPTIONS') return;
    if (!applyCors(req, res)) return;
    res.setHeader('Allow', 'POST, OPTIONS');
    res.status(405).json({ success: false, error: 'POST is required.' });
  });

  router.all('/api/v1/links', (req, res) => {
    if (req.method === 'POST' || req.method === 'OPTIONS') return;
    if (!applyCors(req, res)) return;
    res.setHeader('Allow', 'POST, OPTIONS');
    res.status(405).json({ success: false, error: 'POST is required.' });
  });

  return router;
}
