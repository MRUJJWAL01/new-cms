-- Phase 1 relational integrity hardening.
-- Historical/financial rows must not disappear through parent cascades.
ALTER TABLE "RecipeIngredient"
  DROP CONSTRAINT IF EXISTS "RecipeIngredient_recipeId_fkey";
ALTER TABLE "RecipeIngredient"
  ADD CONSTRAINT "RecipeIngredient_recipeId_fkey"
  FOREIGN KEY ("recipeId") REFERENCES "Recipe"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- Required uniqueness is already established by the initial migration for:
-- User.email, Category.name, Staff.employeeId, Order.orderNo, Payment.paymentNo,
-- Invoice.invoiceNo, Purchase.purchaseNo, ProductionBatch.batchNo,
-- Inventory.foodId, Recipe.foodId, Invoice.orderId, Payment.orderId, and
-- RecipeIngredient(recipeId, ingredientId).
