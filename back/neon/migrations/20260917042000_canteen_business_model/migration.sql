-- Part 1 compatibility migration:
-- Upgrade the already-existing multi-canteen schema without recreating
-- Canteen or destroying existing operational data.

-- Existing production schema uses "canteenCode".
-- Final application uses "code". Rename in-place so IDs/FKs/data remain intact.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'Canteen'
      AND column_name = 'canteenCode'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'Canteen'
      AND column_name = 'code'
  ) THEN
    ALTER TABLE "Canteen" RENAME COLUMN "canteenCode" TO code;
  END IF;
END $$;

-- Add only genuinely new Canteen fields.
ALTER TABLE "Canteen"
  ADD COLUMN IF NOT EXISTS "siteName" varchar(160),
  ADD COLUMN IF NOT EXISTS city varchar(100),
  ADD COLUMN IF NOT EXISTS state varchar(100),
  ADD COLUMN IF NOT EXISTS pincode varchar(12),
  ADD COLUMN IF NOT EXISTS "managerUserId" uuid REFERENCES "User"(id) ON DELETE SET NULL;

-- Preserve existing company/site information.
UPDATE "Canteen"
SET "siteName" = COALESCE("siteName", location, "companyName")
WHERE "siteName" IS NULL;

-- New manager assignment relation.
CREATE TABLE IF NOT EXISTS "UserCanteen" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "userId" uuid NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
  "canteenId" uuid NOT NULL REFERENCES "Canteen"(id) ON DELETE CASCADE,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  UNIQUE ("userId", "canteenId")
);

-- Staff.canteenId already exists on installations upgraded through
-- 20260916183000. Add only for older installations where it does not.
ALTER TABLE "Staff"
  ADD COLUMN IF NOT EXISTS "canteenId" uuid REFERENCES "Canteen"(id) ON DELETE RESTRICT;

-- If an installation has users/staff but no canteen at all, create a
-- compatibility default. Do not create another Main Canteen when one exists.
INSERT INTO "Canteen" (name, code, "companyName", "siteName")
SELECT
  'Main Canteen',
  'MAIN',
  'Existing Client Site',
  'Main Site'
WHERE NOT EXISTS (SELECT 1 FROM "Canteen")
  AND (
    EXISTS (SELECT 1 FROM "Staff")
    OR EXISTS (SELECT 1 FROM "User")
  )
ON CONFLICT (code) DO NOTHING;

-- Backfill only genuinely unassigned staff.
-- Prefer the existing CAN-000001 canteen from the previous migration.
UPDATE "Staff"
SET "canteenId" = (
  SELECT id
  FROM "Canteen"
  ORDER BY
    CASE
      WHEN code = 'CAN-000001' THEN 0
      WHEN code = 'MAIN' THEN 1
      ELSE 2
    END,
    "createdAt"
  LIMIT 1
)
WHERE "canteenId" IS NULL;

-- Do NOT assign MASTER_ADMIN or legacy MEMBER users to a random canteen.
-- Only users already explicitly carrying a canteenId are migrated into
-- UserCanteen.
INSERT INTO "UserCanteen" ("userId", "canteenId")
SELECT id, "canteenId"
FROM "User"
WHERE "canteenId" IS NOT NULL
ON CONFLICT ("userId", "canteenId") DO NOTHING;

CREATE INDEX IF NOT EXISTS "Staff_canteenId_idx"
  ON "Staff"("canteenId");

CREATE INDEX IF NOT EXISTS "UserCanteen_canteenId_idx"
  ON "UserCanteen"("canteenId");