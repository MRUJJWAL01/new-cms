-- Part 16: authoritative purchase calculations.
-- otherCharges and discount already exist on databases migrated through
-- 20260916170000_purchase_bill_entry. Keep this migration compatible with
-- both fresh and upgraded installations.

ALTER TABLE "Purchase"
  ADD COLUMN IF NOT EXISTS "otherCharges" decimal(12,2) NOT NULL DEFAULT 0;

ALTER TABLE "Purchase"
  ADD COLUMN IF NOT EXISTS "discount" decimal(12,2) NOT NULL DEFAULT 0;

ALTER TABLE "Purchase"
  ADD COLUMN IF NOT EXISTS "balanceDue" decimal(12,2) NOT NULL DEFAULT 0;

-- Existing migration 20260916170000 already provides:
-- Purchase_other_charges_nonnegative
-- Purchase_discount_nonnegative
-- Therefore only add the genuinely new balance constraint here.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'Purchase_balanceDue_nonnegative'
      AND conrelid = '"Purchase"'::regclass
  ) THEN
    ALTER TABLE "Purchase"
      ADD CONSTRAINT "Purchase_balanceDue_nonnegative"
      CHECK ("balanceDue" >= 0);
  END IF;
END $$;

UPDATE "Purchase"
SET "balanceDue" = GREATEST(
  "total" - COALESCE("amountPaid", 0),
  0
);