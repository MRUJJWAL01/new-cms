# MongoDB → PostgreSQL migration summary

- User → User + RefreshToken (embedded refreshTokens normalized; raw refresh tokens are never stored).
- Category → Category.
- Food → Food with `categoryId` FK.
- Inventory → Inventory with unique `foodId`; StockLedger → append-only StockLedger.
- Order → Order + OrderItem (embedded items normalized; name/price/line-total snapshots retained).
- Payment → Payment with unique `orderId`.
- Invoice → Invoice + InvoiceItem (embedded items normalized; unique `orderId`).
- Supplier → Supplier; Purchase → Purchase + PurchaseItem (embedded items normalized).
- Staff → Staff.
- Notification → Notification with `recipientId` FK.
- Ingredient → Ingredient; IngredientBatch → IngredientBatch; IngredientLedger → IngredientLedger; Wastage → Wastage.
- Recipe → Recipe; RecipeIngredient → RecipeIngredient with unique `(recipeId, ingredientId)`.
- ProductionBatch → ProductionBatch + ProductionIngredientConsumption (embedded ingredient consumption normalized).

The existing `/api/v1` route prefixes are retained. A compatibility `_id` is included in primary API objects while UUID `id` is the PostgreSQL identity, reducing frontend breakage during Phase 1.

## Core relational model checkpoint
- `User` uses UUID PK, unique normalized lowercase email, password hash, existing roles/permissions/profile/status fields and timestamps.
- `Category` has unique name; `Food` has a restricted Category FK and `Decimal(12,2)` price.
- `Inventory.foodId` is unique (one row per Food), quantity/reorder level are `Decimal(14,3)`, and `lastUpdatedById` references User.
- `StockLedger.foodId` uses `ON DELETE RESTRICT` so stock history cannot disappear with Food deletion.
- Order, OrderItem, Payment, Invoice and InvoiceItem historical/financial FKs use `RESTRICT` (or nullable actor `SET NULL`) rather than cascade deletion.
- Added PostgreSQL checks enforcing lowercase User email and non-negative finished-food inventory/reorder levels at database level.

## Relational embedded-document conversion checkpoint
Mongo embedded business arrays are represented by real child tables: `OrderItem`, `PurchaseItem`, `InvoiceItem`, and `ProductionIngredientConsumption`. `RecipeIngredient` remains relational with a unique `(recipeId, ingredientId)` constraint. No Prisma `Json` field is used for these collections. `OrderItem.name/unitPrice/total` and `InvoiceItem.name/unitPrice/total` are snapshots captured from authoritative Food/Order data so later Food edits do not rewrite history. Child-row positive quantity/non-negative monetary constraints are enforced by PostgreSQL migration `20260915174500_relational_child_integrity`.

## Member MVP
- `/api/v1/members` continues to use `User`; no duplicate Member table was introduced.
- Added authenticated/admin `POST /api/v1/members` creation using bcrypt and lowercase unique email, matching the requested member-management MVP while retaining existing list/detail/update/delete routes.
- Member responses use the existing safe projection and never include `passwordHash`.
- Users referenced by `Order.memberId` are deactivated rather than physically deleted, preserving historical order/invoice relationships.
- Existing `q`, `role`, and `status` list filters are retained.

## Inventory + Order MVP hardening
- One `Inventory` row per Food remains enforced by `@unique(foodId)`.
- Manual adjustments now use PostgreSQL advisory + row locks and Prisma Decimal arithmetic; inventory update and StockLedger append happen in one transaction.
- `StockLedger` is application append-only and its mutable `updatedAt` column was removed; corrections are new ledger movements.
- DB constraints prevent negative inventory and negative ledger balances.
- Existing order lifecycle is preserved: finished-food stock is deducted once at order creation, not at confirmation.
- Order creation reads ACTIVE Food name/price from PostgreSQL, calculates item totals/subtotal/tax/discount/total server-side, locks inventory rows, rejects insufficient stock, writes ISSUE ledger rows, and creates the order/invoice atomically.
- Cancellation is only a valid transition from non-terminal states. It restores stock once and appends RETURN ledger entries; repeated CANCELLED requests are rejected by the transition state machine.

