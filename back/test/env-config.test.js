import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const importEnv = (overrides = {}) => {
  const base = {
    ...process.env,
    NODE_ENV: 'development',
    DOTENV_CONFIG_PATH: '__missing_test_env__',
    DATABASE_URL: 'postgresql://postgres:password@localhost:5432/canteen_db?schema=public',
    JWT_ACCESS_SECRET: 'test-access-secret',
    JWT_REFRESH_SECRET: 'test-refresh-secret'
  };
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete base[key];
    else base[key] = value;
  }
  return spawnSync(process.execPath, ['--input-type=module', '-e', "import './src/config/env.js'"], {
    cwd: process.cwd(), env: base, encoding: 'utf8'
  });
};

test('environment config accepts required PostgreSQL/JWT settings', () => {
  const result = importEnv();
  assert.equal(result.status, 0, result.stderr);
});

test('environment config fails fast when DATABASE_URL is missing', () => {
  const result = importEnv({ DATABASE_URL: undefined });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Configuration error: missing required environment variable: DATABASE_URL/);
});

test('environment config fails fast when required JWT secrets are missing', () => {
  const result = importEnv({ JWT_ACCESS_SECRET: undefined, JWT_REFRESH_SECRET: undefined });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /JWT_ACCESS_SECRET, JWT_REFRESH_SECRET/);
});
