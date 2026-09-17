# Krishna Facility clean bootstrap

This build is intended to be applied to a clean PostgreSQL schema because historical migration files were corrected for a fresh, deterministic bootstrap.

1. Back up anything you need.
2. Reset only when intentionally discarding the current database:
   ```sql
   DROP SCHEMA public CASCADE;
   CREATE SCHEMA public;
   GRANT ALL ON SCHEMA public TO public;
   ```
3. Configure backend `.env` (do not commit it). For production, `NODE_ENV=production`; refresh cookies are forced to `Secure; SameSite=None` so a HTTPS frontend and HTTPS API on different sites can keep sessions across browser refreshes.
4. Configure SMTP for real onboarding/reset email: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_SECURE`, `APP_URL`.
5. Configure seed credentials with `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_MANAGER_EMAIL`, `SEED_MANAGER_PASSWORD`. The seeded manager is forced through first-login password change.
6. Run:
   ```bash
   npm run db:migrate
   npm run db:verify
   npm run db:seed
   npm run db:verify
   ```

`db:seed` creates one workbook canteen (`KF-HINDALCO-IMPORT`), one admin, one manager assignment, and imports the bundled August/September workbook extraction. Every extracted source row is preserved in `ClientImportRecord`; sales, expenses and gas are additionally mapped to operational tables because their meaning is unambiguous. Purchase/consumption source rows remain losslessly preserved rather than inventing missing supplier/stock facts or double-posting overlapping workbook sheets.

For a production bootstrap, seed remains guarded: set `ALLOW_PRODUCTION_SEED=true` only for the intentional initial seed run, then remove/disable it.
