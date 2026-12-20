import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { platformEnv } from '../config.js';
import { ensurePlatformSchema } from '../schema.js';
import { isCsrfValid } from '../middleware/csrf.js';
import { auditEvent, rateLimitAllow } from '../services/platform.js';
import { syncOAuth2UserIdentity } from '../services/auth.js';
import {
  oauth2Enabled,
  oauth2IdentityName,
  oauth2IsAdmin,
  oauth2Login,
  oauth2Start,
} from '../services/oauth2.js';
import { verifyPassword } from '../services/password.js';
import type { DbClient, SettingsRow } from '../types.js';

function regenerateSession(req: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => (err ? reject(err) : resolve()));
  });
}

function saveSession(req: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    req.session.save((err) => (err ? reject(err) : resolve()));
  });
}

function queryString(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return undefined;
}

export interface AuthHandlers {
  userStart: (req: Request, res: Response) => Promise<void>;
  userCallback: (req: Request, res: Response) => Promise<void>;
  adminStart: (req: Request, res: Response) => Promise<void>;
  adminCallback: (req: Request, res: Response) => Promise<void>;
  adminPasswordLogin: (req: Request, res: Response, next: NextFunction) => Promise<void>;
  userLogout: (req: Request, res: Response, next: NextFunction) => Promise<void>;
  adminLogout: (req: Request, res: Response, next: NextFunction) => Promise<void>;
}

export function createAuthHandlers(getDb: () => DbClient): AuthHandlers {
  const userStart = async (req: Request, res: Response): Promise<void> => {
    try {
      const db = getDb();
      if (!oauth2Enabled(false)) {
        throw new Error('OAuth2 is not configured.');
      }
      await ensurePlatformSchema(db);
      if (!(await rateLimitAllow(db, req, 'oauth2-user-start', 10, 600))) {
        throw new Error('OAuth2 login rate limit exceeded.');
      }
      const { pending, authorizationUrl } = await oauth2Start('user');
      req.session.oauth2UserState = pending;
      await saveSession(req);
      res.redirect(302, authorizationUrl);
    } catch {
      res.redirect(302, '/account?error=oauth2_unavailable');
    }
  };

  const userCallback = async (req: Request, res: Response): Promise<void> => {
    const saved = req.session.oauth2UserState ?? null;
    delete req.session.oauth2UserState;
    try {
      const db = getDb();
      const identity = await oauth2Login({
        saved,
        query: {
          error: queryString(req.query.error),
          code: queryString(req.query.code),
          state: queryString(req.query.state),
        },
        purpose: 'user',
      });
      const user = await syncOAuth2UserIdentity(db, identity, oauth2IsAdmin(identity));
      await regenerateSession(req);
      req.session.userId = Number(user.id);
      req.session.userSubject = user.subject;
      req.session.userName = user.display_name;
      await saveSession(req);
      res.redirect(302, '/account');
    } catch {
      res.redirect(302, '/account?error=oauth2_failed');
    }
  };

  const adminStart = async (req: Request, res: Response): Promise<void> => {
    try {
      const db = getDb();
      if (!oauth2Enabled(true)) {
        throw new Error('OAuth2 is not configured for administrators.');
      }
      await ensurePlatformSchema(db);
      if (!(await rateLimitAllow(db, req, 'oauth2-admin-start', 10, 600))) {
        throw new Error('OAuth2 login rate limit exceeded.');
      }
      const { pending, authorizationUrl } = await oauth2Start('admin');
      req.session.oauth2State = pending;
      await saveSession(req);
      res.redirect(302, authorizationUrl);
    } catch {
      res.redirect(302, '/admin/login?error=oauth2_unavailable');
    }
  };

  const adminCallback = async (req: Request, res: Response): Promise<void> => {
    const saved = req.session.oauth2State ?? null;
    delete req.session.oauth2State;
    try {
      const db = getDb();
      const identity = await oauth2Login({
        saved,
        query: {
          error: queryString(req.query.error),
          code: queryString(req.query.code),
          state: queryString(req.query.state),
        },
        purpose: 'admin',
      });
      if (!oauth2IsAdmin(identity)) {
        throw new Error('This OAuth2 account is not an administrator.');
      }
      await syncOAuth2UserIdentity(db, identity, true);
      await regenerateSession(req);
      req.session.adminUser = true;
      req.session.validId = typeof identity.sub === 'string' ? identity.sub : null;
      req.session.validUser = oauth2IdentityName(identity);
      req.session.validTime = Math.floor(Date.now() / 1000);
      req.session.oauth2Identity = {
        sub: typeof identity.sub === 'string' ? identity.sub : '',
        email: typeof identity.email === 'string' ? identity.email : '',
      };
      await saveSession(req);
      res.redirect(302, '/admin');
    } catch {
      res.redirect(302, '/admin/login?error=oauth2_failed');
    }
  };

  const adminPasswordLogin = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (platformEnv('ALLOW_LEGACY_ADMIN_LOGIN', '0') !== '1') {
        res.status(403).json({ success: false, error: '密码登录已禁用，请使用 OAuth2 登录。' });
        return;
      }
      if (!isCsrfValid(req)) {
        res.status(419).json({ success: false, error: '登录请求已过期，请刷新页面后重试。' });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const username = typeof body.username === 'string' ? body.username.trim() : '';
      const password = typeof body.password === 'string' ? body.password : '';
      if (username === '' || password === '') {
        res.status(400).json({ success: false, error: '请输入用户名和密码。' });
        return;
      }

      const db = getDb();
      const rows = await db.query<SettingsRow>('SELECT * FROM settings LIMIT 1');
      const settings = rows[0];
      const passwordOk =
        settings && settings.admin_user === username
          ? await verifyPassword(password, settings.admin_pass, false)
          : false;
      if (!settings || settings.admin_user !== username || !passwordOk) {
        res.status(401).json({ success: false, error: '用户名或密码错误。' });
        return;
      }

      await regenerateSession(req);
      req.session.adminUser = true;
      req.session.validId = settings.admin_user;
      req.session.validUser = settings.admin_user;
      req.session.validTime = Math.floor(Date.now() / 1000);
      await saveSession(req);

      await auditEvent(db, req, 'admin', null, 'admin.login', 'admin', null, {
        username: settings.admin_user,
        method: 'legacy',
      });

      res.json({ success: true, username: settings.admin_user });
    } catch (err) {
      next(err);
    }
  };

  const userLogout = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!isCsrfValid(req)) {
        res.status(419).json({ success: false, error: '请求已过期，请刷新页面后重试。' });
        return;
      }
      delete req.session.userId;
      delete req.session.userSubject;
      delete req.session.userName;
      await saveSession(req);
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  };

  const adminLogout = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!isCsrfValid(req)) {
        res.status(419).json({ success: false, error: '请求已过期，请刷新页面后重试。' });
        return;
      }
      await new Promise<void>((resolve) => {
        req.session.destroy(() => resolve());
      });
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  };

  return {
    userStart,
    userCallback,
    adminStart,
    adminCallback,
    adminPasswordLogin,
    userLogout,
    adminLogout,
  };
}

