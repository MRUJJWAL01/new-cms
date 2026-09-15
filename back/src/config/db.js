import pg from 'pg';
import Decimal from 'decimal.js';
import env from './env.js';
import logs from './logger.js';
import { createRepository } from '../db/repository.js';

pg.types.setTypeParser(1700, value => new Decimal(value));
export const pool = new pg.Pool({ connectionString: env.databaseUrl, max: 10, connectionTimeoutMillis: 15000, idleTimeoutMillis: 30000, enableChannelBinding: true });
pool.on('error', error => logs.error({ code: error.code }, 'Idle database connection failed'));
export const db = createRepository(pool);
export async function connectDB() {
  try { await pool.query('SELECT 1'); logs.info('Neon PostgreSQL connected'); }
  catch (error) { logs.error({ code: error.code }, 'Database connection failed'); throw error; }
}
export async function disconnectDB() {
  try { await pool.end(); logs.info('Database pool closed'); }
  catch (error) { logs.error({ code: error.code }, 'Database disconnect failed'); throw error; }
}
