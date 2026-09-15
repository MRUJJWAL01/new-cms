import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const envExample = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
const migrationsDir = path.join(root, 'neon/migrations');

test('Neon setup runs SQL migrations without a generated client', () => {
  assert.equal(pkg.scripts['db:generate'], undefined);
  assert.equal(pkg.scripts['db:migrate'], 'node neon/migrate.js');
  assert.equal(pkg.scripts['db:seed'], 'node src/seed.js');
  assert.equal(pkg.scripts['db:status'], 'node neon/migrate.js --status');
  assert.ok(pkg.dependencies.pg);
  assert.ok(pkg.dependencies['decimal.js']);
  assert.match(envExample, /^DATABASE_URL=postgresql:\/\//m);
  assert.doesNotMatch(envExample, /MONGO_URI/);
});

test('committed initial migration can be discovered from migration history', () => {
  const initial = path.join(migrationsDir, '20260915170000_init', 'migration.sql');
  assert.equal(fs.existsSync(initial), true);
  assert.match(fs.readFileSync(initial, 'utf8'), /CREATE TABLE "User"/);
  assert.equal(fs.existsSync(path.join(root, 'neon/migrate.js')), true);
});
