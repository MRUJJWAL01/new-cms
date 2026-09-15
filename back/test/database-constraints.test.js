import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const directory = new URL('../neon/migrations/', import.meta.url);
const schema = fs.readdirSync(directory, { withFileTypes: true }).filter(x=>x.isDirectory()).sort((a,b)=>a.name.localeCompare(b.name)).map(x=>fs.readFileSync(new URL(x.name+'/migration.sql',directory),'utf8')).join('\n');

test('business uniqueness remains in the SQL schema', () => {
  for (const field of ['email','employeeId','orderNo','paymentNo','invoiceNo','purchaseNo','batchNo']) {
    assert.match(schema, new RegExp('"?'+field+'"? [^,\\n]*UNIQUE'));
  }
  assert.match(schema, /UNIQUE\("recipeId","ingredientId"\)/);
});

test('financial relations retain restrictive foreign keys', () => {
  for (const model of ['Order','OrderItem','Payment','Invoice','InvoiceItem','Purchase','PurchaseItem','StockLedger','IngredientLedger','ProductionBatch','ProductionIngredientConsumption']) {
    const statement = schema.match(new RegExp('CREATE TABLE "'+model+'"[^;]+;'))?.[0];
    assert.ok(statement, model+' missing');
    assert.doesNotMatch(statement, /ON DELETE CASCADE/, model+' contains cascading delete');
  }
});
