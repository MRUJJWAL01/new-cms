import { pool } from '../src/config/db.js';
import logs from '../src/config/logger.js';

const MASTER_TABLES = new Set([
  'neon_migrations',
  'User',
  'Canteen',
  'UserCanteen',
  'Staff',
  'Supplier',
  'SupplierCanteen',
  'Category',
  'Food',
  'Ingredient',
  'Recipe',
  'RecipeIngredient',
  'Contract',
  'ConsumptionBucketLabel',
]);

const OPERATIONAL_TABLES = new Set([
  'RefreshToken',
  'PasswordResetToken',
  'Inventory',
  'StockLedger',
  'Order',
  'OrderItem',
  'Payment',
  'Invoice',
  'InvoiceItem',
  'Purchase',
  'PurchaseItem',
  'PurchasePayment',
  'VendorPayment',
  'VendorPaymentAllocation',
  'VendorPaymentReversal',
  'Notification',
  'IngredientBatch',
  'IngredientLedger',
  'Wastage',
  'ProductionBatch',
  'ProductionIngredientConsumption',
  'DailySale',
  'DailySaleEntry',
  'DailyConsumption',
  'ManualExpense',
  'GasMovement',
  'OperationalAuditLog',
  'IdempotencyRequest',
  'ClientImportRecord',
]);

const quoteIdentifier = (value) => `"${String(value).replaceAll('"', '""')}"`;
const execute = process.argv.includes('--execute');
const confirmationArgument = process.argv.find((argument) => argument.startsWith('--confirm-database='));
const confirmedDatabase = confirmationArgument?.slice('--confirm-database='.length);

let client;
try {
  client = await pool.connect();

  const databaseResult = await client.query('SELECT current_database() AS database_name');
  const databaseName = databaseResult.rows[0].database_name;
  const tablesResult = await client.query(`
    SELECT tablename
    FROM pg_catalog.pg_tables
    WHERE schemaname = 'public'
    ORDER BY tablename
  `);
  const liveTables = tablesResult.rows.map((row) => row.tablename);
  const excludedUnclassifiedTables = liveTables.filter(
    (table) => !MASTER_TABLES.has(table) && !OPERATIONAL_TABLES.has(table),
  );
  const missingOperationalTables = [...OPERATIONAL_TABLES].filter(
    (table) => !liveTables.includes(table),
  );
  const operationalTables = [...OPERATIONAL_TABLES].filter((table) => liveTables.includes(table));

  const externalReferencesResult = await client.query(
    `
      SELECT
        source.relname AS source_table,
        target.relname AS target_table,
        constraint_record.conname AS constraint_name
      FROM pg_constraint constraint_record
      JOIN pg_class source ON source.oid = constraint_record.conrelid
      JOIN pg_class target ON target.oid = constraint_record.confrelid
      JOIN pg_namespace namespace_record ON namespace_record.oid = source.relnamespace
      WHERE constraint_record.contype = 'f'
        AND namespace_record.nspname = 'public'
        AND source.relname = ANY($1::text[])
        AND target.relname = ANY($2::text[])
      ORDER BY source.relname, target.relname
    `,
    [excludedUnclassifiedTables, operationalTables],
  );
  if (externalReferencesResult.rowCount) {
    throw new Error(
      `Reset refused because excluded tables reference operational tables: ${JSON.stringify(externalReferencesResult.rows)}`,
    );
  }

  const counts = [];
  await client.query('BEGIN READ ONLY');
  for (const table of operationalTables) {
    const countResult = await client.query(
      `SELECT count(*)::bigint AS row_count FROM ${quoteIdentifier(table)}`,
    );
    counts.push({ table, rows: Number(countResult.rows[0].row_count) });
  }
  await client.query('ROLLBACK');

  logs.info(
    {
      databaseName,
      mode: execute ? 'execute' : 'preview',
      operationalRows: counts,
      retainedMasterTables: [...MASTER_TABLES].filter((table) => liveTables.includes(table)),
      excludedUnclassifiedTables,
      missingOperationalTables,
    },
    'Operational data reset plan prepared',
  );

  if (!execute) {
    logs.info(
      { databaseName },
      `Preview only; execute with --execute --confirm-database=${databaseName}`,
    );
  } else {
    if (!confirmedDatabase || confirmedDatabase !== databaseName) {
      throw new Error(
        `Database confirmation mismatch; expected --confirm-database=${databaseName}`,
      );
    }

    await client.query('BEGIN');
    const tableList = operationalTables.map(quoteIdentifier).join(', ');
    await client.query(`TRUNCATE TABLE ${tableList} RESTART IDENTITY`);

    const nonEmptyTables = [];
    for (const table of operationalTables) {
      const countResult = await client.query(
        `SELECT count(*)::bigint AS row_count FROM ${quoteIdentifier(table)}`,
      );
      const rowCount = Number(countResult.rows[0].row_count);
      if (rowCount !== 0) nonEmptyTables.push({ table, rows: rowCount });
    }
    if (nonEmptyTables.length) {
      throw new Error(`Operational data verification failed: ${JSON.stringify(nonEmptyTables)}`);
    }

    await client.query('COMMIT');
    logs.info(
      {
        databaseName,
        clearedTables: operationalTables,
        deletedRows: counts.reduce((sum, entry) => sum + entry.rows, 0),
      },
      'Operational data reset committed',
    );
  }
} catch (error) {
  if (client) {
    await client.query('ROLLBACK').catch((rollbackError) => {
      logs.error(
        { code: rollbackError.code, message: rollbackError.message },
        'Operational data reset rollback failed',
      );
    });
  }
  logs.error(
    { code: error.code, message: error.message },
    'Operational data reset failed',
  );
  process.exitCode = 1;
} finally {
  client?.release();
  await pool.end();
}
