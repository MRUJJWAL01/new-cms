import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const migrate = fs.readFileSync(path.join(root, 'neon/migrate.js'), 'utf8');
const verify = fs.readFileSync(path.join(root, 'neon/verify.js'), 'utf8');
const safety = fs.readFileSync(path.join(root, 'MIGRATION_SAFETY.md'), 'utf8');

test('Part 33 keeps existing SQL migration architecture and adds read-only verification', () => {
  assert.equal(pkg.scripts['db:migrate'], 'node neon/migrate.js');
  assert.equal(pkg.scripts['db:verify'], 'node neon/verify.js');
  assert.match(pkg.scripts['db:setup'], /db:migrate && npm run db:verify/);
  assert.doesNotMatch(JSON.stringify(pkg.dependencies), /prisma/i);
  assert.match(verify, /BEGIN READ ONLY/);
  assert.match(verify, /canteen_backfill/);
  assert.match(verify, /VALIDATE CONSTRAINT/);
});

test('migration runner remains transactional, locked and checksum protected', () => {
  assert.match(migrate, /BEGIN/);
  assert.match(migrate, /pg_advisory_xact_lock/);
  assert.match(migrate, /Migration checksum mismatch/);
  assert.match(migrate, /ROLLBACK/);
});

test('migration safety policy explicitly forbids destructive production reset', () => {
  assert.match(safety, /Never reset, recreate, truncate, or bulk-delete production data/);
  assert.match(safety, /Backfill existing rows/);
  assert.match(safety, /before adding `NOT NULL`/);
  assert.match(safety, /Never edit an already-applied migration/);
});
