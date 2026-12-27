# KarkhanaFlow RBAC Manual Testing Guide & Checklist

This checklist verifies all Role-Based Access Control (RBAC), warehouse scoping, and multi-company switching behaviors manually across the KarkhanaFlow React UI and REST API.

---

## 1. Test Environment Setup

Create two isolated companies (do not run against production data):

| Company | Entity / User | Role | Warehouse Access Mode | Assigned Warehouses |
| :--- | :--- | :--- | :--- | :--- |
| **Company A** | `admin.a@test.com` | `COMPANY_ADMIN` | `ALL` | All warehouses in Company A |
| **Company A** | `manager.a@test.com` | `MANAGER` | `ALL` | All warehouses in Company A |
| **Company A** | `worker1.a@test.com` | `WORKER` | `SELECTED` | **Warehouse A** only |
| **Company A** | `worker2.a@test.com` | `WORKER` | `SELECTED` | **Warehouse B** only |
| **Company B** | `admin.a@test.com` (multi-company user) | `WORKER` (or `MANAGER`) | `ALL` | All warehouses in Company B |
| **Company B** | `admin.b@test.com` | `COMPANY_ADMIN` | `ALL` | All warehouses in Company B |

Ensure **Company A** contains:
- Warehouse A (`WH-A`) and Warehouse B (`WH-B`) with distinct stock balances, receipts, deliveries, invoices, and pending audits.
- An active supplier, a quantity-tracked product (100 units in WH-A, 50 units in WH-B), and a sample pending transfer / adjustment / audit.

---

## 2. Role & Warehouse Permission Verification Checklist

