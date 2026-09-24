# Supplier Configuration

Suppliers are now a global master list instead of being visible only inside one selected canteen. The `SupplierCanteen` table stores one row per supplier and canteen pair as configuration metadata. The legacy `Supplier.canteenId` column remains for compatibility with existing purchase records and old response shapes, but supplier dropdowns show the global active supplier list.

Run `npm run db:migrate` from `new-cms/back` before deploying this backend. The migration keeps existing suppliers and backfills one assignment from the old `Supplier.canteenId` value.

Supplier creation does not require selecting canteens. Canteen managers see the same supplier master list from every assigned canteen, so switching the canteen selector or creating a new canteen does not hide suppliers. Purchase and ingredient screens continue calling `GET /suppliers?status=ACTIVE`; the backend returns global active suppliers while purchases and stock records remain scoped to the selected canteen.

Supplier onboarding validation checks required contact name and mobile, optional email, address length, pincode format, status, GSTIN format, GSTIN checksum, and whether the GSTIN state code matches the selected address state. The app does not call an official GST registration API, so the UI still asks admins to confirm legal name and registered address in the GST portal.