## PostgreSQL transactions & concurrency hardening
- Added `src/db/locks.js` as the single isolated location for parameterized PostgreSQL locking SQL.
- Inventory mutations use a transaction-scoped advisory lock keyed by `foodId` plus `SELECT ... FOR UPDATE`; the advisory lock covers the important first-row/upsert case where no Inventory row exists yet.
- Order cancellation locks the Order row before validating its current status, preventing two concurrent cancellation requests from restoring stock twice.
- Purchase cancellation locks the Purchase row before checking cancellation status, preventing duplicate stock reversal.
- Payment creation locks the Order row before checking/creating its one-per-order Payment; successful payment and Order paymentStatus remain in one Prisma transaction.
- Payment status mutation locks the Payment row before transition/update.
- Ingredient wastage and production consumption lock each IngredientBatch row before re-reading and deducting it.
- Raw SQL uses Prisma tagged-template parameters only; request values are never string-concatenated into SQL.

## Payment MVP checkpoint
- Preserved `/api/v1/payments` list/detail/create/status routes and methods CASH, UPI, CARD, WALLET, ONLINE.
- Preserved statuses PENDING, SUCCESS, FAILED, REFUNDED.
- Payment remains one-to-one with Order via PostgreSQL unique `Payment.orderId` plus a per-order row lock during creation.
- Client amount is validated against authoritative PostgreSQL `Order.total`; persisted `Payment.amount` always comes from the Order.
- SUCCESS updates Payment and Order (`paymentStatus=PAID`, `paidAt`) atomically in one Prisma transaction.
- Payment status updates lock both Payment and its Order before synchronization and revalidate the stored payment amount against Order.total.
- Manual `transactionId` is preserved; no gateway/provider integration was added.

## Invoice MVP hardening
- Existing authenticated GET `/api/v1/invoices`, `/api/v1/invoices/:id`, and `/api/v1/invoices/order/:orderId` contracts remain unchanged.
- Invoice issuance remains part of order creation, matching the existing backend workflow; no PDF feature was added.
- Invoice creation is now centralized in `src/services/invoiceService.js` and reads totals/items back from the persisted Order/OrderItem rows. Request totals are never accepted as invoice authority.
- InvoiceItem stores immutable `name`, `quantity`, `unitPrice`, and `total` snapshots plus the Food FK.
- `Invoice.invoiceNo` and `Invoice.orderId` are database-unique. Human-readable invoice numbers use PostgreSQL `business_number_seq`, so concurrent requests cannot receive the same sequence value.

## Purchase + Supplier MVP checkpoint
- Existing `/api/v1/suppliers` and `/api/v1/purchases` contracts remain mounted unchanged.
- `Purchase.items[]` is relational `PurchaseItem`; no JSON/embedded purchase collection is used.
- Purchase item totals, subtotal and total are recalculated server-side with Prisma Decimal. Frontend item totals/subtotal/total are ignored.
- Receiving a purchase updates finished-food Inventory and appends `PURCHASE` StockLedger rows in the same Prisma transaction.
- Inventory is serialized per food using transaction-scoped PostgreSQL advisory locking plus `FOR UPDATE`, including the first-row creation case.
- Cancellation locks the Purchase row, rejects repeated cancellation, verifies stock can be reversed, updates Inventory and appends `RETURN` ledger rows atomically.
- Supplier deletion deactivates suppliers referenced by purchases; historical purchases are protected by `ON DELETE RESTRICT`.
- PostgreSQL check constraints now enforce non-negative purchase money and `total = subtotal + tax`.

## Ingredient / Recipe / Production Phase
- Migrated/retained Ingredient, IngredientBatch, IngredientLedger, Wastage, Recipe, RecipeIngredient, ProductionBatch and ProductionIngredientConsumption as PostgreSQL/Prisma relations.
- Restored the original order recipe-consumption behavior through `src/utils/recipeConsumption.js`: an active recipe consumes ingredient batches; foods without an active recipe fall back to finished-food Inventory.
- Order recipe consumption and cancellation reversal run inside the existing Order Prisma transaction and lock IngredientBatch rows before mutation.
- FEFO is explicit (`expiryDate ASC NULLS LAST`) with FIFO (`receivedAt ASC`) as tie-breaker for ingredient wastage, order recipe consumption and production.
- Production consumption remains transactional and is stored in relational `ProductionIngredientConsumption` rows, not JSON.
- Existing unit conversion utility is reused; units remain g/kg/ml/l/pcs and recipe/production yield units remain portion/pcs/kg/l.
- Added PostgreSQL CHECK constraints for non-negative ingredient/batch costs/stock and positive recipe/production quantities.
- No production planning, recipe version-history subsystem, forecasting, scheduling or manufacturing-planning features were added.

