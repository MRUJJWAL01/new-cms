-- Part 7: operational sales are daily consolidated category data.
-- Legacy Order/Payment/Invoice tables are deliberately retained for historical compatibility.
CREATE TABLE "DailySale" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "canteenId" uuid NOT NULL REFERENCES "Canteen"(id) ON DELETE RESTRICT,
  "saleDate" date NOT NULL,
  notes varchar(500),
  "createdById" uuid REFERENCES "User"(id) ON DELETE SET NULL,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  "updatedAt" timestamptz(3) NOT NULL DEFAULT now(),
  UNIQUE ("canteenId", "saleDate")
);
CREATE TABLE "DailySaleEntry" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "dailySaleId" uuid NOT NULL REFERENCES "DailySale"(id) ON DELETE CASCADE,
  "canteenId" uuid NOT NULL REFERENCES "Canteen"(id) ON DELETE RESTRICT,
  channel varchar(30) NOT NULL CHECK (channel IN ('CASH','BILL_TO_COMPANY')),
  category varchar(80) NOT NULL,
  amount decimal(14,2) NOT NULL CHECK (amount >= 0),
  quantity decimal(14,3) CHECK (quantity IS NULL OR quantity >= 0),
  rate decimal(14,2) CHECK (rate IS NULL OR rate >= 0),
  notes varchar(300),
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  "updatedAt" timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX "DailySale_canteen_date_idx" ON "DailySale"("canteenId","saleDate" DESC);
CREATE INDEX "DailySaleEntry_sale_idx" ON "DailySaleEntry"("dailySaleId");
