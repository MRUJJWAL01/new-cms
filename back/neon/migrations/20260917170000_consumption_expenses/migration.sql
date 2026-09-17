ALTER TYPE "IngredientReferenceType" ADD VALUE IF NOT EXISTS 'CONSUMPTION';
CREATE TABLE IF NOT EXISTS "DailyConsumption" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "canteenId" uuid NOT NULL REFERENCES "Canteen"(id),
  "consumptionDate" date NOT NULL,
  "ingredientId" uuid NOT NULL REFERENCES "Ingredient"(id),
  rate numeric(14,4) NOT NULL DEFAULT 0 CHECK (rate >= 0),
  "aQty" numeric(14,4) NOT NULL DEFAULT 0 CHECK ("aQty" >= 0),
  "bQty" numeric(14,4) NOT NULL DEFAULT 0 CHECK ("bQty" >= 0),
  "cQty" numeric(14,4) NOT NULL DEFAULT 0 CHECK ("cQty" >= 0),
  notes text,
  status varchar(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','CANCELLED')),
  "createdById" uuid NOT NULL REFERENCES "User"(id),
  "updatedById" uuid REFERENCES "User"(id),
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("canteenId","consumptionDate","ingredientId")
);
CREATE INDEX IF NOT EXISTS "DailyConsumption_canteen_date_idx" ON "DailyConsumption"("canteenId","consumptionDate");

CREATE TABLE IF NOT EXISTS "ManualExpense" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "canteenId" uuid NOT NULL REFERENCES "Canteen"(id),
  "expenseDate" date NOT NULL,
  category varchar(120) NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  "paymentMode" varchar(50),
  reference varchar(120),
  notes text,
  "createdById" uuid NOT NULL REFERENCES "User"(id),
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "ManualExpense_canteen_date_idx" ON "ManualExpense"("canteenId","expenseDate");
