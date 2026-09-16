import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const read=p=>fs.readFileSync(new URL(`../${p}`,import.meta.url),'utf8');
test('multi-canteen migration scopes operational data without Company entity',()=>{const sql=read('neon/migrations/20260916183000_multi_canteen_contracts/migration.sql');assert.match(sql,/CREATE TABLE IF NOT EXISTS "Canteen"/);assert.match(sql,/CREATE TABLE IF NOT EXISTS "Contract"/);assert.doesNotMatch(sql,/CREATE TABLE[^\n]*"Company"/);assert.match(sql,/Inventory_canteen_food_key/)});
test('orders and reports are canteen scoped',()=>{assert.match(read('src/controllers/orderController.js'),/canteenId:req\.canteenId/);assert.match(read('src/controllers/reportController.js'),/canteenId:req\.canteenId/)});
test('Prisma is not reintroduced',()=>{const pkg=JSON.parse(read('package.json'));assert.equal(pkg.dependencies?.['@prisma/client'],undefined);assert.equal(pkg.devDependencies?.prisma,undefined)});
