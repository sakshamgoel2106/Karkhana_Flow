# KarkhanaFlow Security & RBAC Manual Testing Checklist

Run against local development servers (`npm run dev` in `server` & `client`) using an **isolated test/staging MongoDB database only**.

## 1. Multi-Company Workspace Fixture

| User | Company A (`Sai Industries`) | Company B (`ABC Traders`) | Company C (`XYZ Enterprises`) |
| :--- | :--- | :--- | :--- |
| **User 1** | `COMPANY_ADMIN` (`ALL` warehouses) | `WORKER` (`SELECTED`: WH B1) | `MANAGER` (`SELECTED`: WH C1) |
| **User 2** | `MANAGER` (`ALL` warehouses) | _No membership_ | — |
| **User 3** | `WORKER` (`SELECTED`: WH A1) | `COMPANY_ADMIN` (`ALL`) | — |

## 2. Browser Verification Matrix

| # | Area | Manual Steps | Expected Result | Status |
| :-: | :--- | :--- | :--- | :--- |
| 1 | Multi-Tab Company Isolation | Sign in as User 1 in Tab 1 & Tab 2. Switch Tab 2 to Company B; refresh Tab 1. | Tab 1 stays in Sai Industries (Admin sidebar); Tab 2 stays in ABC Traders (Worker sidebar). | NOT TESTED |
| 2 | Company Switch Error Preservation | Temporarily stop backend or suspend User 1 in Company B, attempt switch from A -> B in UI. | Loading indicator appears, error toast displays, workspace remains Company A (Admin UI intact), no success toast. | NOT TESTED |
| 3 | Company-Specific Default Warehouse | Set WH A1 default in Profile under Company A, switch to Company C and set WH C1, switch back to A. | Profile displays WH A1 under Company A and WH C1 under Company C without overwriting each other. | NOT TESTED |
| 4 | Revoked Default Warehouse Cleanup | As Company B Admin, remove WH B1 access from User 1; inspect User 1 Profile under Company B. | Default warehouse in B resets to `No preference`; WH A1 remains intact in Company A. | NOT TESTED |
| 5 | Invitation Acceptance Context Switch | Sign in as User 2 (Admin/Manager in Company A), join Company C via invite token in Onboarding or `/auth/invite-login`. | Active tab switches immediately to Company C with invited role; switching back to A restores Manager role. | NOT TESTED |
| 6 | Worker Billing & Payment Privacy | Sign in as User 3 in Company A, open Invoices & Deliveries. | `Generate Bill` works for WH A1 delivery; `+ New Invoice`, Edit, Cancel, Pay, Clearance, and `Payments & Receipts` tab are hidden; payments array omitted in network response. | NOT TESTED |
| 7 | Warehouse SELECTED Empty Scope | Create a Worker with `SELECTED` mode and 0 warehouses assigned; load Warehouses, Stock Overview, Operations. | All lists render empty without 500 errors; direct `/warehouses/:id` URL returns 403/Access Denied. | NOT TESTED |
| 8 | Removal Request vs Suspension | As Manager (User 2), click `Request Removal` on Worker (User 3). Verify User 3 can still work; then suspend User 3 as Admin. | Removal request shows `Removal Pending` badge while User 3 stays `ACTIVE`; explicit Suspend blocks User 3 on next request with `403`. | NOT TESTED |
| 9 | Access Denied UX | As Worker, manually navigate to `/settings`, `/team`, `/valuation`, `/aging`, `/ledger`. | `Access Restricted` screen renders with `Go Back` and `Return to Dashboard` actions without triggering logout. | NOT TESTED |
| 10 | Password Change Session Invalidation | Copy JWT from DevTools, change password in Profile, replay old JWT via REST client against `/auth/me`. | Current tab stays authenticated with rotated token; replayed old JWT returns `401 SESSION_INVALIDATED`. | NOT TESTED |
| 11 | ImageKit Company Logo & Avatar | Upload company logo in Settings as Admin (horizontal PNG); upload avatar in Profile as Worker. Check immediate preview before save. | Instant blob preview displays before save; saved logo displays with `object-contain`; historical invoices keep original `sellerSnapshot.logoUrl`. | NOT TESTED |
