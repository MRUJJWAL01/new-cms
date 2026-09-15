# Phase-1 MVP demo acceptance flow

This is the release gate for the PostgreSQL/Neon PostgreSQL migration. Run it against a disposable migrated database.

## Setup

```bash
cp .env.example .env
# Set DATABASE_URL and non-default JWT secrets in .env
npm install
npm run db:migrate
npm run db:seed
npm test
npm start
```

`src/seed.js` prints/documented development-only credentials. Never reuse those credentials in production.

## API acceptance path

1. `POST /api/v1/auth/login` as the seeded admin.
2. `GET /api/v1/auth/me` and confirm the authenticated admin.
3. `GET/POST /api/v1/categories`.
4. `GET/POST /api/v1/foods`; food is tied to a category and PostgreSQL stores its authoritative price.
5. `GET /api/v1/members` and select a MEMBER.
6. `GET /api/v1/inventory`; use `POST /api/v1/inventory/adjust` to set/add stock.
7. `POST /api/v1/orders` with member + food IDs + quantities. Client-supplied item price/total is ignored; the server reads Food.price and calculates Decimal-safe totals.
8. Verify stock was deducted according to the existing recipe-first lifecycle. Finished-food inventory is deducted only when no active recipe is used. A transaction/row lock prevents stock from becoming negative.
9. Move the order through `CONFIRMED -> PREPARING -> READY -> COMPLETED` with `PATCH /api/v1/orders/:id/status`.
10. `POST /api/v1/payments` using `CASH`, `UPI`, or `CARD`, `status=SUCCESS`, and the exact order total. Verify Order.paymentStatus becomes `PAID`.
11. `GET /api/v1/invoices/order/:orderId`. Invoice is generated from persisted Order/OrderItem data. The optional Phase-1 approval extension is `POST /api/v1/invoices/:id/approve` for ADMIN/MASTER_ADMIN.
12. `GET /api/v1/reports/dashboard` and `/api/v1/reports/sales`; verify the order/revenue is reflected.

The automated `test/core-workflow.test.js` exercises this same core path, including authoritative pricing, insufficient-stock rollback, duplicate-payment prevention, invoice retrieval/approval, status transitions, and report reflection.
