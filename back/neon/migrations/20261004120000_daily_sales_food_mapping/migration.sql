-- Map daily sales rows to configured menu items while retaining snapshots for history.
ALTER TABLE "DailySaleEntry" ADD COLUMN IF NOT EXISTS "foodId" uuid;
ALTER TABLE "DailySaleEntry" ADD COLUMN IF NOT EXISTS "itemName" varchar(120);

UPDATE "DailySaleEntry"
SET "itemName" = category
WHERE "itemName" IS NULL OR btrim("itemName") = '';

ALTER TABLE "DailySaleEntry" ALTER COLUMN "itemName" SET NOT NULL;

ALTER TABLE "DailySaleEntry"
  ADD CONSTRAINT "DailySaleEntry_foodId_fkey"
  FOREIGN KEY ("foodId") REFERENCES "Food"(id) ON DELETE RESTRICT;

CREATE INDEX "DailySaleEntry_food_idx" ON "DailySaleEntry"("canteenId", "foodId");

COMMENT ON COLUMN "DailySaleEntry"."foodId" IS 'Configured Food menu item; nullable only for historical category-only rows';
COMMENT ON COLUMN "DailySaleEntry"."itemName" IS 'Food name snapshot retained for historical sales reporting';
