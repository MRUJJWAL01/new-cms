-- Match the purchase controller: total includes additional charges and discount.
-- Preserve historical totals; NOT VALID still checks every new or updated row.
ALTER TABLE "Purchase"
  DROP CONSTRAINT IF EXISTS "Purchase_total_matches_components";

ALTER TABLE "Purchase"
  ADD CONSTRAINT "Purchase_total_matches_components"
  CHECK (total = subtotal + tax + "otherCharges" - discount) NOT VALID;
