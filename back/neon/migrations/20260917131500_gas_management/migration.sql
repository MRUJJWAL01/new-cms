CREATE TABLE IF NOT EXISTS "GasMovement" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), "canteenId" uuid NOT NULL REFERENCES "Canteen"(id) ON DELETE RESTRICT,
  "movementDate" date NOT NULL, direction varchar(10) NOT NULL CHECK (direction IN ('INWARD','OUTWARD')),
  quantity decimal(14,4) NOT NULL CHECK (quantity > 0), unit varchar(20) NOT NULL CHECK (unit IN ('cylinder','pcs','kg')),
  rate decimal(14,2) NOT NULL DEFAULT 0 CHECK (rate >= 0), amount decimal(14,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  reference varchar(120), notes varchar(500), "createdById" uuid REFERENCES "User"(id) ON DELETE SET NULL,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(), "updatedAt" timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "GasMovement_canteen_date_idx" ON "GasMovement"("canteenId","movementDate");
