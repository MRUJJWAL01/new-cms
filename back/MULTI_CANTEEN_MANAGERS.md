# Multi-canteen managers

Admins may create managers without a canteen assignment. Existing managers with assignments select one or more active canteens when replacing assignments. One canteen retains one manager. Existing UserCanteen rows and their unique (userId, canteenId) constraint support this without a migration.

Send canteenIds as an array to replace the complete assignment set; omit it on update to preserve assignments. Legacy canteenId remains supported as a single assignment. Supplying both, duplicates, empty lists on update, inactive canteens or another manager\'s canteen is rejected. Responses add canteens and canteenIds while retaining the legacy canteen field.

Manager and canteen assignment mutations use a shared transaction-scoped advisory lock. UserCanteen access rows and Canteen.managerUserId update in the same transaction. Canteen-side assignment preserves other canteens. No password reset or email is triggered by assignment edits.

Managers choose their active canteen in the header. Every operational request checks current assignments, active status and the selected canteen; removed access is denied on the next request. Multi-assigned managers must select a canteen; all-canteen reports remain admin-only. Existing endpoint authorization and idempotency middleware remain in place.

Deploy backend and frontend together. No schema migration or reassignment of existing users is needed. Verification covered assignment replacement, conflicts, legacy requests and cross-canteen denial with mocked database calls, plus frontend lint/build. No live assignments were changed.

## Canteen draft and manager creation

Canteen creation selects an existing active manager, including managers assigned elsewhere, or Not assigned. Create new manager opens Staff & Managers and keeps the canteen draft in sessionStorage scoped to the admin ID. Only allowlisted canteen fields are stored; passwords are excluded. Creation returns with the new manager selected; cancellation retains the previous selection. Failed canteen saves retain the draft. Successful creation and session logout clear it.

Manager creation accepts omitted canteenIds or an empty array. Assignment updates retain their existing behavior. Unassigned managers have no operational access. Onboarding is sent on user creation; assigning an existing manager sends no email.

Validation includes required trimmed fields, database-compatible length limits, optional Indian mobiles (+91 or ten digits starting 6?9), optional six-digit pincodes starting 1?9, real calendar dates and allowed statuses. Pincode lookups ignore superseded responses and preserve manual city/state edits. Staff requests now use the existing idempotency mechanism.

Run isolated checks from the repository root: `node new-cms/back/tests/admin-forms.mjs`. Checks block database and network access. Frontend build: `cd frontend; npm run build`. No migration is required.
