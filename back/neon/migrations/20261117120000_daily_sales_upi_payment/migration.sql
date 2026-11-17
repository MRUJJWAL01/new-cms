-- Allow UPI as a daily-sales payment channel.
ALTER TABLE "DailySaleEntry" DROP CONSTRAINT "DailySaleEntry_channel_check";
ALTER TABLE "DailySaleEntry"
  ADD CONSTRAINT "DailySaleEntry_channel_check"
  CHECK (channel IN ('CASH','UPI','BILL_TO_COMPANY','STC','OTHER'));
