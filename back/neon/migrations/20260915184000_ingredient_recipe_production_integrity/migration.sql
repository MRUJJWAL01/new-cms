-- Phase-1 ingredient/recipe/production integrity constraints.
ALTER TABLE "Ingredient" ADD CONSTRAINT "Ingredient_cost_nonnegative" CHECK ("costPerBaseUnit" >= 0);
ALTER TABLE "Ingredient" ADD CONSTRAINT "Ingredient_reorder_nonnegative" CHECK ("reorderLevel" >= 0);
ALTER TABLE "IngredientBatch" ADD CONSTRAINT "IngredientBatch_quantity_nonnegative" CHECK ("quantity" >= 0);
ALTER TABLE "IngredientBatch" ADD CONSTRAINT "IngredientBatch_unit_cost_nonnegative" CHECK ("unitCost" >= 0);
ALTER TABLE "Wastage" ADD CONSTRAINT "Wastage_quantity_positive" CHECK ("quantity" > 0);
ALTER TABLE "Recipe" ADD CONSTRAINT "Recipe_yield_positive" CHECK ("yieldQuantity" > 0);
ALTER TABLE "RecipeIngredient" ADD CONSTRAINT "RecipeIngredient_quantity_positive" CHECK ("quantity" > 0);
ALTER TABLE "RecipeIngredient" ADD CONSTRAINT "RecipeIngredient_waste_range" CHECK ("wastePercent" >= 0 AND "wastePercent" <= 100);
ALTER TABLE "ProductionBatch" ADD CONSTRAINT "ProductionBatch_planned_positive" CHECK ("plannedQuantity" > 0);
ALTER TABLE "ProductionBatch" ADD CONSTRAINT "ProductionBatch_produced_positive" CHECK ("producedQuantity" > 0);
-- ProductionIngredientConsumption_quantity_positive was added by the child integrity migration.
CREATE INDEX "IngredientBatch_ingredient_receivedAt_idx" ON "IngredientBatch"("ingredientId", "receivedAt");
