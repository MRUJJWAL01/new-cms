# Supplier Configuration

Suppliers are now shared by assignment instead of being owned by a single canteen. The `SupplierCanteen` table stores one row per supplier and canteen pair. The legacy `Supplier.canteenId` column remains for compatibility with existing purchase records and old response shapes, but access control and supplier dropdowns use the assignment table.

Run `npm run db:migrate` from `new-cms/back` before deploying this backend. The migration keeps existing suppliers and backfills one assignment from the old `Supplier.canteenId` value.

Admin users can create or edit one supplier and select multiple active canteens. Canteen managers can only see suppliers assigned to their active canteen and cannot turn a local supplier into a shared supplier. Purchase and ingredient screens continue calling `GET /suppliers?status=ACTIVE`; the backend scope limits those results by the selected canteen.

Supplier onboarding validation checks required contact name and mobile, optional email, address length, pincode format, status, GSTIN format, GSTIN checksum, and whether the GSTIN state code matches the selected address state. The app does not call an official GST registration API, so the UI still asks admins to confirm legal name and registered address in the GST portal.
