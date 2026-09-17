-- Part 52: standardize the final purchase payment status vocabulary.
-- Business requirement uses UNPAID / PARTIALLY_PAID / PAID.
ALTER TABLE "Purchase" DROP CONSTRAINT IF EXISTS "Purchase_paymentStatus_valid";
ALTER TABLE "Purchase" DROP CONSTRAINT IF EXISTS "Purchase_payment_status_check";

UPDATE "Purchase"
SET "paymentStatus" = 'PARTIALLY_PAID'
WHERE "paymentStatus" = 'PARTIAL';

ALTER TABLE "Purchase"
  ADD CONSTRAINT "Purchase_payment_status_check"
  CHECK ("paymentStatus" IN ('UNPAID','PARTIALLY_PAID','PAID'));
