# KarkhanaFlow

> **Inventory for shops, warehouses, workshops, and factories.**

**KarkhanaFlow** is a multi-company, multi-warehouse inventory, purchasing, sales, and GST billing platform built on the MERN stack. It connects real-time warehouse custody with ACID-transactional stock movements, FIFO valuation, commercial invoicing, role-based access control (RBAC), Redis Cloud performance caching, distributed rate limiting, ImageKit media management, and Socket.IO live workspace updates.

## Core Capabilities

### Inventory, Traceability & Valuation
- **Multi-Warehouse Control:** Manage active, inactive, and archived warehouses (`WH-<STATE>-XXX` auto-codes), structured addresses, transit defaults, and warehouse-scoped worker visibility.
- **Transactional Stock Engine:** All stock-changing workflows (receipts, deliveries, inter-warehouse transfers, adjustments, physical count variance approvals, invoice dispatches, purchase receipts, customer returns) commit balances, FIFO layers, ledgers, and statuses inside MongoDB ACID transactions.
- **Product Catalog, Variants & Barcodes:** SKU/barcode lookup, size/colour variant attributes, company-scoped categories, spreadsheet bulk import (`xlsx`), and safe tracking-mode eligibility checks.
- **Lot/Batch (FEFO) & Individual Serial Tracking:** Supplier lot & expiry capture with earliest-expiry FEFO picking suggestions (separate from FIFO accounting valuation), plus unique per-unit serial tracking across receipts, transfers, deliveries, and customer returns (`SELLABLE` vs `INSPECTION`).
- **FIFO Valuation & Custody Aging:** Warehouse-level and company-wide FIFO asset valuation (`0–30`, `31–60`, `61–90`, `90+` day age buckets) with downloadable valuation PDFs and full immutable stock ledger trails.
- **Physical Stock Counting & Transfer Approvals:** Blind stock counts separating floor counting from Manager/Admin variance approval, plus configurable approval gates for inter-warehouse transfers and adjustments.

### Purchasing, Sales & GST Billing
- **Suppliers & Purchase Orders:** Company-scoped suppliers (`SUP-XXXX` auto-codes, GSTIN validation, payment terms) and PO lifecycles (`DRAFT` → `APPROVED` → `PARTIALLY_RECEIVED` / `COMPLETED` / `CANCELLED`) linked directly to goods receipts.
- **Sales Deliveries, GST Tax Invoices & Payments:** Direct or delivery-linked GST invoices (`CGST`, `SGST`/`UTGST`, `IGST`, HSN grouping, FY sequential counters), offline UPI QR codes, printable invoice & receipt PDFs, idempotent full/partial payment recording, and Excel exports.

### Multi-Tenancy, Security & Platform Infrastructure
- **Company Isolation & Granular RBAC:** Global Mongoose multi-tenancy plugin + `AsyncLocalStorage` company context, explicit per-tab workspace switching (`x-company-id` verified against active `Membership`), `COMPANY_ADMIN` / `MANAGER` / `WORKER` roles, centralized permission catalog, and warehouse-level restrictions.
- **HttpOnly Cookie Auth + CSRF & Session Security:** JWT (`7d`) stored in `HttpOnly` `kf_auth` cookies (`SameSite=Lax` locally, `SameSite=None; Secure` over HTTPS), `X-Requested-With` + origin CSRF enforcement on cookie mutations, `tokenVersion` + `passwordChangedAt` invalidation, Google OAuth, OTP password resets, single-use admin invite codes, and per-tab multi-tab logout sync via `BroadcastChannel`.
- **Redis Cloud Caching (`ioredis`):** Optional cache-aside acceleration using `O(1)` generation-token invalidation (`SET NX EX`), stampede coalescing, tenant/RBAC-scoped hashed keys, and seamless MongoDB fallback on Redis outages.
- **Distributed Rate Limiting:** Atomic Redis `TIME` Lua sliding-window limiters across global IP, auth/OTP, uploads (before Multer), PDF exports, writes, and Socket.IO connections/events (`Retry-After`, `RateLimit-*`, bounded in-memory fallback, and frontend countdown UX).
- **Live Warehouse Updates (Socket.IO):** Real-time stock & operation workspace refreshes with optional `@socket.io/redis-adapter` pub/sub relay and live RBAC re-verification.
- **Cloud Media Storage (ImageKit.io):** Validated Multer + Sharp processing for company logos and user avatars stored securely in ImageKit.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, Vite 8, React Router 7, Tailwind CSS 3, Axios, Recharts, Lucide React, Socket.IO Client, SheetJS (`xlsx`), React Hot Toast |
| **Backend** | Node.js, Express 4, MongoDB & Mongoose 8, Redis Cloud (`ioredis`), Socket.IO 4, Joi, Helmet, Multer, Sharp, ImageKit SDK, Nodemailer |
| **Testing & Linting** | Jest 29, Supertest, `mongodb-memory-server` (`MongoMemoryReplSet`), Node `--test`, `oxlint` |

