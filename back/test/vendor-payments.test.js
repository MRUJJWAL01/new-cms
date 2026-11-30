import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const logs=console;
const check=(label,assertions)=>{logs.info(label);try{assertions()}catch(error){logs.error(`${label} failed`,error);throw error}};

test('vendor payment API exposes outstanding, purchases, history and create operations',()=>{
 const routes=read('../src/routes/vendorPaymentRoutes.js');
 check('Checking vendor payment API routes',()=>{
  for(const route of ["'/outstanding'","'/suppliers/:supplierId/purchases'","'/'"])assert.match(routes,new RegExp(route.replaceAll('/','\\/')));
  assert.match(routes,/router\.post\('\/'/);
  assert.match(routes,/router\.get\('\/:paymentId'/);
  assert.match(routes,/router\.post\('\/:paymentId\/reversals'/);
  assert.match(routes,/Idempotency-Key/);
  assert.match(routes,/requirePermission/);
 });
});

test('vendor payment storage and API amounts use paisa with allocation constraints',()=>{
 const migration=read('../neon/migrations/20261130090000_vendor_payments/migration.sql');
 const controller=read('../src/controllers/vendorPaymentController.js');
 const reversalMigration=read('../neon/migrations/20261130130000_vendor_payment_reversals/migration.sql');
 check('Checking vendor payment accounting constraints',()=>{
  assert.match(migration,/"amountPaisa" bigint NOT NULL/);
  assert.match(migration,/UNIQUE\("vendorPaymentId","purchaseId"\)/);
  assert.match(migration,/PRIMARY KEY \("scopeKey",key\)/);
  assert.match(controller,/Allocation total must equal payment amount/);
  assert.match(controller,/Payment exceeds the outstanding amount/);
  assert.match(controller,/FOR UPDATE/);
  assert.match(controller,/^const MODES/m);
  assert.match(controller,/export async function reverse/);
  assert.match(controller,/purchase balances restored/);
  assert.match(reversalMigration,/VendorPaymentReversal/);
  assert.match(reversalMigration,/VPR\[0-9\]\{10\}/);
  assert.match(reversalMigration,/vendor_payments\.reverse/);
 });
});

test('vendor payment display IDs, permissions and frontend entry are configured',()=>{
 const migration=read('../neon/migrations/20261130090000_vendor_payments/migration.sql');
 const permissions=read('../src/common/constants/access-control.constants.js');
 const page=read('../../../frontend/src/pages/VendorPaymentsPage.jsx');
 check('Checking vendor payment UI and permission wiring',()=>{
  assert.match(migration,/VPM\[0-9\]\{10\}/);
  assert.match(permissions,/VENDOR_PAYMENTS_VIEW/);
  assert.match(permissions,/VENDOR_PAYMENTS_CREATE/);
  assert.match(permissions,/VENDOR_PAYMENTS_REVERSE/);
  assert.match(page,/Supplier Outstanding/);
  assert.match(page,/Purchase Allocation/);
  assert.match(page,/amountPaisa/);
  assert.match(page,/Reverse Payment/);
 });
});
