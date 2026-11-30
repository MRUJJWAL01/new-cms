CREATE TABLE IF NOT EXISTS "VendorPayment" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "vendorPaymentNo" varchar(13) NOT NULL UNIQUE CHECK ("vendorPaymentNo" ~ '^VPM[0-9]{10}$'),
  "canteenId" uuid NOT NULL REFERENCES "Canteen"(id) ON DELETE RESTRICT,
  "supplierId" uuid NOT NULL REFERENCES "Supplier"(id) ON DELETE RESTRICT,
  "paymentDate" date NOT NULL,
  mode varchar(40) NOT NULL CHECK (mode IN ('CASH','UPI','BANK_TRANSFER','CARD','OTHER')),
  "amountPaisa" bigint NOT NULL CHECK ("amountPaisa" > 0),
  reference varchar(120),
  notes varchar(500),
  status varchar(20) NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED','REVERSED')),
  "createdById" uuid REFERENCES "User"(id) ON DELETE SET NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "VendorPaymentAllocation" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "vendorPaymentId" uuid NOT NULL REFERENCES "VendorPayment"(id) ON DELETE RESTRICT,
  "purchaseId" uuid NOT NULL REFERENCES "Purchase"(id) ON DELETE RESTRICT,
  "amountPaisa" bigint NOT NULL CHECK ("amountPaisa" > 0),
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  UNIQUE("vendorPaymentId","purchaseId")
);

ALTER TABLE "PurchasePayment"
  ADD COLUMN IF NOT EXISTS "vendorPaymentAllocationId" uuid REFERENCES "VendorPaymentAllocation"(id) ON DELETE RESTRICT;
ALTER TABLE "PurchasePayment"
  ADD COLUMN IF NOT EXISTS "amountPaisa" bigint GENERATED ALWAYS AS (round(amount * 100)::bigint) STORED;

CREATE UNIQUE INDEX IF NOT EXISTS "PurchasePayment_vendor_allocation_key" ON "PurchasePayment"("vendorPaymentAllocationId") WHERE "vendorPaymentAllocationId" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "VendorPayment_canteen_date_idx" ON "VendorPayment"("canteenId","paymentDate" DESC);
CREATE INDEX IF NOT EXISTS "VendorPayment_supplier_idx" ON "VendorPayment"("supplierId");
CREATE INDEX IF NOT EXISTS "VendorPaymentAllocation_purchase_idx" ON "VendorPaymentAllocation"("purchaseId");

ALTER TABLE "IdempotencyRequest" ADD COLUMN IF NOT EXISTS "scopeKey" varchar(64) NOT NULL DEFAULT 'global';
ALTER TABLE "IdempotencyRequest" DROP CONSTRAINT IF EXISTS "IdempotencyRequest_pkey";
ALTER TABLE "IdempotencyRequest" ADD CONSTRAINT "IdempotencyRequest_pkey" PRIMARY KEY ("scopeKey",key);

UPDATE "User"
SET permissions=(SELECT ARRAY(SELECT DISTINCT unnest(COALESCE(permissions,'{}'::text[]) || ARRAY['vendor_payments.view','vendor_payments.create']::text[])))
WHERE role IN ('MASTER_ADMIN','ADMIN','CANTEEN_MANAGER');
