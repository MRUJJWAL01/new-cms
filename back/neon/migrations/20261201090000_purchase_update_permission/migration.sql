-- Backfill the protected purchase-update permission for roles that already
-- manage purchase records. The DISTINCT unnest keeps this migration idempotent.
UPDATE "User"
SET permissions=(
  SELECT ARRAY(
    SELECT DISTINCT unnest(
      COALESCE(permissions,'{}'::text[]) || ARRAY['purchases.update']::text[]
    )
  )
)
WHERE role IN ('MASTER_ADMIN','ADMIN','CANTEEN_MANAGER');
