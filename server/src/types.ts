import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';

export interface DbQueryResult {
  affectedRows: number;
  insertId: number;
}

export interface DbClient {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  execute(sql: string, params?: unknown[]): Promise<DbQueryResult>;
  close(): Promise<void>;
}

export interface SettingsRow extends RowDataPacket {
  name: string;
  URL: string;
  redirect: number;
  admin_user: string;
  admin_pass: string;
  logo_url: string;
  logo_type: number;
  email: string;
  'cstm-style': string;
  wait: number;
}

export interface AdsRow extends RowDataPacket {
  ad1: string;
  ad2: string;
  ad3: string;
  ad4: string;
}

export type LinkStatus = 'active' | 'paused';

export interface LinkRow extends RowDataPacket {
  id: number;
  URL: string;
  link: string;
  date: Date | string;
  hits: number;
  pass: string;
  custom: number;
  last_visit: Date | string;
  owner_user_id: number | null;
  status: LinkStatus;
  expires_at: Date | string | null;
  max_hits: number | null;
}

export type UserStatus = 'pending' | 'approved' | 'suspended' | 'rejected';

export interface UserRow extends RowDataPacket {
  id: number;
  provider: string;
  subject: string;
  email: string;
  display_name: string;
  status: UserStatus;
  created_at: Date | string;
  last_login_at: Date | string | null;
  approved_at: Date | string | null;
  approved_by: string;
}

export interface ClickRow extends RowDataPacket {
  id: number;
  link_id: number;
  clicked_at: Date | string;
  referrer: string;
  device_type: string;
  browser: string;
  operating_system: string;
  ip_hash: string;
}

export interface ApiKeyRow extends RowDataPacket {
  id: number;
  user_id: number;
  label: string;
  key_prefix: string;
  key_hash: string;
  created_at: Date | string;
  last_used_at: Date | string | null;
  revoked_at: Date | string | null;
}

export interface BlockedDomainRow extends RowDataPacket {
  id: number;
  hostname: string;
  note: string;
  enabled: number;
  created_at: Date | string;
  created_by: string;
}

export interface AuditLogRow extends RowDataPacket {
  id: number;
  actor_type: string;
  actor_user_id: number | null;
  action: string;
  target_type: string;
  target_id: number | null;
  metadata_json: string;
  ip_hash: string;
  created_at: Date | string;
}

export interface OAuth2PendingState {
  state: string;
  verifier: string;
  createdAt: number;
  redirectUri: string;
  purpose: 'admin' | 'user';
}

export interface OAuth2Identity {
  sub?: string;
  email?: string;
  name?: string;
  preferred_username?: string;
  [key: string]: unknown;
}

declare module 'express-session' {
  interface SessionData {
    csrfToken?: string;
    userId?: number;
    userSubject?: string;
    userName?: string;
    adminUser?: boolean;
    validId?: string | null;
    validUser?: string;
    validTime?: number;
    oauth2Identity?: {
      sub: string;
      email: string;
    };
    oauth2State?: OAuth2PendingState;
    oauth2UserState?: OAuth2PendingState;
  }
}

export type MysqlResultHeader = ResultSetHeader;
