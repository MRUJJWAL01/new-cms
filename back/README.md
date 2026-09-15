# Canteen ERP API — PostgreSQL Phase-1 MVP

This repository is the migrated continuation of the existing Node.js/Express backend. MongoDB/Mongoose has been removed and PostgreSQL is accessed through Neon PostgreSQL.

## Setup
1. Install Node.js 20+.
2. Create a Neon PostgreSQL database in the Neon console.
3. Copy `.env.example` to `.env` and set `DATABASE_URL` plus JWT secrets.
4. `npm install`
5. `npm run db:migrate`
6. `npm run db:seed` (optional demo data)
7. `npm run dev`

For the complete Neon procedure, see `DATABASE_SETUP.md`. `npm run db:setup` runs committed SQL migrations and the demo seed. The application does not create tables at runtime, and no client generation is needed.

Health: `GET /health`; readiness: `GET /ready`; API base: `/api/v1`.

Development seed login: `admin@canteen.local` with `SEED_ADMIN_PASSWORD` (example value `Admin@12345`). Never use seed credentials in production.

Stock is deducted at order creation, matching the pre-migration behavior. Cancellation restores stock exactly once because terminal status transitions prevent repeated cancellation. Order/inventory, purchase/inventory, ingredient movements, production consumption, and payment/order synchronization use PostgreSQL transactions. Row locks are isolated to small parameterized `SELECT ... FOR UPDATE` statements.

### Concurrency note
Inventory-changing workflows are executed inside Neon PostgreSQL transactions. PostgreSQL transaction-scoped locks are isolated in `src/db/locks.js`. Finished-food inventory uses an advisory lock per food plus row-level `FOR UPDATE` locking so concurrent requests cannot oversell or race while creating the first Inventory row. Order/purchase cancellation also locks the business row so reversal is applied at most once.

### Phase-1 manual payments
`POST /api/v1/payments` accepts an existing order UUID, the exact order amount, and one of `CASH`, `UPI`, `CARD`, `WALLET`, `ONLINE`. `status` defaults to `SUCCESS` for the demo/manual flow. The API validates the amount against the server-side Order total and stores the Order total as the payment amount. A successful payment marks the Order `PAID` and sets `paidAt` in the same database transaction. One Payment row is allowed per Order. `transactionId` can be supplied for a manual UPI/card reference. No external payment gateway is used in Phase 1.

### Invoice MVP
Invoices are issued from persisted Order/OrderItem data during order creation. Invoice numbers use a PostgreSQL sequence and invoice/order uniqueness is enforced by PostgreSQL. Existing invoice read endpoints are preserved; PDF generation is intentionally outside Phase 1.

### Ingredient / recipe / production Phase-1 behavior
Ingredient receiving, wastage, order recipe consumption and production consumption are transactional. Batch consumption uses FEFO (earliest expiry first, non-expiring batches last) and FIFO by received time. If an ordered food has an active recipe, its ingredients are consumed; otherwise the existing finished-food Inventory flow is used. Order cancellation reverses the ingredient ledger consumption within the same order transaction.

### Reports (Phase-1 MVP)
Authenticated `MASTER_ADMIN`, `ADMIN`, and `STAFF` users can use `/api/v1/reports/dashboard`, `/api/v1/reports/sales`, `/api/v1/reports/top-foods`, and `/api/v1/reports/inventory`. Dashboard/sales/top-foods accept optional `from` and `to` date query parameters. Reporting uses PostgreSQL aggregation/grouping; it intentionally does not add BI/warehouse infrastructure.

### Notifications and food cost
Notifications remain associated with their recipient User through a PostgreSQL foreign key and the existing `/api/v1/notifications` endpoints are preserved. Food-cost reporting uses the relational recipe/ingredient data in PostgreSQL and Decimal-safe calculations; no forecasting or advanced costing features are part of Phase 1.

### Money serialization
Financial values are stored/calculated with decimal.js. `src/utils/money.js` is the shared calculation boundary and `src/db/serialize.js` converts Decimal values to normal JSON numbers only when building API responses, preserving the existing frontend contract.

