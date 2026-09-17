-- Part 11: keep logical stock unique while retaining optional batch/restock metadata.
ALTER TABLE "IngredientBatch" ADD COLUMN IF NOT EXISTS "purchaseReference" varchar(120);
CREATE INDEX IF NOT EXISTS "IngredientBatch_canteen_ingredient_active_idx" ON "IngredientBatch"("canteenId","ingredientId",active);
CREATE INDEX IF NOT EXISTS "IngredientBatch_canteen_expiry_idx" ON "IngredientBatch"("canteenId","expiryDate") WHERE active=true;
