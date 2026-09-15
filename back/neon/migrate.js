import { readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { pool } from '../src/config/db.js';
import logs from '../src/config/logger.js';

const statusOnly = process.argv.includes('--status');
let client;
try {
  client = await pool.connect();
  await client.query('BEGIN');
  // Transaction lock works with Neon's transaction-mode pooler.
  await client.query("SELECT pg_advisory_xact_lock(hashtext('canteen-schema-migrations'))");
  const historyExists = (await client.query("SELECT to_regclass('public.neon_migrations') AS name")).rows[0].name;
  if (!historyExists && !statusOnly) await client.query('CREATE TABLE neon_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
  const applied = new Map(historyExists ? (await client.query('SELECT name, checksum FROM neon_migrations')).rows.map(x=>[x.name,x.checksum]) : []);
  // Adopt completed historical migrations when upgrading an existing database.
  const legacyExists = (await client.query("SELECT to_regclass('public._prisma_migrations') AS name")).rows[0].name;
  const legacy = new Map(legacyExists ? (await client.query('SELECT migration_name, checksum FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL')).rows.map(x=>[x.migration_name,x.checksum]) : []);
  const directory = new URL('./migrations/', import.meta.url);
  const entries = (await readdir(directory, { withFileTypes: true })).filter(x=>x.isDirectory()).sort((a,b)=>a.name.localeCompare(b.name));
  for (const entry of entries) {
    const sql = await readFile(new URL(entry.name + '/migration.sql', directory), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    const existing = applied.get(entry.name) || legacy.get(entry.name);
    if (existing && existing !== checksum) throw new Error('Migration checksum mismatch: ' + entry.name);
    logs.info({ migration: entry.name, status: existing ? 'applied' : 'pending' }, 'Neon migration status');
    if (statusOnly || applied.has(entry.name)) continue;
    if (!existing) await client.query(sql);
    await client.query('INSERT INTO neon_migrations(name, checksum) VALUES ($1, $2)', [entry.name, checksum]);
  }
  await client.query(statusOnly ? 'ROLLBACK' : 'COMMIT');
  logs.info(statusOnly ? 'Migration status checked' : 'Neon migrations completed');
} catch (error) {
  if (client) await client.query('ROLLBACK').catch(()=>logs.error('Migration rollback failed'));
  logs.error({ code: error.code }, 'Neon migration command failed');
  process.exitCode = 1;
} finally {
  client?.release();
  await pool.end();
}
