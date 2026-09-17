-- Part 43: source-aware, rerunnable historical workbook import tracking.
CREATE TABLE IF NOT EXISTS "ClientImportRecord" (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), "canteenId" uuid NOT NULL REFERENCES "Canteen"(id),
 "sourceKey" varchar(240) NOT NULL, "sourceWorkbook" varchar(120) NOT NULL, "sourceSheet" varchar(120) NOT NULL,
 "businessDate" date, "recordType" varchar(60) NOT NULL, payload jsonb NOT NULL,
 status varchar(30) NOT NULL DEFAULT 'PRESERVED', "createdAt" timestamptz NOT NULL DEFAULT now(),
 UNIQUE("canteenId","sourceKey")
);
CREATE INDEX IF NOT EXISTS "ClientImportRecord_source_idx" ON "ClientImportRecord"("canteenId","recordType","businessDate");
