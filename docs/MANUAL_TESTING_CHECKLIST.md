# KarkhanaFlow Manual Application Testing Checklist

Run locally (`npm run dev` in `server` & `client`) against an **isolated test/staging MongoDB database only**.

## 1. Test Workspace Fixture

| User | Company A (`Sai Industries`) | Company B (`ABC Traders`) | Company C (`XYZ Enterprises`) |
| :--- | :--- | :--- | :--- |
| **User 1** | `COMPANY_ADMIN` (`ALL` warehouses) | `WORKER` (`SELECTED`: WH B1) | `MANAGER` (`SELECTED`: WH C1) |
| **User 2** | `MANAGER` (`ALL` warehouses) | _No membership_ | — |
| **User 3** | `WORKER` (`SELECTED`: WH A1) | `COMPANY_ADMIN` (`ALL`) | — |

## 2. Interactive Page & Security Checklist

| # | Area | Test Steps | Expected Result | Status |
| :-: | :--- | :--- | :--- | :--- |
| 1 | Login, Register, Google Auth & Forgot Password | Test email login, Google button render, registration, OTP flow. | Renders cleanly with proper validation errors; no console/JS errors. | NOT TESTED |
| 2 | Company Onboarding & Invitation Acceptance | Join Company C via invite token while signed in as User 2 (Manager in Company A). | Active tab immediately enters Company C with Worker role; Company A Manager role stays intact. | NOT TESTED |
| 3 | Dashboard Render Across All 3 Roles | Open `/` as User 1 (Company A Admin), User 2 (Manager), User 3 (Worker), and an empty newly created company. | Renders without `ReferenceError`; FIFO valuation visible to Manager/Admin only; empty company renders cleanly without fake error; unavailable widgets show `Unavailable`. | NOT TESTED |
| 4 | Multi-Tab Isolation & Company Switching | Open Tab 1 & Tab 2 as User 1. Switch Tab 2 A -> B -> C -> A; trigger failed switch while backend is stopped or suspended. | Tab 1 stays on Company A; Tab 2 clears old dashboard/notifications on switch, ignores slow prior responses, shows `Switching workspace...`, and preserves previous company on error. | NOT TESTED |
| 5 | Notifications Bell Popover | Open Notification bell as Admin/Manager vs Worker. Toggle transfer pending state. | Admin/Manager see transfer & adjustment approvals linking to `/transfers?tab=approvals` / `/adjustments`; Worker does NOT see approval actions; error shows Retry; switching clears old notifications. | NOT TESTED |
| 6 | Financial Calculations & Precision | Create invoice ₹1,000 + payment ₹400 + credit ₹100; create ₹500.75 sent & ₹1,250.50 (paid ₹250.25) invoices; create Draft ₹500 & Cancelled ₹2,000 invoices. | Dashboard, `/invoices`, Invoice Details, Payment Drawer, `/invoices/stats`, and Excel Export match identically (`₹500.00`, `₹500.75`, `₹1,000.25`); Draft/Cancelled contribute `₹0` to billed & outstanding totals. | NOT TESTED |
| 7 | Receipts Draft Edit & Worker Controls | Sign in as Worker vs Manager on `/receipts` and `/deliveries`. | Worker cannot see `Edit Draft` on DRAFT receipts (`receipts.update` restricted) or `Add New SKU` in Header Quick Action, nor `View Ledger` on Warehouse Details. | NOT TESTED |
| 8 | Stock Adjustments & Transfers Governance | Worker creates stock adjustment request; Manager approves/rejects on `/adjustments`. | Worker sees `DRAFT` / `Awaiting Manager Approval` and cannot self-apply; Manager sees expected vs counted, approves once, or rejects without stock change. | NOT TESTED |
| 9 | Membership Suspension & Rejection | Request removal of active Worker, suspend Worker, then reject removal request on `/team`. | Removal Pending filter matches `removalRequest.status === 'PENDING'`; rejecting removal keeps Worker **`SUSPENDED`** (never reactivates). | NOT TESTED |
| 10 | Suspended Workspace & Fallback | Sign in or refresh when User's selected company is `SUSPENDED` (both with and without a secondary active company). | With Company B active: switches cleanly to B + toast alert. With no active companies: displays `Company Access Unavailable` screen with `Refresh Status` & `Sign Out`. | NOT TESTED |
| 11 | Stock Operations, Inventory Reports, Profile & Settings | Open Products, Warehouses, Stock Overview, Serials, Lots, Suppliers, POs, Counting, Ledger, Aging, Valuation, Profile, Settings. | Authorized users see real scoped data; Workers receive `Access Restricted` on direct URL to Settings, Team, Ledger, Valuation, Aging; Profile default warehouse switches independently per company. | NOT TESTED |
