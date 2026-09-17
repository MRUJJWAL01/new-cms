-- Kitchen stock uses the existing canteen-scoped Ingredient master/batch/ledger architecture.
-- Prevent logical duplicates such as Rice/rice/RICE inside the same canteen while preserving batches/suppliers.
CREATE UNIQUE INDEX IF NOT EXISTS "Ingredient_canteen_normalized_name_key"
ON "Ingredient" ("canteenId", lower(trim(name)));
CREATE INDEX IF NOT EXISTS "IngredientLedger_canteen_createdAt_idx" ON "IngredientLedger"("canteenId","createdAt");
CREATE INDEX IF NOT EXISTS "IngredientLedger_canteen_ingredient_createdAt_idx" ON "IngredientLedger"("canteenId","ingredientId","createdAt");
