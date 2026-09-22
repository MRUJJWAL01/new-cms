# Daily sales: multiple rates and payment modes

Each category supports multiple rows with Rate, Qty, calculated Amount and Payment Mode.
Cash, BTC (Bill to Company), and STC (Monthly Payment) have separate totals.
STC contributes to sales but is not classified as cash collected. No collection or settlement workflow is added.

## Deployment

This change requires a coordinated database, backend and frontend release. Do not deploy only one part.
Pause daily-sales writes and take a database backup before changing the monetary unit.

From new-cms/back, inspect pending migrations with npm run db:status, then apply the reviewed migrations with npm run db:migrate.
The migration 20260922130000_daily_sales_payment_rows converts existing DailySaleEntry amount/rate from rupees to integer paisa exactly once, permits STC, and adds a row position.
No existing sale or entry is deleted. The migration runner tracks its checksum; do not run the SQL manually a second time.

Deploy the updated backend and frontend together, then reload open browser tabs before resuming entry.
Old clients missing moneyUnit: PAISA receive 409 on sales writes to prevent rupees being stored as paisa.
Do not roll back to the previous application against the converted database without restoring a compatible database backup.

## API contract

Existing daily-sales endpoints, authorization, canteen scoping and idempotency middleware remain in use.
The request includes saleDate, notes, moneyUnit: PAISA and entries.
Each new entry includes category, paymentMode (CASH, BTC or STC), rate (integer paisa), quantity (up to three decimal places), and amount (integer paisa).
Amount is calculated and validated by the backend, rounding rate times quantity to the nearest paisa.
For example, rate 2500 and quantity 2 produce amount 5000: INR 25 times 2 = INR 50.
Repeated categories and repeated payment modes are allowed as separate rows.
The response keeps entries and category totals, adds per-category rows, STC totals and moneyUnit.
Historical amount-only rows retain null rate/quantity; editing other rows does not invent a historical quantity.

Daily-sales totals/rates/amounts in the register and reports are paisa. Sales-derived netPosition/netCashPosition are also paisa.
Existing unrelated expense, purchase and consumption API fields retain their previous units; conversions at the report calculation/display boundary prevent mixing them with sales paisa.
The UI and Excel workbook display rupees. The Excel export includes separate Cash/BTC/STC totals, existing expense breakdowns, and a Sales Details sheet with every rate row.

## Verification

Validated multi-rate calculations, integer-paisa rounding, invalid inputs, historical amount-only rows, mocked controller create/edit round trips and in-memory Excel output.
The migration was checked on a temporary PostgreSQL table inside a rolled-back transaction.
No live application table was migrated during development. Existing contract/report tests and the frontend production build were checked.