### Validation and database errors
The API continues to use `express-validator` plus the existing validation middleware and `ApiError`. PostgreSQL UUID route/body identifiers are validated with `isUUID()`. Neon PostgreSQL unique, foreign-key and record-not-found errors are converted by the global error handler into safe API responses; production-style 5xx responses do not expose stack traces, query details or database credentials.

### Security notes
The PostgreSQL build retains Helmet, CORS, API/auth rate limits, HPP, request-size limits, cookie parsing, JWT Bearer auth, role/permission checks, request IDs and Pino logging. Mongo-only sanitization is removed. Pino centrally redacts auth cookies/tokens, passwords and database URLs. The small amount of raw PostgreSQL SQL used for row/advisory locking is isolated in `src/db/locks.js` and uses Neon PostgreSQL parameterized tagged templates only.

### Database integrity
Important business uniqueness is enforced in PostgreSQL/Neon PostgreSQL. Historical financial/ledger relationships use restrictive deletion semantics; authentication refresh tokens remain intentionally cascade-deletable with their user.

### Business numbers
Order/payment/invoice/purchase numbers are generated from the PostgreSQL `business_number_seq` (`ORD-`, `PAY-`, `INV-`, `PUR-`). Production accepts the existing `batchNo`; if omitted it generates a `PRD-` number from the same concurrency-safe sequence. Database UNIQUE constraints are authoritative.


## Demo seed data

Run `npm run seed` (or `npm run db:seed`) only in development/test after applying PostgreSQL migrations. The seed is blocked when `NODE_ENV=production`. It upserts a development master admin (`admin@canteen.local`), a demo member (`member@canteen.local`), Breakfast/Lunch/Snacks/Beverages categories, several foods and inventory rows, plus a small Poha ingredient/recipe dataset for food-cost demos. Passwords are bcrypt-hashed and come from `SEED_ADMIN_PASSWORD` (the `.env.example` value is development-only). Rerunning the seed refreshes the known demo records instead of intentionally creating duplicates. Never use these credentials as production defaults.

### Required environment
The API will not start unless `DATABASE_URL`, `JWT_ACCESS_SECRET`, and `JWT_REFRESH_SECRET` are configured. Copy `.env.example` to `.env` for local development and replace the example JWT values with development secrets. The example values are not production defaults.

### Invoice approval (Phase 1)
New invoices default to `approvalStatus: PENDING`. MASTER_ADMIN/ADMIN can call `POST /api/v1/invoices/:id/approve` or `POST /api/v1/invoices/:id/reject` (`{ "reason": "..." }`). Existing invoice `status` (`ISSUED`/`VOID`) remains unchanged for compatibility.

### Ingredient units
Supported ingredient units: `mg`, `g`, `kg`, `ml`, `l`, `pcs`, `dozen`. Each ingredient keeps its own `baseUnit`; receipt/recipe/wastage quantities are converted to that ingredient's authoritative base unit.

### MVP integration tests
Run migrations against a disposable PostgreSQL database, set `DATABASE_URL` plus the required JWT secrets, then run `npm test`. High-value tests cover authentication and the core category -> food -> inventory -> order -> payment -> invoice workflow, including a PostgreSQL concurrency stock test. Do not point destructive integration tests at production data.

### Health checks
`GET /health` is a liveness probe for the API process and does not require PostgreSQL. `GET /ready` is the readiness probe; it performs a lightweight PostgreSQL `SELECT 1` through Neon PostgreSQL and returns HTTP 503 while the database is unavailable. These endpoints intentionally do not expose database host/name/credentials or Neon PostgreSQL/SQL details.

## Phase 1 scope

This build intentionally avoids infrastructure/product expansion such as microservices, Redis/queues, GraphQL/WebSockets, multi-tenancy, real payment gateways/Pine Labs, messaging integrations, PDF generation and advanced accounting/forecasting. See `PHASE1_SCOPE.md` for the explicit scope guard and extension guidance.
