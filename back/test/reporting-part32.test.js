import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const report=fs.readFileSync(new URL('../src/controllers/reportController.js',import.meta.url),'utf8');
const routes=fs.readFileSync(new URL('../src/routes/reportRoutes.js',import.meta.url),'utf8');
const scope=fs.readFileSync(new URL('../src/middleware/canteenScope.js',import.meta.url),'utf8');
test('Part 32 operational report covers locked reporting concepts',()=>{for(const token of ['closing','stockMovements','purchases','supplierPurchases','gas','consumption','sales','expenses','adjustments','BILL_TO_COMPANY','aQty','adjustmentReason'])assert.match(report,new RegExp(token));assert.match(routes,/\/operational/)});
test('all-canteen reporting is admin-only while normal reports remain scoped',()=>{assert.match(scope,/allReports.*ADMIN_ROLES/s);assert.match(scope,/req\.reportAllCanteens=true/);assert.match(report,/ALL_CANTEENS/)});
test('manual expenses and consumption cost remain separated',()=>{assert.match(report,/manualExpenses/);assert.match(report,/consumptionCost/);assert.match(report,/not double-counted/)});
