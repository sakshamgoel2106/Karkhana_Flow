# KarkhanaFlow RBAC Permission Reference

## 1. Authoritative Configuration

All business permissions live in `server/config/permissions.js` and are evaluated by `server/utils/permissionService.js` (`normalizeRole`, `getRolePermissions`, `getEffectivePermissions`, `hasPermission`, `hasAnyPermission`, `hasAllPermissions`, `resolveOperationPermission`) and enforced on Express routes via `server/middleware/permission.middleware.js` (`requirePermission`, `requireAnyPermission`, `requireAllPermissions`, `requireOperationPermission`).

The frontend reads `permissions[]` and `permissionCatalog` directly from `GET /api/v1/auth/me` and `GET /api/v1/companies/permissions-catalog` via `client/src/hooks/usePermissions.js`, `<Can />`, and `<PermissionRoute />`.

## 2. Normalized Roles

- **`COMPANY_ADMIN`** (legacy `ADMIN` normalizes here transparently)
- **`MANAGER`**
- **`WORKER`**
- Unknown roles and unknown permission keys are denied by default (`false`).

## 3. Permission Matrix Summary

| Module | `COMPANY_ADMIN` | `MANAGER` | `WORKER` |
| :--- | :--- | :--- | :--- |
| **Dashboard** | `dashboard.view` | `dashboard.view` | `dashboard.view` (no valuation call) |
| **Products** | `view`, `create`, `update`, `delete`, `export` | `view`, `create`, `update`, `export` | `view` |
| **Warehouses** | `view`, `create`, `update`, `archive`, `delete` | `view` (assigned scope) | `view` (assigned scope) |
| **Stock & Lookups** | `inventory.view` | `inventory.view` | `inventory.view` |
| **Suppliers** | `view`, `create`, `update`, `delete` | `view`, `create`, `update` | `view` |
| **Purchase Orders** | `view`, `create`, `update`, `approve`, `cancel` | `view`, `create`, `update`, `approve`, `cancel` | `view` |
| **Goods Receipts** | `view`, `create`, `update` | `view`, `create`, `update` | `view`, `create` |
| **Deliveries** | `view`, `create`, `update` | `view`, `create`, `update` | `view`, `create` |
| **Returns** | `view`, `create` | `view`, `create` | `view`, `create` |
| **Invoices** | `view`, `create`, `createFromDelivery`, `update`, `cancel`, `export` | `view`, `create`, `createFromDelivery`, `update`, `cancel`, `export` | `view` (sanitized), `createFromDelivery` |
| **Payments** | `view`, `create`, `updateClearance`, `export`, `reconcile` | `view`, `create`, `updateClearance`, `export`, `reconcile` | **Denied** (`payments[]` omitted on invoices) |
| **Transfers** | `view`, `create`, `approve`, `reject` | `view`, `create`, `approve`, `reject` | `view`, `create` |
| **Adjustments** | `view`, `request`, `approve`, `reject` | `view`, `request`, `approve`, `reject` | `view`, `request` (forced `PENDING` draft) |
| **Stock Counting** | `view`, `create`, `count`, `submit`, `approve`, `reject`, `recount` | `view`, `create`, `count`, `submit`, `approve`, `reject`, `recount` | `view`, `count`, `submit` |
| **Reports (`ledger`, `valuation`, `aging`)** | All `view` & `export` | All `view` & `export` | **Denied** |
| **Team & Access** | Full team control + `approveRemoval` + `suspend` | `view`, `requestRemoval` (workers only), `viewActivity` | **Denied** |
| **Company Settings & Logo** | `viewSettings`, `updateSettings`, `uploadLogo`, `removeLogo` | **Denied** | **Denied** |
| **Personal Profile** | `viewOwn`, `updateOwn`, `uploadAvatar`, `removeAvatar`, `changePassword` | Full own profile | Full own profile |