export function createAuthRouter(getDb: () => DbClient): Router {
  const router = Router();
  const handlers = createAuthHandlers(getDb);

  router.get('/user/oauth2', handlers.userStart);
  router.get('/user/oauth2/callback', handlers.userCallback);
  router.post('/user/logout', handlers.userLogout);

  router.get('/admin/oauth2', handlers.adminStart);
  router.get('/admin/oauth2/callback', handlers.adminCallback);
  router.post('/admin/login', handlers.adminPasswordLogin);
  router.post('/admin/logout', handlers.adminLogout);

  return router;
}

/**
 * Legacy PHP entry points kept URL-compatible:
 *   /account.php?op=oauth2, /account.php?op=oauth2_callback, /account.php?op=logout
 *   /admin/login.php?op=oauth2, /admin/login.php?op=oauth2_callback, /admin/login.php?op=login
 *   /admin/logout.php (POST)
 */
export function createLegacyAuthRouter(getDb: () => DbClient): Router {
  const router = Router();
  const handlers = createAuthHandlers(getDb);

  router.get('/account.php', async (req, res) => {
    const op = queryString(req.query.op);
    if (op === 'oauth2') {
      await handlers.userStart(req, res);
      return;
    }
    if (op === 'oauth2_callback') {
      await handlers.userCallback(req, res);
      return;
    }
    res.redirect(302, '/account');
  });

  router.post('/account.php', async (req, res, next) => {
    const op = queryString(req.query.op);
    if (op === 'logout') {
      try {
        if (isCsrfValid(req)) {
          delete req.session.userId;
          delete req.session.userSubject;
          delete req.session.userName;
          await saveSession(req);
        }
      } catch {
        // Legacy logout always redirects.
      }
      res.redirect(302, '/account');
      return;
    }
    await handlers.userLogout(req, res, next);
  });

  router.get('/admin/login.php', async (req, res) => {
    const op = queryString(req.query.op);
    if (op === 'oauth2') {
      await handlers.adminStart(req, res);
      return;
    }
    if (op === 'oauth2_callback') {
      await handlers.adminCallback(req, res);
      return;
    }
    res.redirect(302, '/admin/login');
  });

  router.post('/admin/login.php', async (req, res, next) => {
    const op = queryString(req.query.op);
    if (op === 'login') {
      await handlers.adminPasswordLogin(req, res, next);
      return;
    }
    res.redirect(302, '/admin/login');
  });

  router.post('/admin/logout.php', async (req, res) => {
    try {
      if (isCsrfValid(req)) {
        await new Promise<void>((resolve) => {
          req.session.destroy(() => resolve());
        });
      }
    } catch {
      // Legacy logout always redirects.
    }
    res.redirect(302, '/');
  });

  router.get('/admin/logout.php', (_req, res) => {
    res.redirect(302, '/');
  });

  return router;
}
