-- Parts 36, 47, 48: configurable neutral consumption buckets and multiple purchase payments.
CREATE TABLE IF NOT EXISTS "PurchasePayment" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "canteenId" uuid NOT NULL REFERENCES "Canteen"(id),
  "purchaseId" uuid NOT NULL REFERENCES "Purchase"(id) ON DELETE RESTRICT,
  mode varchar(40) NOT NULL CHECK (mode IN ('CASH','UPI','BANK_TRANSFER','CARD','OTHER')),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  reference varchar(120),
  "createdById" uuid REFERENCES "User"(id),
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "PurchasePayment_purchase_idx" ON "PurchasePayment"("purchaseId");
CREATE INDEX IF NOT EXISTS "PurchasePayment_canteen_idx" ON "PurchasePayment"("canteenId");
-- Safe historical backfill: only old records with a positive amountPaid become a payment allocation.
INSERT INTO "PurchasePayment"("canteenId","purchaseId",mode,amount,reference,"createdById","createdAt")
SELECT p."canteenId",p.id,
  CASE WHEN upper(replace(COALESCE(p."paymentMethod",''),' ','_')) IN ('CASH','UPI','BANK_TRANSFER','CARD') THEN upper(replace(p."paymentMethod",' ','_')) ELSE 'OTHER' END,
  p."amountPaid", CASE WHEN p."paymentMethod" IS NOT NULL THEN 'Migrated from historical payment method: '||p."paymentMethod" END,
  p."createdById",p."createdAt"
FROM "Purchase" p
WHERE COALESCE(p."amountPaid",0)>0
AND NOT EXISTS (SELECT 1 FROM "PurchasePayment" pp WHERE pp."purchaseId"=p.id);

CREATE TABLE IF NOT EXISTS "ConsumptionBucketLabel" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "canteenId" uuid NOT NULL REFERENCES "Canteen"(id),
  code varchar(1) NOT NULL CHECK (code IN ('A','B','C')),
  label varchar(80) NOT NULL,
  "updatedById" uuid REFERENCES "User"(id),
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  UNIQUE("canteenId",code)
);
INSERT INTO "ConsumptionBucketLabel"("canteenId",code,label)
SELECT c.id,v.code,v.label FROM "Canteen" c CROSS JOIN (VALUES ('A','A'),('B','B'),('C','C')) v(code,label)
ON CONFLICT ("canteenId",code) DO NOTHING;
