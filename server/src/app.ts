import express from 'express';
import type { Express } from 'express';
import { getDb } from './db.js';
import { createAdminRouter } from './routes/admin.js';
import type { DbClient } from './types.js';

export function createApp(dbOverride?: DbClient): Express {
  const app = express();
  app.use(express.json());
  app.use('/api/admin', createAdminRouter(() => dbOverride ?? getDb()));
  app.get('/health', (_req, res) => {
    res.type('text/plain').send('ok');
  });
  return app;
}
