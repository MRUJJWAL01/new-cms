-- Phase-1 Purchase/Supplier integrity.
-- Controller calculations remain authoritative; these checks provide a final DB guardrail.
ALTER TABLE "Purchase"
  ADD CONSTRAINT "Purchase_money_nonnegative"
  CHECK (subtotal >= 0 AND tax >= 0 AND total >= 0);

ALTER TABLE "Purchase"
  ADD CONSTRAINT "Purchase_total_matches_components"
  CHECK (total = subtotal + tax);
