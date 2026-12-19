import mysql from 'mysql2/promise';
import type { Pool, ResultSetHeader } from 'mysql2/promise';
import { appConfig, parseDbHostAndPort } from './config.js';
import type { DbClient, DbQueryResult } from './types.js';

let activeDb: DbClient | null = null;

export function createMysqlDbClient(overrides?: {
  host?: string;
  port?: number;
  user?: string;
  password?: string;
  database?: string;
}): DbClient {
  const { host, port } = parseDbHostAndPort();
  const pool: Pool = mysql.createPool({
    host: overrides?.host ?? host,
    port: overrides?.port ?? port,
    user: overrides?.user ?? appConfig('SHORTNY_DB_USER'),
    password: overrides?.password ?? appConfig('SHORTNY_DB_PASS'),
    database: overrides?.database ?? appConfig('SHORTNY_DB_NAME'),
    charset: 'utf8mb4',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    dateStrings: true,
  });

  return {
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      const [rows] = await pool.query(sql, params);
      return rows as T[];
    },
    async execute(sql: string, params: unknown[] = []): Promise<DbQueryResult> {
      const [result] = await pool.query<ResultSetHeader>(sql, params);
      return {
        affectedRows: result.affectedRows ?? 0,
        insertId: result.insertId ?? 0,
      };
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}

export function getDb(): DbClient {
  if (!activeDb) {
    activeDb = createMysqlDbClient();
  }
  return activeDb;
}

export function setDbForTesting(db: DbClient | null): void {
  activeDb = db;
}

export async function closeDb(): Promise<void> {
  if (activeDb) {
    await activeDb.close();
    activeDb = null;
  }
}
