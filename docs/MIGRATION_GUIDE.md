# KarkhanaFlow Security & Schema Migration Guide

## 1. Non-Destructive Enterprise Membership & Preference Migration

Script: [migrateEnterpriseSettingsAndMemberships.js](file:///e:/BIG%20PROJECTS/stock_sense/server/scripts/migrateEnterpriseSettingsAndMemberships.js)

This idempotent migration upgrades company settings and membership fields without deleting users, resetting balances, or auto-reactivating restricted accounts:

1. **Company Settings Backfill:** Fills missing `registeredAddress`, `billingSettings.gstRegistrationStatus`, default prefixes, and formatting defaults on `Company` documents when absent.
2. **Legacy `PENDING_REMOVAL` & `SUSPENDED` Preservation:**
   - **Never automatically reactivates** `SUSPENDED` or legacy `PENDING_REMOVAL` memberships.
   - Ensures legacy `PENDING_REMOVAL` records carry `removalRequest.status = 'PENDING'` and lists them in `report.memberships.legacyPendingReview` for explicit administrator review.
   - Preserves `SUSPENDED` records (`report.memberships.suspendedPreserved`) and keeps all existing roles and warehouse assignments intact.
3. **Company-Specific Default Warehouse Migration:**
   - Copies `User.personalPreferences.defaultWarehouseId` to `Membership.preferences.defaultWarehouseId` **only** when the referenced warehouse belongs to that membership's `companyId`, is active (`isActive: true`), non-archived (`isArchived !== true`), and permitted under the member's warehouse scope.
   - Invalid or cross-company references are skipped safely and reported under `defaultWarehousesSkippedInvalid`.
   - Legacy `User` documents are never deleted.

### Running Dry-Run First (Required Before Apply)

```bash
cd server
node scripts/migrateEnterpriseSettingsAndMemberships.js
```

### Applying Migration (Only Against Target Environment After Backup)

```bash
cd server
node scripts/migrateEnterpriseSettingsAndMemberships.js --apply
```

The report outputs exact counts for `inspected`, `eligibleForSafeMigration`, `updated`, `unchanged`, `suspendedPreserved`, `legacyPendingReview`, `defaultWarehousesMigrated`, and `defaultWarehousesSkippedInvalid`.

## 2. Database Index Notes

All company-owned models use compound company-scoped indexes (`{ company: 1, ... }`). Never drop production unique indexes or silently merge duplicate records without first running `server/scripts/migrateCompanyIndexes.js` dry-run checks.

## 3. Rollback Instructions

1. **Application Rollback:** Switch/deploy the prior commit on `main`; do not drop database collections.
2. **Additive Schema Compatibility:** All additions (`Membership.preferences.defaultWarehouseId`, `Membership.removalRequest.{status,reviewedBy,reviewedAt}`, `User.tokenVersion`, `TeamActivity.{actorRole,resourceType,resourceId,requestId}`) are additive and backward-compatible.
3. **Browser Workspace Storage:** Per-tab selection uses `sessionStorage['kf:activeCompanyId']`; signing out clears tab workspace state cleanly.
