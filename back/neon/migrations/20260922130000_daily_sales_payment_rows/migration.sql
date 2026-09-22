-- Run through neon/migrate.js during a coordinated backend/frontend deployment.
-- Historical sales money was rupees. Daily-sales money is now integer paisa.
ALTER TABLE "DailySaleEntry" DROP CONSTRAINT "DailySaleEntry_channel_check";
ALTER TABLE "DailySaleEntry" ADD CONSTRAINT "DailySaleEntry_channel_check" CHECK (channel IN ('CASH','BILL_TO_COMPANY','STC'));
ALTER TABLE "DailySaleEntry" ALTER COLUMN amount TYPE numeric(16,0) USING round(amount*100),
  ALTER COLUMN rate TYPE numeric(16,0) USING round(rate*100);
ALTER TABLE "DailySaleEntry" ADD COLUMN position integer NOT NULL DEFAULT 0;
COMMENT ON COLUMN "DailySaleEntry".amount IS 'Amount in integer paisa';
COMMENT ON COLUMN "DailySaleEntry".rate IS 'Unit rate in integer paisa; NULL for historical amount-only entries';
