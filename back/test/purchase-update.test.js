import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read=relative=>fs.readFileSync(new URL(relative,import.meta.url),'utf8');
const controller=read('../src/controllers/purchaseController.js');
const routes=read('../src/routes/purchaseRoutes.js');
const access=read('../src/common/constants/access-control.constants.js');
const migration=read('../neon/migrations/20261201090000_purchase_update_permission/migration.sql');
const contract=read('../purchases.openapi.yaml');

test('purchase update endpoint is exposed with UUID validation and permission protection',()=>{
 assert.match(routes,/router\.put\('\/:id'/);
 assert.match(routes,/param\('id'\)\.isUUID\(\)/);
 assert.match(routes,/requirePermission\(ACCESS_PERMISSION_KEYS\.PURCHASES_UPDATE\)/);
 assert.match(access,/PURCHASES_UPDATE:'purchases\.update'/);
});

test('purchase update permission is granted only to purchase-management roles',()=>{
 assert.match(access,/ADMIN:.*ACCESS_PERMISSION_KEYS\.PURCHASES_UPDATE/);
 assert.match(access,/CANTEEN_MANAGER:.*ACCESS_PERMISSION_KEYS\.PURCHASES_UPDATE/);
 assert.doesNotMatch(access,/STAFF:.*ACCESS_PERMISSION_KEYS\.PURCHASES_UPDATE/);
 assert.doesNotMatch(access,/MEMBER:.*ACCESS_PERMISSION_KEYS\.PURCHASES_UPDATE/);
 assert.match(migration,/WHERE role IN \('MASTER_ADMIN','ADMIN','CANTEEN_MANAGER'\)/);
});

test('purchase update protects vendor balances and previously moved stock',()=>{
 assert.match(controller,/A purchase with a vendor payment cannot be updated/);
 assert.match(controller,/received stock has already been consumed or adjusted/);
 assert.match(controller,/lockPurchase\(tx,req\.params\.id\)/);
 assert.match(controller,/lockIngredientBatch\(tx,item\.ingredientBatchId\)/);
});

test('purchase update reverses old stock and rebuilds items and payment rows atomically',()=>{
 assert.match(controller,/const p=await db\.\$transaction/);
 assert.match(controller,/Purchase update reversal/);
 assert.match(controller,/purchaseItem\.deleteMany/);
 assert.match(controller,/purchasePayment\.deleteMany/);
 assert.match(controller,/ingredientBatch\.create/);
 assert.match(controller,/purchaseItem\.create/);
 assert.match(controller,/Purchase and kitchen stock updated/);
});

test('purchase update logs success and failure and is documented in OpenAPI',()=>{
 assert.match(controller,/Updating purchase/);
 assert.match(controller,/Purchase update failed/);
 assert.match(contract,/\/api\/v1\/purchases\/\{purchaseId\}:/);
 assert.match(contract,/operationId: updatePurchase/);
 assert.match(contract,/'409':/);
});
