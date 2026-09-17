ALTER TABLE "IngredientLedger"
  ADD COLUMN IF NOT EXISTS "movementDate" date,
  ADD COLUMN IF NOT EXISTS "adjustmentReason" varchar(60),
  ADD COLUMN IF NOT EXISTS "adjustmentNotes" varchar(500);

UPDATE "IngredientLedger" SET "movementDate"=("createdAt" AT TIME ZONE 'Asia/Kolkata')::date WHERE "movementDate" IS NULL;
CREATE INDEX IF NOT EXISTS "IngredientLedger_canteen_movementDate_idx" ON "IngredientLedger"("canteenId","movementDate");
