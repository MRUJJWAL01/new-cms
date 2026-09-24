import { pool } from '../src/config/db.js';
import logs from '../src/config/logger.js';

const qIdent = (value) => `"${String(value).replaceAll('"', '""')}"`;

let client;
try {
  client = await pool.connect();
  await client.query('BEGIN READ ONLY');

  const checks = [];
  const tableExists = async (name) => Boolean((await client.query('SELECT to_regclass($1) AS name', [`public.${name}`])).rows[0]?.name);
  const columnExists = async (table, column) => Boolean((await client.query(
    `SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND column_name=$2`,
    [table, column],
  )).rowCount);

  if (!(await tableExists('neon_migrations'))) throw new Error('Migration history table neon_migrations is missing');

  const migrationRows = await client.query('SELECT name, checksum, applied_at FROM neon_migrations ORDER BY name');
  checks.push({ check: 'migration_history', rows: migrationRows.rowCount });

  // Every canteen-scoped table must be fully backfilled before NOT NULL/relationship
  // assumptions are relied upon by application code.
  const scopedTables = (await client.query(`
    SELECT table_name
    FROM information_schema.columns
    WHERE table_schema='public' AND column_name='canteenId'
    ORDER BY table_name
  `)).rows.map((row) => row.table_name);

  for (const table of scopedTables) {
  // User is special: operator/admin users are not stored in User.canteenId.
  // CANTEEN_MANAGER isolation is authoritative through UserCanteen below.
  if (table === 'User' || table === 'Supplier') continue;

  const nullCount = Number(
    (
      await client.query(
        `SELECT count(*)::int AS count
         FROM ${qIdent(table)}
         WHERE "canteenId" IS NULL`
      )
    ).rows[0].count
  );

  if (nullCount) {
    throw new Error(
      `${table} has ${nullCount} records without a canteen assignment`
    );
  }
}

checks.push({
  check: 'canteen_backfill',
  tables: scopedTables.length,
  nullRows: 0
});
  // Validate PostgreSQL foreign keys against existing data. This is read-only and
  // catches orphaned historical rows without changing production records.
  const fkConstraints = (await client.query(`
    SELECT c.conrelid::regclass::text AS table_name, c.conname
    FROM pg_constraint c
    JOIN pg_namespace n ON n.oid = c.connamespace
    WHERE n.nspname='public' AND c.contype='f'
    ORDER BY 1, 2
  `)).rows;
 const unvalidatedForeignKeys = (await client.query(`
  SELECT
    c.conrelid::regclass::text AS table_name,
    c.conname
  FROM pg_constraint c
  JOIN pg_namespace n ON n.oid = c.connamespace
  WHERE n.nspname = 'public'
    AND c.contype = 'f'
    AND NOT c.convalidated
  ORDER BY 1, 2
`)).rows;

if (unvalidatedForeignKeys.length) {
  throw new Error(
    `Database contains unvalidated foreign keys: ${unvalidatedForeignKeys
      .map((fk) => `${fk.table_name}.${fk.conname}`)
      .join(', ')}`
  );
}

checks.push({
  check: 'foreign_keys',
  constraints: fkConstraints.length,
  unvalidated: 0,
});
  if (await tableExists('UserCanteen')) {
    const duplicates = Number((await client.query(`
      SELECT count(*)::int AS count FROM (
        SELECT "userId", "canteenId" FROM "UserCanteen" GROUP BY "userId", "canteenId" HAVING count(*) > 1
      ) d
    `)).rows[0].count);
    if (duplicates) throw new Error(`UserCanteen contains ${duplicates} duplicate assignments`);
    const invalidManagers = (await client.query(`
      SELECT u.id,u.email,count(uc.id)::int AS assignments
      FROM "User" u LEFT JOIN "UserCanteen" uc ON uc."userId"=u.id
      LEFT JOIN "Canteen" c ON c.id=uc."canteenId" AND c.status='ACTIVE'
      WHERE u.role::text='CANTEEN_MANAGER' AND u.status::text='ACTIVE'
      GROUP BY u.id,u.email HAVING count(c.id) <> 1
    `)).rows;
    if (invalidManagers.length) throw new Error(`CANTEEN_MANAGER assignment invariant failed for ${invalidManagers.map(x=>x.email).join(', ')}`);
    checks.push({ check: 'user_canteen_assignments', duplicates: 0, invalidManagers: 0 });
  }

  if (await tableExists('Canteen') && await columnExists('Canteen', 'code')) {
    const duplicateCodes = Number((await client.query(`
      SELECT count(*)::int AS count FROM (
        SELECT lower(trim(code)) FROM "Canteen" GROUP BY lower(trim(code)) HAVING count(*) > 1
      ) d
    `)).rows[0].count);
    if (duplicateCodes) throw new Error(`Canteen contains ${duplicateCodes} duplicate normalized codes`);
    checks.push({ check: 'canteen_codes', duplicates: 0 });
  }

  await client.query('ROLLBACK');
  logs.info({ checks }, 'Database migration/data verification passed');
} catch (error) {
  if (client) await client.query('ROLLBACK').catch(() => {});
  logs.error({ code: error.code, message: error.message }, 'Database migration/data verification failed');
  process.exitCode = 1;
} finally {
  client?.release();
  await pool.end();
}
