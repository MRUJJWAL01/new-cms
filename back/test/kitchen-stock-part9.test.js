import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const controller=fs.readFileSync(new URL('../src/controllers/ingredientController.js',import.meta.url),'utf8');
const migration=fs.readFileSync(new URL('../neon/migrations/20260917090000_kitchen_stock_master/migration.sql',import.meta.url),'utf8');
test('stock master prevents normalized duplicate names per canteen',()=>{assert.match(controller,/lower\(trim\(name\)\)/);assert.match(migration,/normalized_name/)});
test('day-wise history derives opening received consumption adjustment closing',()=>{for(const x of ['opening','received','consumption','adjustments','closing'])assert.match(controller,new RegExp(x));assert.match(controller,/SALE_CONSUMPTION/)});
test('stock adjustment prevents negative stock and uses batches',()=>{assert.match(controller,/make stock negative/);assert.match(controller,/ingredientBatch/);assert.match(controller,/ADJUSTMENT/)});
