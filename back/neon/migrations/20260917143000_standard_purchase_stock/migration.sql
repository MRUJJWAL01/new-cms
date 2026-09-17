-- Parts 14/15: standardize purchases around raw-material Stock Master and post completed receipts to kitchen stock.
ALTER TABLE "Purchase" ADD COLUMN IF NOT EXISTS "invoiceDate" date;
ALTER TABLE "Purchase" ADD COLUMN IF NOT EXISTS "purchaseType" varchar(40) NOT NULL DEFAULT 'GROCERY';
ALTER TABLE "Purchase" ADD COLUMN IF NOT EXISTS "paymentMethod" varchar(40);
ALTER TABLE "Purchase" ADD COLUMN IF NOT EXISTS "paymentStatus" varchar(30) NOT NULL DEFAULT 'UNPAID';
ALTER TABLE "Purchase" ADD COLUMN IF NOT EXISTS "amountPaid" decimal(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "Purchase" ADD COLUMN IF NOT EXISTS "dueDate" date;
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_amountPaid_nonnegative" CHECK ("amountPaid" >= 0);
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_type_valid" CHECK ("purchaseType" IN ('GROCERY','VEGETABLE','KITCHEN_RESOURCE','HOUSEKEEPING','OTHER'));
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_paymentStatus_valid" CHECK ("paymentStatus" IN ('UNPAID','PARTIAL','PAID'));

ALTER TABLE "PurchaseItem" ADD COLUMN IF NOT EXISTS "ingredientId" uuid REFERENCES "Ingredient"(id) ON DELETE RESTRICT;
ALTER TABLE "PurchaseItem" ADD COLUMN IF NOT EXISTS "unit" "Unit";
ALTER TABLE "PurchaseItem" ADD COLUMN IF NOT EXISTS "batchNo" varchar(80);
ALTER TABLE "PurchaseItem" ADD COLUMN IF NOT EXISTS "expiryDate" date;
ALTER TABLE "PurchaseItem" ADD COLUMN IF NOT EXISTS "ingredientBatchId" uuid REFERENCES "IngredientBatch"(id) ON DELETE RESTRICT;
ALTER TABLE "PurchaseItem" ALTER COLUMN "foodId" DROP NOT NULL;
CREATE INDEX IF NOT EXISTS "Purchase_canteen_date_idx" ON "Purchase"("canteenId","purchaseDate");
CREATE INDEX IF NOT EXISTS "PurchaseItem_canteen_ingredient_idx" ON "PurchaseItem"("canteenId","ingredientId");
