CREATE TABLE IF NOT EXISTS "VendorPaymentReversal" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "vendorPaymentReversalNo" varchar(13) NOT NULL UNIQUE CHECK ("vendorPaymentReversalNo" ~ '^VPR[0-9]{10}$'),
  "vendorPaymentId" uuid NOT NULL UNIQUE REFERENCES "VendorPayment"(id) ON DELETE RESTRICT,
  "canteenId" uuid NOT NULL REFERENCES "Canteen"(id) ON DELETE RESTRICT,
  reason varchar(500) NOT NULL CHECK (char_length(trim(reason)) >= 3),
  "createdById" uuid REFERENCES "User"(id) ON DELETE SET NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE "PurchasePayment" ADD COLUMN IF NOT EXISTS status varchar(20) NOT NULL DEFAULT 'POSTED';
ALTER TABLE "PurchasePayment" DROP CONSTRAINT IF EXISTS "PurchasePayment_status_check";
ALTER TABLE "PurchasePayment" ADD CONSTRAINT "PurchasePayment_status_check" CHECK (status IN ('POSTED','REVERSED'));

CREATE INDEX IF NOT EXISTS "VendorPaymentReversal_canteen_date_idx" ON "VendorPaymentReversal"("canteenId","createdAt" DESC);

UPDATE "User"
SET permissions=(SELECT ARRAY(SELECT DISTINCT unnest(COALESCE(permissions,'{}'::text[]) || ARRAY['vendor_payments.reverse']::text[])))
WHERE role IN ('MASTER_ADMIN','ADMIN');
