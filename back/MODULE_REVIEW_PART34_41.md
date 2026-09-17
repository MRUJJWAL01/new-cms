# Krishna Facility module review (Parts 34/41)

- A — Required/remain: Canteens, Contracts, Managers/Staff, Suppliers, Authentication/Account.
- B — Required/redesigned: Dashboard, Ingredients → Stock Master/Kitchen Stock, Purchases, Consumption, Gas, Daily Sales, Expenses, Stock Adjustments, Reports/Day Book/Daily Closing.
- C — Not in primary navigation: legacy Inventory/Stock Ledger screens (new reporting uses IngredientLedger/Kitchen Stock instead).
- D — Legacy/deferred compatibility only: Foods/Menu, Menu Categories, Members, item-wise Orders/KOT, customer Payments, individual Invoices, Recipes/Production. Their historical tables/backend dependencies are not destructively dropped in this migration pass.

The frontend no longer imports or routes to the D modules. Backend compatibility is retained so historical foreign keys/data are not destroyed. No new architecture or Prisma layer was introduced.
