-- StockLedger is application append-only; it has no mutable timestamp.
ALTER TABLE "StockLedger" DROP COLUMN IF EXISTS "updatedAt";

-- Defense in depth: an inventory/ledger balance can never be negative.
ALTER TABLE "StockLedger"
  ADD CONSTRAINT "StockLedger_balanceAfter_nonnegative" CHECK ("balanceAfter" >= 0);
