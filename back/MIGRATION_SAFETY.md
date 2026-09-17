# Production data migration safety

The project continues to use the existing ordered SQL migrations under `neon/migrations` and the `neon_migrations` checksum history. Prisma is not used.

## Rules for future schema changes

1. Never reset, recreate, truncate, or bulk-delete production data to apply a feature.
2. Add nullable columns/relationships first when historical rows need a backfill.
3. Backfill existing rows deterministically and idempotently (`WHERE ... IS NULL`, `ON CONFLICT`, or equivalent).
4. Verify the backfill before adding `NOT NULL`, unique, or other restrictive constraints.
5. Preserve historical business records; prefer status/cancellation/reversal migrations over destructive cleanup.
6. Never edit an already-applied migration. Add a new ordered migration instead; checksum mismatch protection intentionally rejects modified history.
7. Run `npm run db:status`, take the normal production backup/snapshot, run `npm run db:migrate`, then run `npm run db:verify`.

`db:verify` is read-only. It checks migration history, canteen backfills, foreign-key validity, duplicate user/canteen assignments, and normalized canteen-code integrity without modifying business records.