| # | Test Scenario | Required Role | Required Warehouse Assignment | Expected UI Behaviour | Expected Backend Behaviour | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | Login & `/auth/me` session hydration | Any active member | Any | Sidebar shows only permitted modules for active role | `GET /api/v1/auth/me` returns normalized `role`, authoritative `permissions[]`, and `permissionCatalog` | Matches role capability matrix | _Pending browser check_ | NOT TESTED |
| 2 | View Dashboard & telemetry | `COMPANY_ADMIN`, `MANAGER`, `WORKER` | `ALL` or `SELECTED` | Dashboard cards & charts load; Manager/Admin see financial valuation card, Worker does not | `GET /api/v1/inventory/stock` & `GET /api/v1/inventory/valuation` (403 for Worker, skipped in UI) | No 403 error banners on Worker dashboard | _Pending browser check_ | NOT TESTED |
| 3 | Product Creation & Bulk Import | `COMPANY_ADMIN`, `MANAGER` | Any | `+ New Product` & `Bulk Import` buttons hidden for Worker; visible & functional for Manager/Admin | `POST /api/v1/products` & `POST /api/v1/products/bulk` return `201` for Manager/Admin, `403 PERMISSION_DENIED` for Worker | Worker blocked with 403; Manager/Admin succeed | _Pending browser check_ | NOT TESTED |
| 4 | Product Permanent Deletion | `COMPANY_ADMIN` only | Any | Delete action visible only to Admin | `DELETE /api/v1/products/:id` returns `403` for Manager and Worker | Admin only | _Pending browser check_ | NOT TESTED |
| 5 | Warehouse Create / Edit / Archive | `COMPANY_ADMIN` only | `ALL` | Create / Edit / Activate / Archive buttons hidden for Manager & Worker; `/warehouses/new` renders Access Denied for non-Admin | `POST /api/v1/warehouses`, `PUT /api/v1/warehouses/:id`, `PATCH .../archive` return `403` for Manager & Worker | Admin only | _Pending browser check_ | NOT TESTED |
| 6 | Warehouse Listing & Assigned Access | `WORKER` (`worker1` -> WH-A) | `SELECTED` (`[WH-A]`) | Warehouses & filters list only WH-A; WH-B is absent | `GET /api/v1/warehouses` returns only WH-A; `GET /api/v1/warehouses/:whB` returns `403 WAREHOUSE_ACCESS_DENIED` | Strictly scoped to WH-A | _Pending browser check_ | NOT TESTED |
| 7 | Warehouse Empty Scope (`SELECTED` + `[]`) | `WORKER` | `SELECTED` (`[]`) | Operations, stock, audits, invoices show empty lists | `GET /api/v1/inventory/operations`, `GET /api/v1/warehouses`, `GET /api/v1/inventory/stock` return empty arrays; specific ID queries return `403` | Zero-leakage empty scope | _Pending browser check_ | NOT TESTED |
| 8 | Suppliers & Purchase Orders Creation | `COMPANY_ADMIN`, `MANAGER` | Any | Create/Edit/Approve buttons hidden for Worker; read-only view works | `POST /api/v1/suppliers`, `POST /api/v1/purchase-orders`, `POST .../approve` return `403` for Worker | Manager/Admin succeed; Worker read-only | _Pending browser check_ | NOT TESTED |
| 9 | Goods Receipt Confirmation | `COMPANY_ADMIN`, `MANAGER`, `WORKER` | Assigned WH | Worker can create & validate receipt for WH-A only | `POST /api/v1/inventory/operations` (`RECEIPT`) in WH-A succeeds; in WH-B returns `403` | Scoped to assigned warehouse | _Pending browser check_ | NOT TESTED |
| 10 | Delivery Creation & Generate Bill From Delivery | `COMPANY_ADMIN`, `MANAGER`, `WORKER` | Assigned WH | Worker sees `Deliveries` & `Generate Bill` on completed WH-A deliveries, NOT `+ New Invoice` | `POST /api/v1/invoices/from-delivery/:id` returns `201` for Worker; `POST /api/v1/invoices` returns `403` for Worker | Worker can bill delivered goods only | _Pending browser check_ | NOT TESTED |
| 11 | Invoice Financials, Edit, Cancel & Export | `COMPANY_ADMIN`, `MANAGER` | Assigned WH | Worker sees NO `Payments & Receipts` tab, NO payment ledger/amounts, NO Edit/Cancel/Pay/Export controls | `GET /api/v1/invoices` & `GET /api/v1/invoices/:id` strip `payments[]` & payment metadata for Worker; `POST /api/v1/invoices/:id/payments` & `PATCH .../status` (`CANCELLED`) return `403` for Worker | Payment privacy & edit protection enforced | _Pending browser check_ | NOT TESTED |
| 12 | Customer Return Recording | `COMPANY_ADMIN`, `MANAGER`, `WORKER` | Assigned WH | Return form works for deliveries belonging to assigned warehouse | `POST /api/v1/inventory/returns` succeeds in WH-A; returns `403` if delivery belonged to WH-B | Enforced | _Pending browser check_ | NOT TESTED |
| 13 | Transfer Creation vs Approval | Create: All / Approve: `MANAGER`, `ADMIN` | Source & Dest WH | Worker creates pending transfer request; `Approve` & `Reject` buttons hidden for Worker and shown to Manager/Admin | `POST /api/v1/inventory/operations/:id/approve` & `/reject` return `403` for Worker; `200` for Manager/Admin | Two-step governance enforced | _Pending browser check_ | NOT TESTED |
| 14 | Stock Adjustment Request vs Direct Approval | Request: `WORKER` / Approve: `MANAGER`, `ADMIN` | Assigned WH | Worker creates adjustment -> stays `DRAFT` (`Awaiting Manager Approval`); validate button hidden for Worker | `POST .../operations` (`ADJUSTMENT`) as Worker persists `approvalStatus: 'PENDING'`; calling `.../validate` as Worker returns `403 PERMISSION_DENIED` | Worker cannot self-post stock adjustment | _Pending browser check_ | NOT TESTED |
| 15 | Stock Counting (Audit) Separation of Duties | Create/Approve: `MANAGER`, `ADMIN` / Count+Submit: All | Assigned WH | Worker cannot click `+ New Audit` or `Approve`; can enter counts & `Submit`; Admin/Manager can approve/reject/request recount | `POST /api/v1/audits` & `/approve` return `403` for Worker; `PUT .../count` & `POST .../submit` return `200` for Worker | Enforced | _Pending browser check_ | NOT TESTED |
| 16 | Financial Reports (`/ledger`, `/valuation`, `/aging`) | `COMPANY_ADMIN`, `MANAGER` | Assigned WH | Links hidden from Worker sidebar; direct URL shows `Access Restricted` (`403`) page; Export buttons gated by `valuation.export` | `GET /api/v1/inventory/ledger`, `/valuation`, `/valuation/pdf`, `/aging` return `403` for Worker | Worker blocked in UI & API | _Pending browser check_ | NOT TESTED |
| 17 | Team Management & Removal Workflow | View/Request: `MANAGER`, `ADMIN` / Approve/Invite/Role/Suspend: `ADMIN` | N/A | Worker has no Team link & gets `Access Restricted` on `/team`. Manager sees `Request Removal` ONLY on `WORKER` rows (`ACTIVE` stays `ACTIVE` with `Removal Pending` badge). Only Admin invites, changes roles, suspends, or approves/rejects removals. | `POST /members/:id/request-removal` by Manager on Manager/Admin returns `403`; duplicate request returns `409`; Admin `reject-removal` keeps `status: 'ACTIVE'`; suspended user gets `403 MEMBERSHIP_SUSPENDED` immediately on next API call | Strictly enforced | _Pending browser check_ | NOT TESTED |
| 18 | Company Settings & Brand Assets | `COMPANY_ADMIN` only | N/A | Worker & Manager see no `Company Settings` in Profile Dropdown; `/settings` shows `Access Restricted` | `PUT /api/v1/companies/current`, `POST/DELETE .../logo`, `PUT .../preset` return `403` for Manager & Worker | Admin only | _Pending browser check_ | NOT TESTED |
| 19 | Personal Profile (`/profile`) | All active members | N/A | All roles can edit own name, phone, upload/remove own avatar, and change password | `GET /api/v1/auth/me`, `PUT /api/v1/auth/profile`, `POST/DELETE /api/v1/auth/profile/avatar` work across all roles | Self-service profile works for everyone | _Pending browser check_ | NOT TESTED |
| 20 | Company Switch & Cross-Company Isolation | Multi-company user (`ADMIN` in A, `WORKER` in B) | `ALL` | Switching from Company A (while on `/settings` or `/valuation`) immediately refreshes permissions, updates sidebar, and redirects to `/` if current route is unauthorized in Company B | Changing `x-company-id` updates active `membership.role` & `permissions`; accessing Company A record while active in Company B returns `404`/`403` | Clean context switch, zero cross-tenant leaks | _Pending browser check_ | NOT TESTED |
| 21 | Unauthorized Direct URL (`403 Access Restricted`) | `WORKER` | Any | Navigating directly to `/settings`, `/team`, `/valuation`, `/aging`, `/ledger`, `/warehouses/new` renders clean `Access Restricted` page with `Go Back` & `Return to Dashboard` | Backend endpoints return `403 PERMISSION_DENIED` | Graceful access denied UX | _Pending browser check_ | NOT TESTED |
| 22 | Unauthenticated Request | Unauthenticated | N/A | Visiting `/` redirects to `/login`; expired JWT triggers re-login | Requests without Bearer token return `401 AUTH_REQUIRED` | Redirect / 401 enforced | _Pending browser check_ | NOT TESTED |

---

## 3. Automated Coverage Cross-Reference

All backend API, permission matrix, warehouse scoping, suspension, removal workflow, separation of duties, payment redaction, and multi-company switching rules listed above are covered by the automated integration suite:
- File: `server/tests/rbacSystem.test.js`
- Executed against an isolated in-memory MongoDB replica set (`MongoMemoryReplSet`) via `npm test`.
