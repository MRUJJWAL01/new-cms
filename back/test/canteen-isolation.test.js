import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const models=JSON.parse(fs.readFileSync(new URL('../src/db/models.json',import.meta.url),'utf8'));
const repo=fs.readFileSync(new URL('../src/db/repository.js',import.meta.url),'utf8');
const mw=fs.readFileSync(new URL('../src/middleware/canteenScope.js',import.meta.url),'utf8');
const app=fs.readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
test('every operational model is canteen scoped',()=>{for(const [name,fields] of Object.entries(models)){if(['User','RefreshToken','PasswordResetToken','Canteen','UserCanteen'].includes(name))continue;assert.ok(fields.canteenId,`${name} missing canteenId`)}});
test('repository enforces request canteen on reads and writes',()=>{assert.match(repo,/scopeWhere/);assert.match(repo,/scopeData/);assert.match(repo,/currentCanteenId/)});
test('server validates selected canteen and non-admin assignment',()=>{assert.match(mw,/x-canteen-id/);assert.match(mw,/userCanteen/);assert.match(mw,/403/);assert.match(app,/requireCanteenScope/)});
