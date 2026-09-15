-- Relational child rows replace MongoDB embedded business arrays.
-- Snapshot columns `name`, `unitPrice`, and `total` on OrderItem/InvoiceItem are immutable historical values at application level.
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "InvoiceItem" ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "PurchaseItem" ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "ProductionIngredientConsumption" ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_quantity_positive" CHECK ("quantity" > 0);
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_money_nonnegative" CHECK ("unitPrice" >= 0 AND "total" >= 0);
ALTER TABLE "InvoiceItem" ADD CONSTRAINT "InvoiceItem_quantity_positive" CHECK ("quantity" > 0);
ALTER TABLE "InvoiceItem" ADD CONSTRAINT "InvoiceItem_money_nonnegative" CHECK ("unitPrice" >= 0 AND "total" >= 0);
ALTER TABLE "PurchaseItem" ADD CONSTRAINT "PurchaseItem_quantity_positive" CHECK ("quantity" > 0);
ALTER TABLE "PurchaseItem" ADD CONSTRAINT "PurchaseItem_money_nonnegative" CHECK ("unitPrice" >= 0 AND "total" >= 0);
ALTER TABLE "ProductionIngredientConsumption" ADD CONSTRAINT "ProductionIngredientConsumption_quantity_positive" CHECK ("quantity" > 0);
