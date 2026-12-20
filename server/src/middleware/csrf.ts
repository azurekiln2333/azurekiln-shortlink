import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

export function getCsrfToken(req: Request): string {
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  }
  return req.session.csrfToken;
}

export function isCsrfValid(req: Request, candidate?: unknown): boolean {
  const expected = req.session?.csrfToken;
  if (!expected || typeof expected !== 'string') {
    return false;
  }
  const provided =
    typeof candidate === 'string' && candidate.length > 0
      ? candidate
      : extractCsrfFromRequest(req);
  if (!provided || provided.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(provided, 'utf8'));
}

export function extractCsrfFromRequest(req: Request): string {
  const headerToken = req.get('x-csrf-token');
  if (headerToken && headerToken.trim().length > 0) {
    return headerToken.trim();
  }
  const body = req.body as Record<string, unknown> | undefined;
  if (body && typeof body.csrf_token === 'string' && body.csrf_token.trim().length > 0) {
    return body.csrf_token.trim();
  }
  return '';
}

export function requireCsrf(req: Request, res: Response, next: NextFunction): void {
  if (!isCsrfValid(req)) {
    res.status(419).json({
      success: false,
      error: '请求已过期，请刷新页面后重试。',
    });
    return;
  }
  next();
}
