# Phase 1 Acceptance Status

## Verified in this checkpoint
- No application source imports Mongoose and no mandatory `MONGO_URI` remains.
- Prisma/PostgreSQL schema and committed migration chain are present.
- Relational child models exist for order, invoice, purchase and production children.
- PostgreSQL Decimal columns are used for money and stock quantities.
- Transaction/locking code and non-negative inventory constraints are present.
- Security middleware and PostgreSQL health/readiness implementation are present.
- `.env.example` is included and contains no real database password.
- JavaScript syntax validation passes.

## Runtime acceptance still required
Phase 1 must not be marked DONE until the following succeed against a clean PostgreSQL database:

```bash
npm install
cp .env.example .env
# edit .env with a disposable PostgreSQL/Neon DATABASE_URL and strong JWT secrets
npm run db:generate
npm run db:migrate
npm run db:seed
npm test
npm start
```

Then execute the documented MVP API flow: health/readiness, admin login, refresh/me/logout, category/food/member/inventory, order and status changes, successful manual payment, invoice retrieval/approval, and reports/dashboard.

The build environment used to produce this checkpoint could not complete `npm install` within the available timeout, so Prisma migration deployment, seed execution, backend startup and database-backed integration tests are not claimed as passed here.

## Latest checkpoint validation
A full `npm test` command was invoked on this packaged checkpoint. Node discovered 21 tests: 13 passed and 8 failed because runtime dependencies are not installed (`supertest`, `dotenv`, `pino`, `@prisma/client`). This is an environment/dependency gate, not a claimed successful integration run. JavaScript syntax validation for all `src/` and `test/` files passes.
