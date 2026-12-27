# KarkhanaFlow Security Architecture

## 1. Authentication & Session Lifecycle

- **JWT Authentication & Verification (`server/middleware/auth.middleware.js`):**
  - Requires `JWT_SECRET` via `server/config/env.js` (zero hardcoded secret fallbacks; missing/placeholder values throw `500 SERVER_CONFIG_ERROR` cleanly rather than treating configuration errors as user `401` errors).
  - Every JWT carries `{ id, tv }` (`User.tokenVersion`).
  - `protect()` checks both `decoded.tv === (user.tokenVersion ?? 0)` and `user.passwordChangedAt` against `decoded.iat`. Password resets (`/api/v1/auth/reset-password`), password updates (`PUT /api/v1/auth/password`), and `POST /api/v1/auth/logout-all` increment `tokenVersion` and invalidate previously minted tokens with `401 SESSION_INVALIDATED`.
  - Authenticated `PUT /api/v1/auth/password` rotates and returns a fresh `token` so the current tab stays signed in while revoking prior sessions.
- **Public Registration Least Privilege:**
  - `POST /api/v1/auth/register` and `POST /api/v1/auth/google` initialize `role: 'WORKER'`; business permissions depend strictly on active `Membership.role`.
- **Rate Limiting (`server/middleware/rateLimit.middleware.js`):**
  - Sliding-window rate limiting applied to `/api/v1/auth/login`, `/register`, `/invite-login`, `/google`, `/forgot-password`, `/verify-otp`, and `/reset-password` (returning `429` + `Retry-After`).
- **CORS, Headers & Sensitive Data Redaction (`server/app.js`, `server/middleware/error.middleware.js`):**
  - Explicit origin allowlist driven by `CLIENT_URL` and `ALLOWED_ORIGINS` (plus localhost dev ports outside production).
  - `helmet` with explicit image CSP (`self`, `data:`, `blob:`, ImageKit endpoint).
  - Request IDs attached to every response and log; passwords, OTPs, secrets, and tokens redacted from server error logs; no stack traces or internal DB errors sent to clients.
- **Consistent HTTP Semantics:**
  - `401` = unauthenticated / expired / invalidated session.
  - `403` = authenticated user lacks permission, warehouse scope, company membership, or is suspended (never triggers client logout).
  - `404` = resource absent inside active tenant scope.
  - `409` = duplicate/state-transition conflict (including concurrent invitation claims or duplicate SKU).

## 2. Membership Resolution & Default Workspace Selection

- Active workspace resolved from `x-company-id` request header when present.
- When omitted, `protect()` selects the earliest `ACTIVE` membership (`status: 'ACTIVE'`) sorted by `joinedAt` / `createdAt`. `SUSPENDED` and legacy `PENDING_REMOVAL` memberships are excluded from automatic default selection.
- An explicit `x-company-id` targeting a `SUSPENDED` membership returns `403 MEMBERSHIP_SUSPENDED` immediately on any protected request.

## 3. Company Switching Lifecycle (Per-Tab Isolation)

- Active company ID is stored per browser tab in `sessionStorage` (`kf:activeCompanyId`) via `client/src/lib/companyWorkspace.js` (and legacy `localStorage.companyId` is cleared).
- Two tabs logged into the same account can independently operate on different companies without overwriting each other.
- `AuthContext.switchCompany()`:
  1. Issues `GET /api/v1/auth/me` with explicit `x-company-id` and an `AbortController` without mutating stored workspace state first.
  2. Uses sequence guards so stale responses from superseded switches are ignored.
  3. Validates `activeCompany._id === targetCompanyId` and active membership status via `validateCompanyMembership()`.
  4. Atomically commits `sessionStorage`, React auth state, emits `kf:company-switched`, displays a switching indicator, and redirects to `/`.
  5. On failure, preserves the previous valid workspace and rethrows the parsed error.
- Cross-tab logout/account change events (`window` `storage` event on `token`) clear per-tab `sessionStorage` company state cleanly.

## 4. Global vs Company-Specific Data

- **Global (`User`):** `name`, `displayName`, `email`, `phone`, `avatar`, `googleId`, `password`, `tokenVersion`, `passwordChangedAt`, `personalPreferences.{dateFormat, timezone, emailAlerts}`.
- **Company-Specific (`Membership` & business models):** `role`, `employeeId`, `designation`, `businessPhone`, `warehouseAccessMode`, `warehouseIds`, `preferences.defaultWarehouseId`, `status`, `removalRequest`, `Company` settings/branding/banking, and all operational/financial collections.

## 5. ImageKit & File Storage Ownership

- Private user avatars (`/karkhanaflow/users/{userId}/avatars/`) and company logos (`/karkhanaflow/companies/{companyId}/logos/`) derive tenant/user folders from server `req.company._id` / `req.user._id`.
- Multer memory storage + `sharp` validation enforce 2 MB size limit, PNG/JPEG/WEBP format checks, image decoding, and dimension caps before upload.
- Historical invoice `sellerSnapshot.logoUrl` values are preserved before deleting superseded company logo files.

## 6. Company Activity Audit History

- `TeamActivity` (`server/utils/activityLogger.js`) records company-scoped security & business events (`COMPANY_CREATED`, `COMPANY_SETTINGS_UPDATED`, `COMPANY_LOGO_UPDATED`, `COMPANY_LOGO_REMOVED`, `MEMBER_INVITED`, `MEMBER_JOINED`, `ROLE_CHANGED`, `WAREHOUSE_ACCESS_CHANGED`, `MEMBER_SUSPENDED`, `REMOVAL_REQUESTED`, `REMOVAL_APPROVED`, `REMOVAL_REJECTED`, `OPERATION_APPROVED`, `OPERATION_REJECTED`, `STOCK_ADJUSTED`, `INVOICE_CANCELLED`, `PAYMENT_RECORDED`, `PAYMENT_CLEARANCE_UPDATED`) carrying `company`, `actor`, `actorRole`, `resourceType`, `resourceId`, and `requestId`.

## 7. Required Environment Variables

Configure in `server/.env` (and production Vercel environment variables; never commit secrets):

- `MONGO_URI`
- `JWT_SECRET` (random non-placeholder secret)
- `CLIENT_URL`
- `ALLOWED_ORIGINS` (comma-separated frontend origin allowlist)
- `GOOGLE_CLIENT_ID`
- `IMAGEKIT_PUBLIC_KEY`
- `IMAGEKIT_PRIVATE_KEY`
- `IMAGEKIT_URL_ENDPOINT`
- `IMAGEKIT_FOLDER` (`/karkhanaflow`)
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`
