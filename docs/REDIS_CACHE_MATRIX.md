# KarkhanaFlow Endpoint Cache & Invalidation Matrix

## 1. Cached Read Endpoints

| Endpoint | Controller | Cache Group | Base TTL | Scope Dependencies | High-Cardinality Bypass |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET /api/v1/products` | `product.controller.js` | `PRODUCTS` | 180s | `companyId`, `role`, `category`, `status`, `trackingMode`, `parentProduct` | Skips when `search` is non-empty |
| `GET /api/v1/products/categories` | `product.controller.js` | `PRODUCT_CATEGORIES` | 900s | `companyId`, `role` | None |
| `GET /api/v1/products/:id` | `product.controller.js` | `PRODUCTS` | 300s | `companyId`, `productId`, `role` | None |
| `GET /api/v1/warehouses` | `warehouse.controller.js` | `WAREHOUSES` | 180s | `companyId`, `warehouseMode`, sorted `allowedWarehouseIds`, filters, pagination | Skips when `search` is non-empty |
| `GET /api/v1/warehouses/:id` | `warehouse.controller.js` | `WAREHOUSES` | 300s | `companyId`, `warehouseMode`, `allowedWarehouseIds`, `warehouseId` (controller `assertWarehouseAccess` checked inside loader) | None |
| `GET /api/v1/warehouses/:id/summary` | `warehouse.controller.js` | `WAREHOUSE_SUMMARIES` | 30s | `companyId`, `warehouseMode`, `allowedWarehouseIds`, `valuation.view` | None |
| `GET /api/v1/suppliers` | `supplier.controller.js` | `SUPPLIERS` | 180s | `companyId`, `role`, filters, pagination | Skips when `search` is non-empty |
| `GET /api/v1/suppliers/:id` | `supplier.controller.js` | `SUPPLIERS` | 300s | `companyId`, `supplierId` | None |
| `GET /api/v1/suppliers/:id/summary` | `supplier.controller.js` | `SUPPLIER_SUMMARIES` | 60s | `companyId`, `warehouseMode`, `allowedWarehouseIds` | None |
| `GET /api/v1/suppliers/:id/purchase-orders` | `supplier.controller.js` | `SUPPLIER_SUMMARIES` | 60s | `companyId`, `warehouseMode`, `allowedWarehouseIds` | None |
| `GET /api/v1/purchase-orders` | `purchaseOrder.controller.js` | `PURCHASE_ORDERS` | 60s | `companyId`, `warehouseMode`, `allowedWarehouseIds`, filters | Skips when `search` non-empty or `eligibleForReceipt=true` |
| `GET /api/v1/purchase-orders/:id` | `purchaseOrder.controller.js` | `PURCHASE_ORDERS` | 120s | `companyId`, `warehouseMode`, `allowedWarehouseIds` | `shouldCacheResult`: only caches `COMPLETED`/`CANCELLED`; bypasses active/editable POs |
| `GET /api/v1/inventory/stock` | `inventory.controller.js` | `INVENTORY` | 15s | `companyId`, `warehouseMode`, `allowedWarehouseIds`, filters | Skips when `search` is non-empty |
| `GET /api/v1/inventory/operations` | `inventory.controller.js` | `STOCK_OPERATIONS` | 30s | `companyId`, `warehouseMode`, `allowedWarehouseIds`, op view perms | Skips when `search` is non-empty |
| `GET /api/v1/inventory/aging` | `inventory.controller.js` | `STOCK_AGING` | 120s | `companyId`, `warehouseMode`, `allowedWarehouseIds`, filters | None |
| `GET /api/v1/inventory/valuation` | `inventory.controller.js` | `STOCK_VALUATION` | 60s | `companyId`, `warehouseMode`, `allowedWarehouseIds`, filters, `detailed` | Skips when `search` is non-empty |
| `GET /api/v1/inventory/lots` | `inventory.controller.js` | `LOTS` | 30s | `companyId`, `warehouseMode`, `allowedWarehouseIds`, filters | Skips when `search` is non-empty |
| `GET /api/v1/inventory/serials` | `inventory.controller.js` | `SERIALS` | 30s | `companyId`, `warehouseMode`, `allowedWarehouseIds`, filters | Skips when `search` is non-empty |
| `GET /api/v1/invoices` | `invoice.controller.js` | `INVOICES` | 30s | `companyId`, `warehouseMode`, `allowedWarehouseIds`, `payments.view`, filters | Skips when `search` is non-empty |
| `GET /api/v1/invoices/stats` | `invoice.controller.js` | `INVOICE_STATS` | 30s | `companyId`, `warehouseMode`, `allowedWarehouseIds`, `payments.view` | None |
| `GET /api/v1/invoices/payments/all` | `invoice.controller.js` | `PAYMENT_SUMMARIES` | 30s | `companyId`, `warehouseMode`, `allowedWarehouseIds`, filters | Skips when `search` is non-empty |
| `GET /api/v1/audits` | `audit.controller.js` | `AUDITS` | 60s | `companyId`, `role`, `warehouseMode`, `allowedWarehouseIds`, `status` | Strictly caches only closed `APPROVED`/`REJECTED` lists; active counts stay live |
| `GET /api/v1/companies/presets` | `company.controller.js` | `COMPANY_METADATA` | 1800s | Global static metadata | None |
| `GET /api/v1/companies/permissions-catalog` | `company.controller.js` | `COMPANY_METADATA` | 1800s | Global static metadata | None |

---

## 2. Explicitly Excluded (Always Authoritative MongoDB)

- Auth & membership resolution (`protect()`, `requireCompany()`, `/auth/me`, login/OTP/password routes)
- Next document/code previews (`/products/lookup`, `/products/:id/tracking-eligibility`, `/warehouses/next-code`, `/suppliers/next-code`)
- Live operational/transactional lookups (`GET /inventory/operations/:id`, `GET /inventory/lots/fefo-suggest`, `GET /inventory/serials/:serialNumber`, `GET /inventory/deliveries/:id/returnable`, `GET /purchase-orders?eligibleForReceipt=true`, active `PO` details)
- Authoritative accounting & PDF streams (`GET /invoices/:id`, `GET /invoices/reconciliation`, `GET /invoices/:id/pdf`, `GET /invoices/:id/payments/:paymentId/pdf`, `GET /inventory/valuation/pdf`)
- Active stock counts & audit evidence (`GET /audits` open counts, `GET /audits/:id`)
- Company security/member administration (`GET /companies/current`, `GET /companies/members`, `GET /companies/invitations`, `GET /companies/team-activity`)
- ImageKit binary streams, uploads, & signed private avatar tokens (`/uploads/*`, `/assets/*`, `profile/avatar`)

---

## 3. Mutation Dependency Invalidation Map

| Mutation Event | Triggered By | Cache Groups Invalidated |
| :--- | :--- | :--- |
| `PRODUCT_CHANGED` | Create / Update / Delete / Bulk Import product | `PRODUCTS`, `PRODUCT_CATEGORIES`, `INVENTORY`, `STOCK_VALUATION`, `DASHBOARD` |
| `WAREHOUSE_CHANGED` | Create / Update / Status / Archive / Restore / Bulk warehouse | `WAREHOUSES`, `WAREHOUSE_SUMMARIES`, `INVENTORY`, `STOCK_VALUATION`, `DASHBOARD` |
| `SUPPLIER_CHANGED` | Create / Update / Status / Archive / Restore / Delete supplier | `SUPPLIERS`, `SUPPLIER_SUMMARIES`, `PURCHASE_ORDERS`, `DASHBOARD` |
| `PO_CHANGED` | Create / Update / Approve / Cancel PO; PO receipt | `PURCHASE_ORDERS`, `SUPPLIERS`, `SUPPLIER_SUMMARIES`, `WAREHOUSES`, `WAREHOUSE_SUMMARIES`, `DASHBOARD` |
| `OPERATION_CREATED_OR_EDITED` | Draft op create/edit; Transfer/Adjustment approve/reject | `STOCK_OPERATIONS`, `WAREHOUSES`, `WAREHOUSE_SUMMARIES`, `DASHBOARD` |
| `STOCK_CHANGED` | Receipt / Delivery / Transfer / Adjustment / Return / PO Receipt / Invoice Stock Deduction commit | `INVENTORY`, `STOCK_OPERATIONS`, `STOCK_AGING`, `STOCK_VALUATION`, `LOTS`, `SERIALS`, `WAREHOUSES`, `WAREHOUSE_SUMMARIES`, `PRODUCTS`, `DASHBOARD` |
| `AUDIT_CHANGED` | Audit create / count / submit / recount / reject / approve | `AUDITS`, `WAREHOUSES`, `WAREHOUSE_SUMMARIES`, `STOCK_OPERATIONS`, `INVENTORY`, `STOCK_VALUATION`, `STOCK_AGING`, `DASHBOARD` |
| `INVOICE_CHANGED` | Create / Update / From-Delivery / Cancel invoice; Customer Return | `INVOICES`, `INVOICE_STATS`, `DASHBOARD` |
| `PAYMENT_CHANGED` | Record payment / Update cheque clearance / Immediate PAID invoice | `INVOICES`, `INVOICE_STATS`, `PAYMENT_SUMMARIES`, `DASHBOARD` |
| `COMPANY_CHANGED` | Settings update / Company logo or brand asset upload or remove | `COMPANY_METADATA`, `INVOICES`, `DASHBOARD` |
| `MEMBERSHIP_CHANGED` | Invite accept / Direct add / Role / Warehouse access / Suspend / Remove member | `COMPANY_METADATA`, `WAREHOUSES`, `WAREHOUSE_SUMMARIES`, `DASHBOARD` |
