-- Part 3: canteen-scoped contract management. Expiry is informational only.
CREATE TABLE IF NOT EXISTS "Contract" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "canteenId" uuid NOT NULL REFERENCES "Canteen"(id) ON DELETE RESTRICT,
  "contractNumber" varchar(60) NOT NULL,
  title varchar(160) NOT NULL,
  "startDate" date NOT NULL,
  "endDate" date NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'DRAFT',
  "contractValue" numeric(14,2),
  "billingType" varchar(60),
  "billingCycle" varchar(60),
  notes text,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  "updatedAt" timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT "Contract_dates_check" CHECK ("endDate" >= "startDate"),
  CONSTRAINT "Contract_status_check" CHECK (status IN ('DRAFT','ACTIVE','EXPIRED','TERMINATED','CANCELLED')),
  CONSTRAINT "Contract_value_check" CHECK ("contractValue" IS NULL OR "contractValue" >= 0),
  CONSTRAINT "Contract_canteen_number_key" UNIQUE ("canteenId", "contractNumber")
);
CREATE INDEX IF NOT EXISTS "Contract_canteenId_idx" ON "Contract"("canteenId");
CREATE INDEX IF NOT EXISTS "Contract_canteen_status_end_idx" ON "Contract"("canteenId", status, "endDate");
