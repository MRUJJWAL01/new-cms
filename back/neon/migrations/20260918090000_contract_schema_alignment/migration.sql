-- Align legacy Contract schema with the current Krishna Facility contract model.
-- Preserve existing contract data.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'Contract'
      AND column_name = 'contractNo'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'Contract'
      AND column_name = 'contractNumber'
  )
  THEN
    ALTER TABLE "Contract"
      RENAME COLUMN "contractNo" TO "contractNumber";
  END IF;
END $$;

-- Current contractNumber uniqueness is per canteen.
ALTER TABLE "Contract"
  DROP CONSTRAINT IF EXISTS "Contract_contractNo_key";

ALTER TABLE "Contract"
  DROP CONSTRAINT IF EXISTS "Contract_contractNumber_key";

CREATE UNIQUE INDEX IF NOT EXISTS "Contract_canteen_number_key"
  ON "Contract" ("canteenId", "contractNumber");

CREATE INDEX IF NOT EXISTS "Contract_canteen_status_idx"
  ON "Contract" ("canteenId", "status");

CREATE INDEX IF NOT EXISTS "Contract_canteen_endDate_idx"
  ON "Contract" ("canteenId", "endDate");
