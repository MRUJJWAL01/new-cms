# August + September 2026 client workbook import

`src/data/client-workbook-seed.json` is extracted from both locked source workbooks. Run migrations first, then `node src/importClientWorkbooks.js` in an authorized environment.

The importer creates/reuses the dedicated `KF-HINDALCO-IMPORT` canteen and is source-key/idempotency guarded by `ClientImportRecord`. Explicit Sales, Expense/Day Book, Gas and confidently identified Stock Master data are imported. Workbook stock snapshots, Daily Purchase rows, supplier-specific purchase sheets, and Consumption A/B/C rows are preserved with source/date/payload when posting them directly would require inventing a missing UOM, batch, payment fact, or could double-post overlapping stock. This is deliberate: source information is retained for reconciliation without fabricating financial/stock movements.

September coupon rate/quantity is retained on Bill-to-Company Lunch/Extra Food sale entries. Consumption A/B/C is preserved neutrally. Original business dates are retained.
