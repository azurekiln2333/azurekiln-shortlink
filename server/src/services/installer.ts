import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { REPO_ROOT, platformEnv } from '../config.js';

export const INSTALL_SQL_NEW = 'install/shortny.sql';
export const INSTALL_SQL_UPGRADE = 'install/shortny-upgrade.sql';

export const INSTALL_CODE_OK = 0;
export const INSTALL_CODE_BAD_REQUEST = 400;
export const INSTALL_CODE_LOCKED = 403;
export const INSTALL_CODE_METHOD = 405;
export const INSTALL_CODE_ACCESS_DENIED = 1045;
export const INSTALL_CODE_UNKNOWN_DATABASE = 1049;
export const INSTALL_CODE_CANNOT_CONNECT = 2002;
export const INSTALL_CODE_SQL_FAILED = 5000;

export interface InstallRequest {
  req?: unknown;
  dbhost?: unknown;
  dbuser?: unknown;
  dbpass?: unknown;
  dbname?: unknown;
  option?: unknown;
}

export interface InstallResult {
  success: boolean;
  code: number;
  message: string;
}

export function installLocked(): boolean {
  return platformEnv('APP_INSTALL_LOCK') === '1';
}

function parseHost(dbhost: string): { host: string; port: number } {
  const raw = dbhost.trim();
  if (raw.startsWith('[')) {
    return { host: raw, port: 3306 };
  }
  const parts = raw.split(':');
  if (parts.length === 2) {
    const port = Number.parseInt(parts[1], 10);
    if (Number.isFinite(port) && port > 0) {
      return { host: parts[0], port };
    }
  }
  return { host: raw, port: 3306 };
}

function mapMysqlError(error: unknown): number {
  const err = error as { errno?: number; code?: string; message?: string } | undefined;
  const errno = Number(err?.errno ?? 0);
  if (errno === 1045) return INSTALL_CODE_ACCESS_DENIED;
  if (errno === 1049) return INSTALL_CODE_UNKNOWN_DATABASE;
  if (errno === 2002 || errno === 2003 || errno === 2005 || errno === 2006) {
    return INSTALL_CODE_CANNOT_CONNECT;
  }
  if (errno > 0) return INSTALL_CODE_SQL_FAILED;

  const code = String(err?.code ?? '').toUpperCase();
  if (code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'EHOSTUNREACH' || code === 'ETIMEDOUT') {
    return INSTALL_CODE_CANNOT_CONNECT;
  }
  if (code === 'ER_ACCESS_DENIED_ERROR') return INSTALL_CODE_ACCESS_DENIED;
  if (code === 'ER_BAD_DB_ERROR') return INSTALL_CODE_UNKNOWN_DATABASE;
  return INSTALL_CODE_SQL_FAILED;
}

/**
 * Splits a phpMyAdmin dump into statements, skipping `--` comments and blank lines
 * exactly like install/i.php does.
 */
export function splitSqlStatements(content: string): string[] {
  const statements: string[] = [];
  let buffer = '';
  for (const line of content.split(/\r?\n/)) {
    if (line.trimStart().startsWith('--') || line.trim() === '') {
      continue;
    }
    buffer += `${line}\n`;
    if (line.trimEnd().endsWith(';')) {
      const statement = buffer.trim();
      if (statement !== '') statements.push(statement);
      buffer = '';
    }
  }
  const tail = buffer.trim();
  if (tail !== '') statements.push(tail);
  return statements;
}

export async function runInstaller(request: InstallRequest): Promise<InstallResult> {
  if (installLocked()) {
    return { success: false, code: INSTALL_CODE_LOCKED, message: 'Installer is locked.' };
  }

  const dbhost = typeof request.dbhost === 'string' ? request.dbhost.trim() : '';
  const dbuser = typeof request.dbuser === 'string' ? request.dbuser : '';
  const dbpass = typeof request.dbpass === 'string' ? request.dbpass : '';
  const dbname = typeof request.dbname === 'string' ? request.dbname.trim() : '';

  if (
    request.req !== 'poop' ||
    dbhost === '' ||
    dbuser.trim() === '' ||
    dbname === ''
  ) {
    return { success: false, code: INSTALL_CODE_BAD_REQUEST, message: 'Missing or invalid parameters.' };
  }

  const upgrade = Boolean(request.option);
  const fileName = upgrade ? INSTALL_SQL_UPGRADE : INSTALL_SQL_NEW;
  const filePath = path.join(REPO_ROOT, fileName);

  let sqlFile: string;
  try {
    sqlFile = fs.readFileSync(filePath, 'utf8');
  } catch {
    console.error(`[install] SQL file is missing: ${fileName}`);
    return { success: false, code: INSTALL_CODE_SQL_FAILED, message: `Missing SQL file: ${fileName}` };
  }

  const { host, port } = parseHost(dbhost);
  let connection: mysql.Connection;
  try {
    connection = await mysql.createConnection({
      host,
      port,
      user: dbuser,
      password: dbpass,
      database: dbname,
      charset: 'utf8mb4',
      multipleStatements: false,
      connectTimeout: 10_000,
    });
  } catch (error) {
    const code = mapMysqlError(error);
    console.error('[install] Connection failed:', (error as Error)?.message);
    return { success: false, code, message: 'Database connection failed.' };
  }

  try {
    for (const statement of splitSqlStatements(sqlFile)) {
      try {
        await connection.query(statement);
      } catch (error) {
        console.error('[install] SQL statement failed:', (error as Error)?.message);
        return { success: false, code: INSTALL_CODE_SQL_FAILED, message: 'Installer SQL statement failed.' };
      }
    }
  } finally {
    await connection.end().catch(() => undefined);
  }

  return {
    success: true,
    code: INSTALL_CODE_OK,
    message: 'Installation completed. Configure database credentials in the environment.',
  };
}