## Reports MVP
- Preserved `/api/v1/reports/dashboard`, `/sales`, `/top-foods`, and `/inventory`.
- Replaced Mongo aggregation behavior with Prisma counts/aggregates and parameterized PostgreSQL aggregate/group queries.
- Dashboard returns order/completed/cancelled counts, active foods, active members, low-stock count, revenue, and purchase total for the selected range.
- Sales is grouped by UTC calendar day in PostgreSQL; top foods is grouped from relational `OrderItem` snapshots.
- Inventory valuation, total units, and low-stock classification are calculated by PostgreSQL rather than Node.js.
- Invalid/reversed report date ranges now return a safe 400 error.

## Notifications + Food Cost MVP
- Notification CRUD remains scoped to the authenticated `recipientId`; users cannot mark another user's notification as read.
- Notification -> User is a PostgreSQL foreign key with `ON DELETE RESTRICT`, and an index on `(recipientId, readAt)` supports unread counts.
- Restored the original `Notifications marked as read` response message for API compatibility.
- Food-cost reporting reads authoritative relational Food -> Recipe -> RecipeIngredient -> Ingredient data only.
- Food-cost arithmetic now stays in `Prisma.Decimal` through ingredient cost, margin, and percentage calculations, converting to numbers only at the existing JSON response boundary.
- No new notification delivery channels or costing/forecasting features were added.

## API compatibility hardening
- `/api/v1` route mounts remain unchanged.
- Prisma `include`/`select` relations replace Mongoose `populate()`.
- UUID `id` is authoritative. `legacy()` now recursively adds `_id: id` to returned Prisma entities and nested relations, preserving Phase-1 compatibility with frontend code that previously consumed populated Mongoose `_id` fields.
- Existing request property names, enum values, and response envelopes are retained; no broad API rename was introduced.

## Money and serialization
- Centralized authoritative monetary Decimal creation/arithmetic in `src/utils/money.js`.
- Order, Purchase, Payment and Food Cost calculations now share the same Decimal helper instead of defining independent conversion logic.
- Prisma Decimal values are converted to plain JSON numbers only at the existing API serialization boundary, preserving the frontend's numeric response contract.
- Database writes/calculations remain Decimal-safe; no `parseFloat`/binary floating-point arithmetic is used for authoritative stored financial totals.

## Validation and error handling
- Existing `express-validator`, `validate`, `ApiError`, `asyncHandler`, and global error middleware remain the single validation/error stack.
- Route identifier validation uses UUID validation (`isUUID`) instead of Mongo ObjectId validation.
- Global error handling maps common Prisma constraint/not-found/invalid-data codes to safe 4xx responses while preserving `{ success, message, details?, requestId }`.
- Unexpected 5xx responses never include `err.details`, stack traces, SQL, Prisma internals, or database credentials.
- Database URLs are redacted from logged error messages as a defense-in-depth measure.

## Security hardening checkpoint
- Preserved Helmet, configured credentialed CORS, API/auth rate limiting, HPP, compression, 1 MB JSON/urlencoded limits, cookie-parser, JWT Bearer authentication, role/permission middleware, request IDs and Pino HTTP logging.
- Mongo-specific `express-mongo-sanitize` remains removed from dependencies/runtime.
- Central Pino redaction now covers Authorization/Cookie headers, password/passwordHash, access/refresh/token fields, and DATABASE_URL/databaseUrl including nested objects.
- PostgreSQL locking SQL remains isolated in `src/db/locks.js` and uses Prisma tagged-template parameterization only; no unsafe/raw string concatenation is used.
- Authentication/authorization was not weakened for the demo.

## Database constraints phase
PostgreSQL/Prisma uniqueness and FK deletion behavior audited. Financial/history relations use RESTRICT/SET NULL rather than cascade. RecipeIngredient -> Recipe was hardened from CASCADE to RESTRICT. Added static constraint regression tests.

## Business number generation
- Centralized generated Order, Payment, Invoice and Purchase numbers in `src/utils/businessNumber.js`.
- Uses PostgreSQL `business_number_seq`; `nextval()` is atomic under concurrency and table UNIQUE constraints remain the final authority.
- Production now supports the same generated human-readable numbering (`PRD-YYYYMMDD-N`) when `batchNo` is omitted, while preserving caller-supplied `batchNo` for API compatibility.
- No timestamp/random-only uniqueness is used for generated business numbers.


