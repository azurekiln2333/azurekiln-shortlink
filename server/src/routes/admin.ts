import { Router } from 'express';
import type { DbClient } from '../types.js';

/**
 * Admin API router mounted at /api/admin.
 * Implemented by Pi 2 (admin overview, clean, links, users, blocked-domains, audit, settings).
 */
export function createAdminRouter(_getDb?: () => DbClient): Router {
  const router = Router();
  return router;
}
