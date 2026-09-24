ALTER TABLE "Supplier" ALTER COLUMN "canteenId" DROP NOT NULL;
ALTER TABLE "Supplier" ADD COLUMN city varchar(100), ADD COLUMN state varchar(100), ADD COLUMN pincode varchar(6);
CREATE TABLE "SupplierCanteen" (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "supplierId" uuid NOT NULL REFERENCES "Supplier"(id) ON DELETE CASCADE,
 "canteenId" uuid NOT NULL REFERENCES "Canteen"(id) ON DELETE CASCADE,
 UNIQUE ("supplierId","canteenId")
);
CREATE INDEX "SupplierCanteen_canteen_idx" ON "SupplierCanteen" ("canteenId");
INSERT INTO "SupplierCanteen" ("supplierId","canteenId") SELECT id,"canteenId" FROM "Supplier" WHERE "canteenId" IS NOT NULL ON CONFLICT DO NOTHING;
