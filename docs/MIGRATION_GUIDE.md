# KarkhanaFlow Security & Schema Migration Guide

## 1. Non-Destructive Enterprise Membership & Preference Migration

Script: `server/scripts/migrateEnterpriseSettingsAndMemberships.js`

This script safely performs two idempotent upgrades without deleting users, altering inventory balances, or dropping production indexes:

1. **Company Settings Backfill:** Fills missing `registeredAddress`, `billingSettings.gstRegistrationStatus`, default prefixes, and precision settings on `Company` documents when absent.
2. **Membership Access, Removal Status & Default Warehouse Migration:**
   - Infers `warehouseAccessMode` (`ALL` vs `SELECTED`) from existing `warehouseIds` if unset.
   - Transitions legacy `status: 'PENDING_REMOVAL'` into `status: 'ACTIVE'` + `removalRequest.status: 'PENDING'` while preserving `SUSPENDED` memberships strictly.
   - Migrates legacy `User.personalPreferences.defaultWarehouseId` to `Membership.preferences.defaultWarehouseId` **only** when the referenced warehouse belongs to that membership's `companyId`, is active and non-archived, and the member has permission to access that warehouse. Legacy `User` records are preserved intact.

### Running Dry-Run First (Required Before Apply)

```bash
cd server
node scripts/migrateEnterpriseSettingsAndMemberships.js
```

### Applying Migration

```bash
cd server
node scripts/migrateEnterpriseSettingsAndMemberships.js --apply
```

## 2. Database Index Notes

All company-owned models use compound company-scoped indexes (`{ company: 1, ... }`). Before applying any unique index updates in an older legacy deployment, run the existing index audit/dry-run utilities (`server/scripts/migrateCompanyIndexes.js`) first and never drop or force-merge duplicate business records automatically.

## 3. Rollback Instructions

If you need to roll back application changes safely without losing business data:

1. **Code Rollback:** Check out the prior verified commit on `main` (`git log -n 5` then redeploy or restart local servers).
2. **Database Compatibility:** New fields added on `Membership` (`preferences.defaultWarehouseId`, `removalRequest.status`, `removalRequest.reviewedBy`, `removalRequest.reviewedAt`), `User` (`tokenVersion`), and `TeamActivity` (`actorRole`, `resourceType`, `resourceId`, `requestId`) are additive and backward-compatible with earlier application code. No destructive schema drops are required.
3. **Browser Storage:** Because workspace selection moved from `localStorage.companyId` to tab-scoped `sessionStorage['kf:activeCompanyId']`, clearing browser `sessionStorage` or signing out and back in cleanly resets tab workspace state if rolling forward or back.
