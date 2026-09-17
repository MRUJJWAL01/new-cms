CREATE TABLE IF NOT EXISTS "OperationalAuditLog" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), "canteenId" uuid REFERENCES "Canteen"(id),
  "entityType" varchar(60) NOT NULL, "entityId" uuid NOT NULL, action varchar(40) NOT NULL,
  reason varchar(500), "beforeData" jsonb, "afterData" jsonb, "createdById" uuid REFERENCES "User"(id),
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "OperationalAuditLog_entity_idx" ON "OperationalAuditLog"("canteenId","entityType","entityId","createdAt");
ALTER TABLE "ManualExpense" ADD COLUMN IF NOT EXISTS status varchar(20) NOT NULL DEFAULT 'ACTIVE', ADD COLUMN IF NOT EXISTS "updatedById" uuid REFERENCES "User"(id), ADD COLUMN IF NOT EXISTS "cancelledById" uuid REFERENCES "User"(id), ADD COLUMN IF NOT EXISTS "cancelledAt" timestamptz, ADD COLUMN IF NOT EXISTS "cancellationReason" varchar(500);
DO $$ BEGIN ALTER TABLE "ManualExpense" ADD CONSTRAINT "ManualExpense_status_check" CHECK (status IN ('ACTIVE','CANCELLED')); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS "ManualExpense_canteen_status_date_idx" ON "ManualExpense"("canteenId",status,"expenseDate");