---

## Project Structure

```text
Karkhana_Flow/
├── client/                        # React + Vite frontend
│   ├── public/brand/              # KarkhanaFlow logo & favicon assets
│   ├── src/
│   │   ├── components/            # Shared UI, purchase, receipt, sales, supplier & warehouse modules
│   │   ├── config/                # Industry presets & tracking mode definitions
│   │   ├── context/               # AuthContext & SocketContext
│   │   ├── hooks/                 # Permissions, Socket revisions & rate-limit cooldown hooks
│   │   ├── lib/                   # Axios API client, error parser, GST/invoice/upload/rate-limit helpers
│   │   └── pages/                 # Dashboard, inventory, purchases, sales, audits, settings & auth
│   └── tests/                     # Frontend unit tests (.mjs)
├── server/                        # Express API + Socket.IO backend
│   ├── config/                    # Env validation, DB, Redis, rate-limit catalog, RBAC & ImageKit config
│   ├── controllers/               # Route controllers
│   ├── middleware/                # Auth/CSRF, RBAC permissions, Joi validation, uploads, cache, rate-limit, errors
│   ├── models/                    # Mongoose schemas (company-scoped via tenantPlugin)
│   ├── routes/                    # REST API v1 routes
│   ├── scripts/                   # DB utilities, dry-run migrations, Redis check & demo seed
│   ├── services/                  # Transactional stock engine, Redis cache, ImageKit, suppliers & warehouses
│   ├── sockets/                   # Socket.IO auth, rate limits, Redis pub/sub & targeted room delivery
│   ├── tests/                     # 32 Jest integration & unit test suites
│   ├── utils/                     # Cookies, tenant storage/plugin, permissions, GST & PDF generators
│   └── validations/               # Centralized Joi request schemas
├── docs/                          # Architecture, RBAC, isolation, billing, migration & Redis guides
└── start.bat                      # Windows quick launcher for backend + frontend dev servers
```

---

## Environment Configuration

### Backend (`server/.env`)
Copy [server/.env.example](server/.env.example) to `server/.env`:

```env
PORT=5000
NODE_ENV=development
MONGO_URI=mongodb://127.0.0.1:27017/karkhanaflow?replicaSet=rs0
JWT_SECRET=<strong-random-non-placeholder-secret>

# CORS allowlist
CLIENT_URL=http://localhost:5173
ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173

# Optional: Google OAuth & SMTP OTP Emails
GOOGLE_CLIENT_ID=
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=
SMTP_PASS=

# Optional: ImageKit.io Cloud Media Storage (backend requires PRIVATE_KEY & URL_ENDPOINT)
IMAGEKIT_PUBLIC_KEY=
IMAGEKIT_PRIVATE_KEY=
IMAGEKIT_URL_ENDPOINT=
IMAGEKIT_FOLDER=/karkhanaflow

# Optional: Redis Cloud Caching & Distributed Rate Limiting (strictly 2 env vars)
REDIS_ENABLED=false
REDIS_URL=rediss://default:<password>@<redis-cloud-host>:<port>

# Optional: Live Socket.IO Updates
SOCKET_ENABLED=false
```

> **Startup Security:** `JWT_SECRET` has **no** default fallback. Placeholder strings (`secret`, `your_jwt_secret_key_here`, `changeme`, `default`) or empty values fail `validateConfig()` at boot in `NODE_ENV=production`, and fail `getJwtSecret()` (`500 SERVER_CONFIG_ERROR`) on any auth request in `development` via [env.js](server/config/env.js).

### Frontend (`client/.env`)
Copy [client/.env.example](client/.env.example) to `client/.env`:

```env
VITE_GOOGLE_CLIENT_ID=
VITE_SOCKET_ENABLED=false
# Optional override (defaults to http://localhost:5000/api/v1 when omitted)
VITE_API_BASE_URL=http://localhost:5000/api/v1
```

---

## Database Requirements

- **MongoDB Replica Set Required:** Stock transactions (`runWithTransaction` in [inventory.service.js](server/services/inventory.service.js)) require multi-document ACID transaction support (MongoDB Atlas or a local `rs0` replica set via `rs.initiate()`). Standalone `mongod` instances abort stock-mutating writes safely with HTTP `503`.
- **Isolated Test Suite:** Backend Jest tests spin up an ephemeral in-memory `MongoMemoryReplSet` via [testDb.js](server/tests/testDb.js) and never touch your configured `MONGO_URI`.

---

