import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const migration=readFileSync(new URL('../neon/migrations/20260917042000_canteen_business_model/migration.sql',import.meta.url),'utf8');
const models=JSON.parse(readFileSync(new URL('../src/db/models.json',import.meta.url),'utf8'));
test('business model adds canteens without SaaS tenant/company tenancy tables',()=>{assert.match(migration,/CREATE TABLE "Canteen"/);assert.match(migration,/CREATE TABLE "UserCanteen"/);assert.doesNotMatch(migration,/CREATE TABLE "Tenant"/);assert.doesNotMatch(migration,/CREATE TABLE "Company"/);assert.ok(models.Canteen);assert.ok(models.UserCanteen);assert.equal(models.Staff.canteenId.column,'canteenId')});
test('company and site information lives on Canteen',()=>{for(const field of ['companyName','siteName','address','city','state'])assert.ok(models.Canteen[field],field)})
