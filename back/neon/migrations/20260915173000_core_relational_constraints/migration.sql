-- Core relational integrity rules that Prisma schema cannot fully express.
-- Emails are normalized in application code; this check prevents non-lowercase rows
-- from being introduced through scripts/manual SQL.
ALTER TABLE "User"
  ADD CONSTRAINT "User_email_lowercase_check" CHECK (email = lower(email));

-- Finished-food inventory and its reorder threshold must never be negative.
ALTER TABLE "Inventory"
  ADD CONSTRAINT "Inventory_quantity_nonnegative_check" CHECK (quantity >= 0),
  ADD CONSTRAINT "Inventory_reorderLevel_nonnegative_check" CHECK ("reorderLevel" >= 0);
