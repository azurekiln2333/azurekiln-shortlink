import type { Request, Response, NextFunction } from 'express';
import { ensureUserSchema } from '../schema.js';
import type { DbClient, OAuth2Identity, UserRow } from '../types.js';

export function isAdminSessionActive(req: Request): boolean {
  return Boolean(req.session?.adminUser && req.session?.validUser);
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!isAdminSessionActive(req)) {
    res.status(401).json({
      success: false,
      error: '请先使用管理员账号登录。',
    });
    return;
  }
  next();
}

export async function getCurrentUserRecord(db: DbClient, req: Request): Promise<UserRow | null> {
  const userId = req.session?.userId;
  if (!userId) {
    return null;
  }
  await ensureUserSchema(db);
  const rows = await db.query<UserRow>('SELECT * FROM shortny_users WHERE id = ? LIMIT 1', [
    userId,
  ]);
  return rows[0] ?? null;
}

export interface CreatorContext {
  id: number;
  status: 'approved';
  displayName: string;
  isAdmin: boolean;
}

export async function getApprovedUserOrAdmin(
  db: DbClient,
  req: Request
): Promise<CreatorContext | null> {
  if (isAdminSessionActive(req)) {
    return {
      id: 0,
      status: 'approved',
      displayName: String(req.session.validUser || 'admin'),
      isAdmin: true,
    };
  }
  const user = await getCurrentUserRecord(db, req);
  if (user && user.status === 'approved') {
    return {
      id: Number(user.id),
      status: 'approved',
      displayName: user.display_name,
      isAdmin: false,
    };
  }
  return null;
}

export function oauth2IdentitySubject(identity: OAuth2Identity): string {
  const subject = typeof identity.sub === 'string' ? identity.sub.trim() : '';
  if (!subject || subject.length > 128) {
    throw new Error('OAuth2 identity has no valid subject.');
  }
  return subject;
}

export function oauth2IdentityEmail(identity: OAuth2Identity): string {
  return typeof identity.email === 'string' ? identity.email.trim() : '';
}

export function oauth2IdentityDisplayName(identity: OAuth2Identity): string {
  for (const field of ['name', 'preferred_username', 'email', 'sub'] as const) {
    const val = identity[field];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return 'OAuth2 user';
}

export async function syncOAuth2UserIdentity(
  db: DbClient,
  identity: OAuth2Identity,
  autoApprove = false
): Promise<UserRow> {
  await ensureUserSchema(db);
  const subject = oauth2IdentitySubject(identity);
  const provider = 'oauth2';
  const email = oauth2IdentityEmail(identity).slice(0, 255);
  const displayName = oauth2IdentityDisplayName(identity).slice(0, 255);

  const existing = await db.query<UserRow>(
    'SELECT * FROM shortny_users WHERE provider = ? AND subject = ? LIMIT 1',
    [provider, subject]
  );
  const current = existing[0];

  let userId: number;
  if (!current) {
    const status = autoApprove ? 'approved' : 'pending';
    const approvedBy = autoApprove ? 'oauth2-admin' : '';
    const insertSql = autoApprove
      ? `INSERT INTO shortny_users (provider, subject, email, display_name, status, last_login_at, approved_at, approved_by)
         VALUES (?, ?, ?, ?, ?, NOW(), NOW(), ?)`
      : `INSERT INTO shortny_users (provider, subject, email, display_name, status, last_login_at, approved_at, approved_by)
         VALUES (?, ?, ?, ?, ?, NOW(), NULL, ?)`;
    const res = await db.execute(insertSql, [
      provider,
      subject,
      email,
      displayName,
      status,
      approvedBy,
    ]);
    userId = res.insertId;
  } else {
    userId = Number(current.id);
    if (autoApprove && current.status !== 'approved') {
      await db.execute(
        `UPDATE shortny_users
         SET email = ?, display_name = ?, last_login_at = NOW(), status = 'approved', approved_at = NOW(), approved_by = 'oauth2-admin'
         WHERE id = ?`,
        [email, displayName, userId]
      );
    } else {
      await db.execute(
        'UPDATE shortny_users SET email = ?, display_name = ?, last_login_at = NOW() WHERE id = ?',
        [email, displayName, userId]
      );
    }
  }

  const refreshed = await db.query<UserRow>('SELECT * FROM shortny_users WHERE id = ? LIMIT 1', [
    userId,
  ]);
  return refreshed[0];
}
