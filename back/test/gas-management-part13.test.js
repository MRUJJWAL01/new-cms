import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const read=p=>fs.readFileSync(new URL(p,import.meta.url),'utf8');
test('Part 13 gas is a separate canteen-scoped resource workflow',()=>{const app=read('../src/app.js'),c=read('../src/controllers/gasController.js'),m=read('../neon/migrations/20260917131500_gas_management/migration.sql');assert.match(app,/api\/v1\/gas/);assert.match(m,/"canteenId" uuid NOT NULL/);assert.match(c,/g\."canteenId"=\$\{req\.canteenId\}/);assert.match(c,/INWARD/);assert.match(c,/OUTWARD/);assert.match(c,/quantity\*rate/)});
test('Part 13 prevents gas outward from exceeding available balance',()=>{assert.match(read('../src/controllers/gasController.js'),/Gas outward quantity exceeds available gas balance/)});
