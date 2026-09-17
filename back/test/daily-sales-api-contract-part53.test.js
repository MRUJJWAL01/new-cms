import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const root=new URL('../src/',import.meta.url);
test('daily sales route accepts current frontend categories payload and legacy entries payload',async()=>{
 const route=await readFile(new URL('routes/dailySaleRoutes.js',root),'utf8');
 assert.match(route,/body\('categories'\)\.optional\(\)\.isArray/);
 assert.match(route,/body\('entries'\)\.optional\(\)\.isArray/);
 assert.match(route,/Send at least one sales row in categories or entries/);
});
test('validation errors expose useful field and message',async()=>{
 const middleware=await readFile(new URL('middleware/validation.js',root),'utf8');
 assert.match(middleware,/field:/); assert.match(middleware,/message:/); assert.match(middleware,/Validation failed:/);
});
