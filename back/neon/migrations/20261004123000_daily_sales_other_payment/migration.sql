-- Allow the Other payment channel on every daily-sales row.
ALTER TABLE "DailySaleEntry" DROP CONSTRAINT "DailySaleEntry_channel_check";
ALTER TABLE "DailySaleEntry"
  ADD CONSTRAINT "DailySaleEntry_channel_check"
  CHECK (channel IN ('CASH','BILL_TO_COMPANY','STC','OTHER'));
