import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const controller=fs.readFileSync(new URL('../src/controllers/reportController.js',import.meta.url),'utf8');
const routes=fs.readFileSync(new URL('../src/routes/reportRoutes.js',import.meta.url),'utf8');
test('day book uses consolidated sales and manual expenses',()=>{assert.match(controller,/DailySale/);assert.match(controller,/ManualExpense/);assert.match(controller,/netCashPosition:x\.sales-x\.manualExpenses/)});
test('consumption cost is separately disclosed and excluded from financial net',()=>{assert.match(controller,/DailyConsumption/);assert.match(controller,/Consumption cost is shown separately/);assert.doesNotMatch(controller,/netCashPosition:x\.sales-x\.manualExpenses-x\.consumptionCost/)});
test('day book is exposed through canteen-scoped reports',()=>{assert.match(routes,/\/day-book/);assert.match(routes,/CANTEEN_MANAGER/)});
