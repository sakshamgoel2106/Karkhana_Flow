# KarkhanaFlow Defensive Security & Multi-Company Test Report

**Environment:** Isolated local environment (`MongoMemoryReplSet` replica set for Jest integration tests, Node test runner for frontend utilities, Vite production build, `oxlint`). Zero production data touched.

---

## 1. Automated Verification Summary

| Suite / Check | Scope Covered | Executed Result | Status |
| :--- | :--- | :--- | :--- |
| **Backend Jest Integration (`npm test`)** | All 22 suites (113 tests total) including `financialAndLifecycleRegression.test.js`, `securityArchitecture.test.js`, `rbacSystem.test.js`, `tenantIsolation.test.js`, `companyAuth.test.js`, `enterpriseModulesUpgrade.test.js`, `salesAndBilling.test.js`, `stockCorrectness.test.js`, `audit.test.js`, `warehouseManagement.test.js`, `supplierManagement.test.js`, `errorHandlingAndValidation.test.js`, and all remaining inventory/lot/serial/variant/purchase suites | **22/22 suites passed, 113/113 tests passed, 0 failed, 0 skipped** (181.79 s) | PASS |
| **Frontend Utility Tests (`node --test "tests/*.mjs"`)** | `financialAndWorkspace.test.mjs`, `companyWorkspace.test.mjs` (per-tab `sessionStorage` isolation, legacy key cleanup, verified switch/rollback), `imageUploadUtils.test.mjs`, `invoiceAndBillingUtils.test.mjs`, `supplierUtils.test.mjs`, `warehouseUtils.test.mjs` | **21/21 tests passed, 0 failed** | PASS |
| **Frontend Static Linting (`npm run lint`)** | `oxlint` across 106 frontend source files | **0 errors** (109 warnings) | PASS |
| **Frontend Production Build (`npm run build`)** | Vite v8.3.1 production bundle (`vite build`) | **Built cleanly** (2,617 modules transformed in 4.49 s) | PASS |
| **Live Browser Multi-Tab Manual Checklist** | `docs/MANUAL_TESTING_CHECKLIST.md` end-to-end interactive UI scenarios | Pending manual browser verification | NOT TESTED |

---

## 2. Highlighted Automated Coverage (`securityArchitecture.test.js` & `rbacSystem.test.js`)

- **Group A (Auth & Sessions):** Expired JWT rejection (`401 SESSION_EXPIRED`), immediate token invalidation via `tokenVersion` + `passwordChangedAt` on password change and `POST /auth/logout-all` (`401 SESSION_INVALIDATED`), sliding-window login rate limiting (`429 AUTH_RATE_LIMITED`).
- **Group B (Multi-Company Isolation):** Independent SKUs/warehouses/suppliers/invoices across `Sai Industries`, `ABC Traders`, and `XYZ Enterprises`; blocked unmembered cross-company access (`403 COMPANY_ACCESS_DENIED`); cross-company ID reads return `404`.
- **Group C (Company Switching & Membership Preferences):** Company-specific `Membership.preferences.defaultWarehouseId` across companies A, B, and C; rejection of restricted or inactive warehouses (`400`); automatic clearing on warehouse permission revocation; idempotent `runEnterpriseUpgradeMigration` dry-run and apply for legacy `User.personalPreferences.defaultWarehouseId`; atomic single-use invitation acceptance under concurrency (`Promise.all`: strictly one `200` and one `409`/`400`); prevention of suspended membership reactivation via invite (`403 MEMBERSHIP_SUSPENDED`); exclusion of suspended memberships from default workspace selection; client `sessionStorage` per-tab workspace switching with failure rollback (`companyWorkspace.test.mjs`).
- **Group D/E/F (RBAC, Integrity, Activity & CORS):** Role boundaries across `COMPANY_ADMIN`, `MANAGER`, and `WORKER` including `SELECTED` empty `[]` warehouse scope; `TeamActivity` audit log entries carrying `actorRole` & `requestId` for settings updates, stock adjustments, payments, and invoice cancellations; preserved `sellerSnapshot` on historical invoices; CORS origin allowlist enforcement (`403` for untrusted `Origin`, `200` for configured origin).

---

## 3. Known Remaining Limitations

1. **Auth Transport:** Authentication continues using Bearer JWT stored in browser `localStorage` alongside per-tab `sessionStorage` workspace tracking (`kf:activeCompanyId`) rather than migrating to `HttpOnly` auth cookies across separate Vercel frontend/backend origins. Cross-tab sign-out / account changes remain synchronized via the `storage` listener on `token`.
2. **In-Memory Rate Limiter:** `server/middleware/rateLimit.middleware.js` uses per-process memory buckets (no Redis per project scope rules), so burst counters are instance-local in multi-instance serverless scaling.
3. **Interactive Browser Walkthrough:** Automated tests verified backend routes/services and frontend pure utilities/builds cleanly; full live multi-tab browser UI testing remains tracked in `docs/MANUAL_TESTING_CHECKLIST.md` (`NOT TESTED`).
