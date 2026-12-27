# Multi-Company & Warehouse Isolation Architecture

## 1. Shared-Database Logical Isolation

Every business document (`Product`, `Warehouse`, `Supplier`, `PurchaseOrder`, `Operation`, `Stock`, `StockLedger`, `StockLayer`, `Invoice`, `Audit`, `SerialUnit`, `StockLot`, `MediaAsset`, `TeamActivity`, `DocumentCounter`) references `company: ObjectId`.

- Requests run inside `tenantStorage` (`AsyncLocalStorage`) bound by `protect()` in `server/middleware/auth.middleware.js` (`tenantStorage.run(company._id, ...)`).
- `server/utils/tenantPlugin.js` applies automatic query, count, update, aggregate, and save/insertMany tenant filters whenever a `tenantStorage` store is active.
- Controllers explicitly validate company ownership (`company: req.company._id`) on single-document lookups (`findOne({ _id, company })`) and return `404` when records belong to another company.

## 2. Company-Scoped Uniqueness Indexes

Independent companies can legitimately maintain identical business codes without conflict:

- `Product`: unique `{ company: 1, sku: 1 }`
- `Warehouse`: unique `{ company: 1, code: 1 }`
- `Supplier`: unique `{ company: 1, code: 1 }` (sparse/non-empty)
- `Invoice`: unique `{ company: 1, invoiceNumber: 1 }`
- `PurchaseOrder`: unique `{ company: 1, poNumber: 1 }`
- `SerialUnit`: unique `{ company: 1, serialNumberNormalized: 1 }`
- `StockLot`: unique `{ company: 1, product: 1, warehouse: 1, lotNumberNormalized: 1 }`
- `DocumentCounter` / `WarehouseCounter`: scoped per `company`
- `Membership`: unique `{ userId: 1, companyId: 1 }`

Global uniqueness remains enforced on `User.email`, `User.googleId`, and `Invitation.tokenHash`.

## 3. Warehouse Isolation Rules

Centralized in `server/middleware/auth.middleware.js` (`getWarehouseScope`, `assertWarehouseAccess`, `applyWarehouseFilter`, `checkWarehouseScope`) and warehouse list services:

- **`COMPANY_ADMIN`**: Full access to all warehouses within the active company.
- **`warehouseAccessMode: 'ALL'`**: Access to all warehouses within the active company.
- **`warehouseAccessMode: 'SELECTED'`**: Access strictly limited to `warehouseIds`.
- **`SELECTED` with empty `warehouseIds: []`**: **Zero warehouse access** (`{ $in: [] }`) across warehouses, fleet summaries, stock, ledger, valuation, aging, serials, lots, operations (`getOperations`), audits, purchase orders, and invoices.

## 4. Company-Specific Default Warehouse

- Stored per company on `Membership.preferences.defaultWarehouseId`.
- Changing default warehouse in Company A never affects Company B or C.
- Backend validates that the selected default belongs to `req.company._id`, is `isActive: true`, `isArchived !== true`, and is within `getWarehouseScope(req)`.
- When warehouse assignments are narrowed in `updateMember` or `updateMemberWarehouses`, any invalidated `preferences.defaultWarehouseId` is cleared automatically.

## 5. Invitations & Membership Lifecycle Separation

- Invitation acceptance (`POST /api/v1/companies/invitations/accept` and `POST /api/v1/auth/invite-login`) uses atomic `Invitation.findOneAndUpdate` so concurrent calls cannot consume the same single-use invite twice, rejects suspended memberships (`403 MEMBERSHIP_SUSPENDED`), preserves unrelated company memberships, and explicitly activates the invited company in the frontend workspace.
- Pending removal requests (`removalRequest.status: 'PENDING'`) leave `membership.status = 'ACTIVE'` until explicitly approved or rejected by `COMPANY_ADMIN`, distinct from `SUSPENDED`.
