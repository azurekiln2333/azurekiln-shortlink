import type { DbClient } from './types.js';

let userSchemaReady = false;
let platformSchemaReady = false;

export function resetSchemaReadyForTesting(): void {
  userSchemaReady = false;
  platformSchemaReady = false;
}

export async function ensureUserSchema(db: DbClient): Promise<void> {
  if (userSchemaReady) return;
  await db.execute(
    `CREATE TABLE IF NOT EXISTS shortny_users (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      provider VARCHAR(32) NOT NULL DEFAULT 'oauth2',
      subject VARCHAR(128) NOT NULL,
      email VARCHAR(255) NOT NULL DEFAULT '',
      display_name VARCHAR(255) NOT NULL DEFAULT '',
      status ENUM('pending','approved','suspended','rejected') NOT NULL DEFAULT 'pending',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      last_login_at DATETIME NULL,
      approved_at DATETIME NULL,
      approved_by VARCHAR(255) NOT NULL DEFAULT '',
      PRIMARY KEY (id),
      UNIQUE KEY provider_subject (provider, subject),
      KEY status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );
  userSchemaReady = true;
}

export async function ensurePlatformSchema(db: DbClient): Promise<void> {
  await ensureUserSchema(db);
  if (platformSchemaReady) return;

  const columns: Array<[string, string]> = [
    ['owner_user_id', 'BIGINT UNSIGNED NULL'],
    ['status', "ENUM('active','paused') NOT NULL DEFAULT 'active'"],
    ['expires_at', 'DATETIME NULL'],
    ['max_hits', 'INT UNSIGNED NULL'],
  ];

  for (const [column, definition] of columns) {
    const rows = await db.query<{ total: number }>(
      `SELECT COUNT(*) AS total FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'links' AND COLUMN_NAME = ?`,
      [column]
    );
    if (Number(rows[0]?.total ?? 0) === 0) {
      await db.execute(`ALTER TABLE links ADD COLUMN \`${column}\` ${definition}`);
    }
  }

  const indexes: Array<[string, string]> = [
    ['links_owner_user_id', 'CREATE INDEX links_owner_user_id ON links (owner_user_id)'],
    ['links_status_expires', 'CREATE INDEX links_status_expires ON links (status, expires_at)'],
  ];

  for (const [indexName, statement] of indexes) {
    const rows = await db.query<{ total: number }>(
      `SELECT COUNT(*) AS total FROM information_schema.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'links' AND INDEX_NAME = ?`,
      [indexName]
    );
    if (Number(rows[0]?.total ?? 0) === 0) {
      await db.execute(statement);
    }
  }

  await db.execute(
    `CREATE TABLE IF NOT EXISTS shortny_clicks (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      link_id INT NOT NULL,
      clicked_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      referrer VARCHAR(512) NOT NULL DEFAULT '',
      device_type VARCHAR(32) NOT NULL DEFAULT 'unknown',
      browser VARCHAR(64) NOT NULL DEFAULT 'unknown',
      operating_system VARCHAR(64) NOT NULL DEFAULT 'unknown',
      ip_hash CHAR(64) NOT NULL DEFAULT '',
      PRIMARY KEY (id),
      KEY link_clicked (link_id, clicked_at),
      KEY clicked_at (clicked_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );

  await db.execute(
    `CREATE TABLE IF NOT EXISTS shortny_api_keys (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      user_id BIGINT UNSIGNED NOT NULL,
      label VARCHAR(100) NOT NULL DEFAULT '',
      key_prefix VARCHAR(16) NOT NULL,
      key_hash CHAR(64) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      last_used_at DATETIME NULL,
      revoked_at DATETIME NULL,
      PRIMARY KEY (id),
      UNIQUE KEY key_hash (key_hash),
      KEY user_status (user_id, revoked_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );

  await db.execute(
    `CREATE TABLE IF NOT EXISTS shortny_rate_limits (
      subject_hash CHAR(64) NOT NULL,
      action VARCHAR(64) NOT NULL,
      bucket_start DATETIME NOT NULL,
      hits INT UNSIGNED NOT NULL DEFAULT 0,
      PRIMARY KEY (subject_hash, action, bucket_start),
      KEY bucket_start (bucket_start)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );

  await db.execute(
    `CREATE TABLE IF NOT EXISTS shortny_blocked_domains (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      hostname VARCHAR(255) NOT NULL,
      note VARCHAR(255) NOT NULL DEFAULT '',
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      created_by VARCHAR(255) NOT NULL DEFAULT '',
      PRIMARY KEY (id),
      UNIQUE KEY hostname (hostname)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );

  await db.execute(
    `CREATE TABLE IF NOT EXISTS shortny_audit_logs (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      actor_type VARCHAR(32) NOT NULL,
      actor_user_id BIGINT UNSIGNED NULL,
      action VARCHAR(64) NOT NULL,
      target_type VARCHAR(32) NOT NULL DEFAULT '',
      target_id BIGINT UNSIGNED NULL,
      metadata_json TEXT NOT NULL,
      ip_hash CHAR(64) NOT NULL DEFAULT '',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY audit_created (created_at),
      KEY audit_target (target_type, target_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );

  platformSchemaReady = true;
}