## Local Setup, Build & Verification

### 1. Install Dependencies
```bash
git clone https://github.com/sakshamgoel2106/Karkhana_Flow.git
cd Karkhana_Flow

cd server && npm install
cd ../client && npm install
```

### 2. Run Automated Tests, Lint & Build
```bash
# Backend integration & security suites (32 suites)
cd server
npm test

# Optional: Verify live Redis Cloud connectivity (if REDIS_ENABLED=true)
npm run redis:check

# Frontend lint, production build & unit tests
cd ../client
npm run lint
npm run build
node --test tests/*.mjs
```

### 3. Start Local Servers
```bash
# Windows quick start (launches backend :5000 + frontend :5173)
start.bat

# Or manually in two terminals:
cd server && npm run dev
cd client && npm run dev
```

---

## Migrations & Upgrading Existing StockSense Data

- **Non-Destructive Upgrades:** Products without `trackingMode` behave as `QUANTITY`-tracked; historical invoices, ledgers, and company data remain intact.
- **Company-Scoped Index Alignment (`server/scripts/migrateCompanyIndexes.js`):**
  ```bash
  cd server
  node scripts/migrateCompanyIndexes.js          # Read-only duplicate & missing-company dry run
  node scripts/migrateCompanyIndexes.js --apply  # Apply only when dry run reports safeToApply
  ```
- **Enterprise Settings & Membership Backfill:**
  ```bash
  cd server
  node scripts/migrateEnterpriseSettingsAndMemberships.js          # Dry run
  node scripts/migrateEnterpriseSettingsAndMemberships.js --apply  # Idempotent apply
  ```
- **Other Upgrade Utilities:** See [MIGRATION_GUIDE.md](docs/MIGRATION_GUIDE.md), [reconcileAndReleaseReservations.js](server/scripts/reconcileAndReleaseReservations.js), and [reconcileServiceJobs.js](server/scripts/reconcileServiceJobs.js).
- **Wiping a Local Dev Database (`db:clear`):** `cd server && npm run db:clear` dynamically empties all non-system collections on the connected `MONGO_URI` (use only against isolated local/dev databases).

---

## Documentation Index

- [API_CONTRACTS.md](docs/API_CONTRACTS.md) — Endpoint contracts & response schemas
- [RBAC_PERMISSIONS.md](docs/RBAC_PERMISSIONS.md) — Roles, permission keys & warehouse scoping
- [MULTI_COMPANY_ISOLATION.md](docs/MULTI_COMPANY_ISOLATION.md) — Tenant isolation & workspace switching rules
- [SECURITY_ARCHITECTURE.md](docs/SECURITY_ARCHITECTURE.md) & [SECURITY_TEST_REPORT.md](docs/SECURITY_TEST_REPORT.md) — Security controls & verification
- [FINANCIAL_CALCULATION_RULES.md](docs/FINANCIAL_CALCULATION_RULES.md) — GST, paise precision & payment rules
- [REDIS_SETUP.md](docs/REDIS_SETUP.md), [REDIS_ARCHITECTURE.md](docs/REDIS_ARCHITECTURE.md), [REDIS_CACHE_MATRIX.md](docs/REDIS_CACHE_MATRIX.md), [REDIS_TEST_REPORT.md](docs/REDIS_TEST_REPORT.md) — Caching & distributed rate-limiting guides
- [MIGRATION_GUIDE.md](docs/MIGRATION_GUIDE.md) & [MANUAL_TESTING_CHECKLIST.md](docs/MANUAL_TESTING_CHECKLIST.md) — Upgrade steps & QA flows

---

## Known Limitations

1. **Accounting Valuation:** `FIFO` is the active accounting valuation method; AVCO/Weighted Average is excluded until dedicated backend support is added.
2. **Replica Set Dependency:** Multi-document ACID transactions cannot run on standalone single-node `mongod` instances without replica-set initialization.
3. **Cross-Origin Third-Party Cookie Policies:** Production frontend/backend hosted on completely separate domains require HTTPS + third-party cookies allowed by the browser for `SameSite=None; Secure` cookies (or hosting both behind the same root domain).

---

## Legacy Hosted URLs (Origin Release)

These original URLs still carry the hackathon `stock-sense` / `stock_sense` naming and remain active until dedicated KarkhanaFlow deployments replace them:

- **GitHub Repository:** https://github.com/sakshamgoel2106/stock_sense-odoo-hackthon
- **Live Frontend (Vercel):** https://stock-sense-odoo-hackthon-iv5r.vercel.app/
- **Backend API (Vercel):** https://stock-sense-odoo-hackthon.vercel.app/api/v1
- **Demo Video:** https://youtu.be/dGGIwiUV6Ug?si=wz78s3EJzpOxL99k
