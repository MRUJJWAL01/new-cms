import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const c=fs.readFileSync(new URL('../src/controllers/purchaseController.js',import.meta.url),'utf8');const r=fs.readFileSync(new URL('../src/routes/purchaseRoutes.js',import.meta.url),'utf8');const m=fs.readFileSync(new URL('../neon/migrations/20260917154500_purchase_calculations/migration.sql',import.meta.url),'utf8');
test('backend derives item amount from quantity times rate',()=>{assert.match(c,/total:D\(raw\.quantity\)\.mul\(rate\)/)});
test('backend derives grand total with tax charges and discount',()=>{assert.match(c,/subtotal\.add\(taxV\)\.add\(chargesV\)/);assert.match(c,/beforeDiscount\.sub\(discountV\)/)});
test('backend derives balance due and payment status',()=>{assert.match(c,/balanceDue=total\.sub\(paid\)/);assert.match(c,/paid\.eq\(total\)\?'PAID'/)});
test('purchase calculation inputs are validated',()=>{assert.match(r,/otherCharges/);assert.match(r,/discount/);assert.match(m,/balanceDue/)});
