-- Multiple canteens + canteen contracts. Safe staged backfill for the existing single-canteen data.
CREATE TABLE IF NOT EXISTS "Canteen" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "canteenCode" varchar(50) UNIQUE NOT NULL,
  name varchar(120) NOT NULL,
  "companyName" varchar(160) NOT NULL,
  location varchar(200), address varchar(400), "contactPerson" varchar(120), phone varchar(30), email varchar(160),
  status varchar(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(), "updatedAt" timestamptz(3) NOT NULL DEFAULT now()
);
-- Create a compatibility canteen only when upgrading an installation that already
-- contains business/user data. A truly fresh database is intentionally left without
-- a fake Main Canteen; the bootstrap seed creates the real workbook canteen.
INSERT INTO "Canteen" ("canteenCode",name,"companyName",location)
SELECT 'CAN-000001','Main Canteen','Existing Client Site','Main Location'
WHERE EXISTS (SELECT 1 FROM "User")
   OR EXISTS (SELECT 1 FROM "Staff")
   OR EXISTS (SELECT 1 FROM "Purchase")
   OR EXISTS (SELECT 1 FROM "Order")
   OR EXISTS (SELECT 1 FROM "Inventory")
ON CONFLICT ("canteenCode") DO NOTHING;

CREATE TABLE IF NOT EXISTS "Contract" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), "contractNo" varchar(60) UNIQUE NOT NULL,
  "canteenId" uuid NOT NULL REFERENCES "Canteen"(id) ON DELETE RESTRICT,
  title varchar(180) NOT NULL, "startDate" date NOT NULL, "endDate" date NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','ACTIVE','EXPIRED','TERMINATED','CANCELLED')),
  "contractValue" numeric(14,2), "billingType" varchar(80), "billingCycle" varchar(80), notes varchar(1000),
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(), "updatedAt" timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT "Contract_date_check" CHECK ("endDate" >= "startDate")
);
CREATE INDEX IF NOT EXISTS "Contract_canteen_status_idx" ON "Contract"("canteenId",status);
CREATE INDEX IF NOT EXISTS "Contract_endDate_idx" ON "Contract"("endDate");

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "canteenId" uuid REFERENCES "Canteen"(id) ON DELETE RESTRICT;
ALTER TABLE "Staff" ADD COLUMN IF NOT EXISTS "canteenId" uuid REFERENCES "Canteen"(id) ON DELETE RESTRICT;
ALTER TABLE "Inventory" ADD COLUMN IF NOT EXISTS "canteenId" uuid REFERENCES "Canteen"(id) ON DELETE RESTRICT;
ALTER TABLE "StockLedger" ADD COLUMN IF NOT EXISTS "canteenId" uuid REFERENCES "Canteen"(id) ON DELETE RESTRICT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "canteenId" uuid REFERENCES "Canteen"(id) ON DELETE RESTRICT;
ALTER TABLE "Purchase" ADD COLUMN IF NOT EXISTS "canteenId" uuid REFERENCES "Canteen"(id) ON DELETE RESTRICT;
ALTER TABLE "IngredientBatch" ADD COLUMN IF NOT EXISTS "canteenId" uuid REFERENCES "Canteen"(id) ON DELETE RESTRICT;
ALTER TABLE "IngredientLedger" ADD COLUMN IF NOT EXISTS "canteenId" uuid REFERENCES "Canteen"(id) ON DELETE RESTRICT;
ALTER TABLE "Wastage" ADD COLUMN IF NOT EXISTS "canteenId" uuid REFERENCES "Canteen"(id) ON DELETE RESTRICT;
ALTER TABLE "ProductionBatch" ADD COLUMN IF NOT EXISTS "canteenId" uuid REFERENCES "Canteen"(id) ON DELETE RESTRICT;

UPDATE "Staff" SET "canteenId"=(SELECT id FROM "Canteen" WHERE "canteenCode"='CAN-000001') WHERE "canteenId" IS NULL;
UPDATE "Inventory" SET "canteenId"=(SELECT id FROM "Canteen" WHERE "canteenCode"='CAN-000001') WHERE "canteenId" IS NULL;
UPDATE "StockLedger" SET "canteenId"=(SELECT id FROM "Canteen" WHERE "canteenCode"='CAN-000001') WHERE "canteenId" IS NULL;
UPDATE "Order" SET "canteenId"=(SELECT id FROM "Canteen" WHERE "canteenCode"='CAN-000001') WHERE "canteenId" IS NULL;
UPDATE "Purchase" SET "canteenId"=(SELECT id FROM "Canteen" WHERE "canteenCode"='CAN-000001') WHERE "canteenId" IS NULL;
UPDATE "IngredientBatch" SET "canteenId"=(SELECT id FROM "Canteen" WHERE "canteenCode"='CAN-000001') WHERE "canteenId" IS NULL;
UPDATE "IngredientLedger" SET "canteenId"=(SELECT id FROM "Canteen" WHERE "canteenCode"='CAN-000001') WHERE "canteenId" IS NULL;
UPDATE "Wastage" SET "canteenId"=(SELECT id FROM "Canteen" WHERE "canteenCode"='CAN-000001') WHERE "canteenId" IS NULL;
UPDATE "ProductionBatch" SET "canteenId"=(SELECT id FROM "Canteen" WHERE "canteenCode"='CAN-000001') WHERE "canteenId" IS NULL;
UPDATE "User" SET "canteenId"=(SELECT id FROM "Canteen" WHERE "canteenCode"='CAN-000001') WHERE role='STAFF' AND "canteenId" IS NULL;

ALTER TABLE "Staff" ALTER COLUMN "canteenId" SET NOT NULL;
ALTER TABLE "Inventory" ALTER COLUMN "canteenId" SET NOT NULL;
ALTER TABLE "StockLedger" ALTER COLUMN "canteenId" SET NOT NULL;
ALTER TABLE "Order" ALTER COLUMN "canteenId" SET NOT NULL;
ALTER TABLE "Purchase" ALTER COLUMN "canteenId" SET NOT NULL;
ALTER TABLE "IngredientBatch" ALTER COLUMN "canteenId" SET NOT NULL;
ALTER TABLE "IngredientLedger" ALTER COLUMN "canteenId" SET NOT NULL;
ALTER TABLE "Wastage" ALTER COLUMN "canteenId" SET NOT NULL;
ALTER TABLE "ProductionBatch" ALTER COLUMN "canteenId" SET NOT NULL;

ALTER TABLE "Inventory" DROP CONSTRAINT IF EXISTS "Inventory_foodId_key";
CREATE UNIQUE INDEX IF NOT EXISTS "Inventory_canteen_food_key" ON "Inventory"("canteenId","foodId");
CREATE INDEX IF NOT EXISTS "Staff_canteen_status_idx" ON "Staff"("canteenId",status);
CREATE INDEX IF NOT EXISTS "Order_canteen_created_idx" ON "Order"("canteenId","createdAt");
CREATE INDEX IF NOT EXISTS "Purchase_canteen_date_idx" ON "Purchase"("canteenId","purchaseDate");
CREATE INDEX IF NOT EXISTS "StockLedger_canteen_created_idx" ON "StockLedger"("canteenId","createdAt");
CREATE INDEX IF NOT EXISTS "Production_canteen_created_idx" ON "ProductionBatch"("canteenId","createdAt");
CREATE INDEX IF NOT EXISTS "IngredientBatch_canteen_ingredient_idx" ON "IngredientBatch"("canteenId","ingredientId");
