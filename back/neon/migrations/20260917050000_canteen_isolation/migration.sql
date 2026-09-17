-- Part 2: server-enforced canteen isolation for all operational root records.
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'CANTEEN_MANAGER';
ALTER TABLE "Canteen" ADD COLUMN IF NOT EXISTS location varchar(160), ADD COLUMN IF NOT EXISTS "contactPerson" varchar(120);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['Category','Food','Staff','Supplier','Inventory','StockLedger','Order','OrderItem','Payment','Invoice','InvoiceItem','Purchase','PurchaseItem','Notification','Ingredient','IngredientBatch','IngredientLedger','Wastage','Recipe','RecipeIngredient','ProductionBatch','ProductionIngredientConsumption'] LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS "canteenId" uuid REFERENCES "Canteen"(id) ON DELETE RESTRICT',t);
EXECUTE format(
  'UPDATE %I
   SET "canteenId"=(
     SELECT id
     FROM "Canteen"
     ORDER BY
       CASE
         WHEN code=''CAN-000001'' THEN 0
         WHEN code=''MAIN'' THEN 1
         ELSE 2
       END,
       "createdAt"
     LIMIT 1
   )
   WHERE "canteenId" IS NULL',
  t
);    EXECUTE format('ALTER TABLE %I ALTER COLUMN "canteenId" SET NOT NULL',t);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I ("canteenId")',t||'_canteenId_idx',t);
  END LOOP;
END $$;

-- Master/operational uniqueness is per canteen, not global.
ALTER TABLE "Category" DROP CONSTRAINT IF EXISTS "Category_name_key";
CREATE UNIQUE INDEX IF NOT EXISTS "Category_canteen_name_key" ON "Category"("canteenId",name);
ALTER TABLE "Ingredient" DROP CONSTRAINT IF EXISTS "Ingredient_name_key";
CREATE UNIQUE INDEX IF NOT EXISTS "Ingredient_canteen_name_key" ON "Ingredient"("canteenId",name);
ALTER TABLE "Inventory" DROP CONSTRAINT IF EXISTS "Inventory_foodId_key";
CREATE UNIQUE INDEX IF NOT EXISTS "Inventory_canteen_food_key" ON "Inventory"("canteenId","foodId");
ALTER TABLE "Recipe" DROP CONSTRAINT IF EXISTS "Recipe_foodId_key";
CREATE UNIQUE INDEX IF NOT EXISTS "Recipe_canteen_food_key" ON "Recipe"("canteenId","foodId");
