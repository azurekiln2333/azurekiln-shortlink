import { Router } from 'express';
import type { Response } from 'express';
import { generateQrPng, QR_USAGE_HTML } from '../services/qr.js';

export function createQrRouter(): Router {
  const router = Router();

  async function handleQr(text: unknown, size: unknown, res: Response): Promise<void> {
    const value = typeof text === 'string' ? text : '';
    if (value === '') {
      res.type('text/html; charset=utf-8').send(QR_USAGE_HTML);
      return;
    }
    const png = await generateQrPng(value, size);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(png);
  }

  router.get('/api/qr', async (req, res, next) => {
    try {
      await handleQr(req.query.text, req.query.size, res);
    } catch (err) {
      next(err);
    }
  });

  router.get('/qr/api.php', async (req, res, next) => {
    try {
      await handleQr(req.query.text, req.query.size, res);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
