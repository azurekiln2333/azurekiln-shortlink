import { Router } from 'express';
import type { Request, Response } from 'express';
import {
  INSTALL_CODE_BAD_REQUEST,
  INSTALL_CODE_LOCKED,
  INSTALL_CODE_METHOD,
  installLocked,
  runInstaller,
} from '../services/installer.js';

function mergedBody(req: Request): Record<string, unknown> {
  const body = req.body;
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    return body as Record<string, unknown>;
  }
  return {};
}

export function createInstallRouter(): Router {
  const router = Router();

  router.get('/api/install/status', (_req, res) => {
    res.json({ locked: installLocked() });
  });

  router.post('/api/install', async (req, res, next) => {
    try {
      if (!installLocked()) {
        const result = await runInstaller(mergedBody(req));
        res.status(result.success ? 200 : 400).json(result);
        return;
      }
      res.status(403).json({
        success: false,
        code: INSTALL_CODE_LOCKED,
        message: 'Installer is locked.',
      });
    } catch (err) {
      next(err);
    }
  });

  // Legacy installer endpoint: always responds with a bare numeric JSON code.
  router.all('/install/i.php', async (req: Request, res: Response, next) => {
    try {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      if (installLocked()) {
        res.json(INSTALL_CODE_LOCKED);
        return;
      }
      if (req.method !== 'POST') {
        res.json(INSTALL_CODE_METHOD);
        return;
      }
      const body = mergedBody(req);
      if (
        typeof body.dbhost !== 'string' ||
        typeof body.dbuser !== 'string' ||
        typeof body.dbname !== 'string' ||
        body.req !== 'poop'
      ) {
        res.json(INSTALL_CODE_BAD_REQUEST);
        return;
      }
      const result = await runInstaller(body);
      res.json(result.code);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
