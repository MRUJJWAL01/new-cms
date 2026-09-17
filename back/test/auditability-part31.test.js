import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const read=p=>fs.readFileSync(new URL(p,import.meta.url),'utf8');
test('manual expenses are cancelled, not physically deleted',()=>{const s=read('../src/controllers/expenseController.js');assert.match(s,/status='CANCELLED'/);assert.doesNotMatch(s,/DELETE FROM "ManualExpense"/);assert.match(s,/OperationalAuditLog|audit\(/)});
test('audit migration preserves actor, canteen, before and after state',()=>{const s=read('../neon/migrations/20260917210000_operational_auditability/migration.sql');for(const x of ['"canteenId"','"createdById"','"beforeData"','"afterData"','reason','"cancelledAt"'])assert.ok(s.includes(x))});
test('financial reports exclude cancelled manual expenses',()=>{assert.match(read('../src/controllers/reportController.js'),/ManualExpense" e WHERE e\.status='ACTIVE'/)});