## Demo seed hardening

- Preserved both `npm run seed` and `npm run db:seed`.
- Prisma seed is explicitly blocked in production.
- Demo admin/member passwords are bcrypt-hashed and reruns update the hash from `SEED_ADMIN_PASSWORD`.
- Categories use unique-name upserts; inventory uses the one-row-per-food unique key; ingredients and recipe lines use their database unique keys.
- Seeds six foods with prices/inventory and a minimal authoritative Poha recipe/ingredient dataset for the existing food-cost screen.
- Seed credentials are documented as development/demo only.

## Environment configuration hardening
- PostgreSQL `DATABASE_URL`, `JWT_ACCESS_SECRET`, and `JWT_REFRESH_SECRET` are required in every environment; insecure development JWT fallbacks were removed.
- Startup fails immediately with a readable configuration error before the server connects/listens when required settings are missing.
- `DATABASE_URL` is checked as a PostgreSQL URL; `PORT`, `BCRYPT_ROUNDS`, and cookie SameSite settings receive basic configuration validation.
- `.env.example` documents PostgreSQL/JWT/CORS/bcrypt/cookie settings and contains no `MONGO_URI`.

## Neon test DB + invoice approval + units
- Added non-breaking invoice approval state: PENDING / APPROVED / REJECTED while retaining ISSUED / VOID.
- Added admin/master-admin approve and reject endpoints under the existing `/api/v1/invoices` prefix.
- Added approver audit fields and FK; financial invoice deletion semantics remain RESTRICT.
- Expanded ingredient units with `mg` and `dozen`; conversions support mg/g/kg, ml/l and pcs/dozen.
- Neon credentials are intentionally not committed into `.env.example` or source. Use the test connection string as `DATABASE_URL` locally/deployment-side.

## Database setup and migrations
- Confirmed PostgreSQL Prisma schema and committed initial migration history.
- Added `db:status` and a development convenience `db:setup` while preserving dev/start/test and existing Prisma scripts.
- Added `DATABASE_SETUP.md` with empty local PostgreSQL and Neon deployment instructions.
- The API does not create tables at runtime; schema changes are applied through committed Prisma migrations.
- Removed the local `.env` from the distributable checkpoint; `.env.example` contains placeholders only.

## Phase: MVP PostgreSQL integration tests
- Added `test/core-workflow.test.js` covering category/food creation, order creation, authoritative server-side Food.price calculation, insufficient-stock rollback/non-negative inventory, successful manual payment -> PAID, duplicate payment rejection, and invoice retrieval.
- Added `test/inventory-concurrency.test.js`: two simultaneous orders compete for one final stock unit; PostgreSQL transaction/advisory-row locking must allow exactly one and reject the other without negative stock.
- Existing auth integration tests continue to cover successful/invalid login and protected access without a token.
- Tests use Prisma/PostgreSQL directly for deterministic setup/cleanup and exercise HTTP endpoints for the business workflow. They require a migrated disposable PostgreSQL test database.

## Health and readiness
- Preserved `/health` as process liveness without a database dependency.
- Preserved `/ready` and made it a lightweight PostgreSQL readiness probe using Prisma `SELECT 1`.
- Readiness responses expose only `ready` / `not-ready`; no host, database name, credentials, SQL, or Prisma details are returned.
- Database failures are logged server-side through the existing redacted Pino request logger and return HTTP 503.

## Phase 1 scope guard

The PostgreSQL MVP remains a single Express/Prisma application. Out-of-scope infrastructure and product features are explicitly documented in `PHASE1_SCOPE.md`; no Redis, queues, Kafka/RabbitMQ, GraphQL, WebSockets, multi-tenancy, real gateway/Pine Labs, messaging, PDF generation, advanced accounting/forecasting, distributed locks, CQRS or event-sourcing dependencies were introduced. A static regression test protects the dependency boundary.

## MVP demo acceptance gate
- Expanded `test/core-workflow.test.js` to cover `/auth/me`, member visibility, inventory adjustment/listing through APIs, full basic order status progression, invoice approval, and dashboard/sales reflection in addition to authoritative pricing, stock safety, payment and invoice retrieval.
- Added `MVP_DEMO_FLOW.md` with the exact release/demo sequence.
- Fixed Linux case-sensitive import in `reportController.js` (`apiError.js`) discovered while tracing the end-to-end report path.
