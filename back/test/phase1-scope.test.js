import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };

const forbiddenPackages = [
  'redis', 'ioredis', 'bull', 'bullmq', 'kafkajs', 'amqplib',
  'graphql', 'apollo-server', 'socket.io', 'ws', 'nodemailer',
  'twilio', '@aws-sdk/client-s3', 'multer'
];

test('Phase 1 does not pull in out-of-scope infrastructure dependencies', () => {
  for (const name of forbiddenPackages) {
    assert.equal(deps[name], undefined, `${name} must not be a Phase 1 dependency`);
  }
});
