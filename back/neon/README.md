# Neon PostgreSQL

The backend connects directly using `pg`. No generated ORM client is required.

- `migrations/`: ordered SQL schema migrations and database constraints.
- `migrate.js`: transactional migration runner with checksums and a database lock.
- `../src/db/models.json`: static table, column and relationship allowlist for the repository. This is code metadata; it is not stored in a database JSON column.

Set `DATABASE_URL` in `back/.env` to the connection string from your Neon dashboard. Keep `sslmode=require&channel_binding=require`. Pooled endpoints are supported, including interactive transactions and transaction-scoped advisory locks.

Run from `back`:

```sh
npm install
npm run db:status
npm run db:migrate
npm run db:seed
npm run dev
```

`db:setup` runs migrations and the existing demo seed. Use it only when demo accounts and data are wanted. The app does not run migrations or seed on startup.

Existing completed migration history is recognized when upgrading. Existing tables and data are retained. An untracked pre-existing schema is not automatically baselined; review it before applying the initial migration.

For new schema changes, add an ordered folder containing `migration.sql`, and update the static repository metadata if columns or relationships change. Never edit an applied migration. Use the Neon console for browsing data.

Neon connection documentation: https://neon.com/docs/connect/connection-pooling
