# KarkhanaFlow

> **Inventory, Purchasing, Sales & GST Billing for shops, warehouses, distributors, and wholesalers.**

KarkhanaFlow is a multi-location inventory, warehouse, purchasing, sales, and billing management platform for shops, distributors, wholesalers, and warehouses. It combines a full-stack MERN architecture with deterministic operational and financial workflows including goods receipts, purchase orders, GST deliveries & tax invoices, customer returns, stock transfers & approvals, stock counting, serial & lot/expiry (FEFO) tracking, custody-aware stock aging, and FIFO-based inventory valuation.

> *Project origin:* KarkhanaFlow began as **StockSense** during a hackathon and has evolved into a focused, multi-tenant inventory and billing platform while preserving existing data and API compatibility.

This project is designed for real-world retail, wholesale, distribution, and warehouse operations where inventory accuracy and clean billing are the primary workflow.

## Why KarkhanaFlow exists

Most basic stock tools separate billing from real warehouse custody. KarkhanaFlow gives teams a single operational layer for:

- managing warehouses and team access across locations
- tracking stock movement in real time with atomic ledger entries
- managing suppliers, purchase orders, and partial/complete goods receipts
- handling deliveries, GST tax invoices, payments, and customer returns
- preserving accurate financial inventory values with FIFO cost layers
- enabling physical stock counting, approvals, and inter-warehouse transfer governance

This makes it useful not only for warehouse teams but also for operations managers, finance teams, and leadership who need visibility over both stock health and business risk.

---

## Core value proposition / USP

### 1. Multi-warehouse operational control
The system is built around a multi-hub network model. Businesses can manage multiple warehouses, assign them to teams, restrict user visibility by warehouse, and run stock movement across the network without losing control over permissions or accountability.

### 2. Multi-tenant company architecture
Each company operates in its own isolated workspace. The backend applies a tenant-aware plugin that scopes data by company and ownership, which helps enforce business separation and privacy for teams managing multiple organizations or entities.

### 3. Supplier & Purchase Order management
Manage company-scoped suppliers (`SUP-*` auto-codes, structured addresses, payment terms, GSTIN verification) and purchase orders with lifecycle transitions (`DRAFT` -> `APPROVED` -> `PARTIALLY_RECEIVED` / `COMPLETED` / `CANCELLED`), partial receipts, and automatic stock ledger links.

### 4. Sales, Deliveries, GST Tax Invoices & Payments
Issue deliveries directly or alongside GST-compliant Tax Invoices (`CGST`, `SGST`/`UTGST`, `IGST`, HSN grouping, offline UPI QR code, printable vector PDFs), track partial/full payments with atomic concurrency guards, and process customer returns into sellable stock or inspection hold.

### 5. FIFO-based stock aging and valuation
The system tracks stock layers by receipt and age, allowing it to calculate inventory value using remaining quantity and unit cost. This improves financial reporting and helps managers understand what is aging, what is moving, and what is at risk of slow turnover.

### 6. Stock Counting & Transfer governance
For inter-warehouse transfers, workflows support pending, approved, and rejected states before stock moves. Physical stock counting separates floor counting from Manager/Admin variance approval and ledger adjustments.

### 7. Traceable inventory ledger
Every validated movement (receipts, deliveries, transfers, adjustments, stock count variance adjustments, and customer returns) writes an immutable double-entry stock ledger row with historical compatibility preserved for existing records.

---

## What this project delivers

KarkhanaFlow is built as a reliable inventory, purchasing, sales, and billing platform with clear business and operational goals:

- keep warehouse stock balances accurate in real time
- prevent unauthorized stock movements with role-based permissions
- strengthen stock traceability and ledger accountability
- support physical stock counting and variance reconciliation
- connect purchasing, warehouse custody, and GST billing cleanly
- keep company and warehouse access strictly isolated

---

## Main features

### 1. Company onboarding and account setup
Users can either:

- create a company workspace as the admin
- join an existing company through an invite token

The platform then sets appropriate roles and permissions automatically. This makes onboarding faster and safer for enterprise teams.

### 2. Roles and access control
The system supports company-based roles such as:

- COMPANY_ADMIN
- MANAGER
- WORKER

It also supports warehouse-specific access restrictions, so a worker can be limited to certain hub responsibilities while managers and admins retain broader visibility.

### 3. Product catalog management
Each product includes:

- name and SKU
- category and description
- cost price and pricing metadata
- reorder level threshold and low-stock alert point
- active/archive lifecycle status

This provides the master data foundation for purchasing, sales, stock counting, and valuation.

### 4. Warehouse management
Each warehouse stores:

- warehouse code and name
- geographic location
- transfer costs and transit times
- active, inactive, and archived lifecycle states

### 5. Stock overview and real-time balance visibility
The system tracks stock balances by product and warehouse, showing:

- on-hand quantity
- available stock (respecting any legacy committed holds until reconciled)
- inspection hold quantity and warehouse distribution

This gives operations teams a live view of where inventory is sitting and what is actually available for dispatch.

### 6. Receipt operations
Receipts represent inbound stock additions. When a receipt is validated:

- inventory quantity increases
- a stock layer is created with the arrival time and unit cost
- the stock ledger records the exact movement

This supports later FIFO valuation and aging analysis.

### 7. Delivery operations
Deliveries represent outbound stock reductions. When a delivery is validated:

- stock decreases from the source warehouse
- the FIFO engine consumes older stock layers first
- stock ledger entries are recorded for operational traceability

This is the backbone of accurate stock movement logic and aging visibility.

### 8. Transfer operations
Transfers move stock between warehouse locations. The platform:

- reduces inventory in the source warehouse
- increases inventory in the destination warehouse
- preserves original batch age using the same receivedAt reference when inbound transfer layers are created
- supports approval states before validation to avoid unauthorized moves

This helps maintain accurate historical aging and warehouse balancing.

### 9. Adjustment operations
Adjustments allow warehouse teams to fix mismatches or count variances. They may:

- increase stock with a positive adjustment
- decrease stock with a negative adjustment
- create new layers for gains
- consume FIFO layers for losses

These are particularly useful during cycle counts and physical stock verification.

### 10. Stock ledger and audit trail
Every movement is written to the stock ledger with:

- operation type
- warehouse
- product
- quantity delta
- before/after inventory quantity
- user who triggered the action
- associated operation reference

This creates an immutable operational trail for auditing and accountability.

### 12. Stock aging analysis
The platform groups stock based on how long batches have been sitting in inventory:

- 0–30 days
- 31–60 days
- 61–90 days
- 90+ days

This helps businesses identify stale inventory, slow-moving stock, and material that may need discounting, reallocation, or disposal.

### 13. Inventory valuation
Using stock layers and unit cost, the system calculates inventory value as the sum of remaining quantity multiplied by unit cost. This is essential for:

- balance sheet visibility
- product value reporting
- warehouse-level asset tracking
- inventory-based financial analysis

### 14. Invoices, billing & customer returns
The app includes GST invoice management for commercial transactions (FY counters, tax slabs, offline UPI QR code, PDF export, idempotent payments), and customer returns into sellable stock or inspection hold.

### 15. Physical Stock Counting & reconciliation
Stock counting workflows let teams compare expected stock vs counted stock, record variances, and review or re-count when discrepancies emerge.

### 16. Team and company management
Admins can manage:

- member roles
- company membership status
- team access by warehouse
- invitations and access approvals

This makes KarkhanaFlow suitable for scaling across entire operations teams.

---

## Internal architecture and how it is built

### Frontend
The frontend is built using React and Vite and includes:

- React Router for navigation
- Tailwind CSS for responsive design
- Recharts for KPI and charting
- Lucide icons and modern UI cards
- Axios for API communication
- role-aware pages for operational and executive workflows

The client is organized by features such as dashboard, inventory (products, stock overview, warehouses, serials, lots), purchases (suppliers, purchase orders, goods receipts), sales & billing (deliveries, invoices & bills), stock operations (transfers & approvals, adjustments, stock counting, stock ledger), reports (stock aging, stock valuation), and administration.

### Backend
The backend is built with Node.js and Express. It handles:

- authentication and authorization
- multi-company workspace logic
- inventory validation and movement processing
- purchasing, suppliers, and sales invoicing
- repository layer and schemas via Mongoose
- tenant-scoped queries

### Database design
MongoDB is the system’s primary persistence layer. The app models high-level domain entities such as:

- User
- Company
- Membership
- Invitation
- Product
- Warehouse
- Supplier
- PurchaseOrder
- Stock
- Operation
- StockLayer
- StockLedger
- Audit
- Invoice
- DocumentCounter

The domain model supports operational traceability and financial inventory analysis without creating a brittle spreadsheet workflow.

### Multi-tenancy model
A tenant plugin is applied globally to Mongo schemas. This ensures that dataset queries are automatically scoped by company ownership and by assigned warehouse memberships. This is one of the most important architectural features for making the app behave like a real multi-company SaaS platform instead of a single-user internal app.

### Stock movement engine
The core inventory logic is implemented as a transactional stock engine. It validates operations and updates:

- stock quantities
- FIFO layers
- ledger history
- approval status
- warehouse balances

This is the engine that makes the platform dependable for operational use.

---

## Repository structure

```text
karkhana-flow/
├── client/                        # React frontend
│   ├── src/
│   │   ├── components/
│   │   ├── context/
│   │   ├── lib/
│   │   ├── pages/
│   │   ├── App.jsx
│   │   ├── main.jsx
│   │   └── index.css
│   ├── package.json
│   ├── vite.config.js
│   └── tailwind.config.js
├── server/                        # Express backend
│   ├── config/
│   ├── controllers/
│   ├── middleware/
│   ├── models/
│   ├── routes/
│   ├── scripts/
│   ├── services/
│   ├── tests/
│   ├── utils/
│   ├── app.js
│   ├── server.js
│   ├── package.json
│   └── .env.example
├── README.md
└── .gitignore
```

---

## Technologies used

### Frontend
- React 19
- Vite
- React Router
- Tailwind CSS
- Recharts
- Lucide React
- Axios
- React Hot Toast

### Backend
- Node.js
- Express
- MongoDB + Mongoose
- JWT authentication
- bcryptjs
- Joi validation
- Helmet and CORS
- Nodemailer for OTP email flow

---

## Typical user workflows

### Warehouse operator flow
1. Log in to the company workspace.
2. View assigned warehouses and stock availability.
3. Create or validate a receipt, delivery, transfer, or adjustment.
4. Review ledger entries and serial/lot details.
5. Submit physical stock counts for review.

### Manager flow
1. Review the executive dashboard and KPI cards.
2. Monitor low-stock thresholds, open purchase orders, and outstanding invoices.
3. Approve pending warehouse transfers and stock count variances.
4. Monitor stock aging and FIFO valuation.

### Admin flow
1. Create company and workspace structure.
2. Add team members and assign permissions by warehouse.
3. Define warehouse network and operational policies.
4. Maintain company billing settings and user access controls.

---

## Environment variables

Create a backend environment file at `server/.env`:

```env
PORT=5000
NODE_ENV=development
MONGO_URI=mongodb://127.0.0.1:27017/karkhanaflow?replicaSet=rs0
JWT_SECRET=<strong-random-non-placeholder-secret>

# Optional: SMTP for password reset / invite OTP emails
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=your_email@gmail.com
SMTP_PASS=your_app_password

# Optional: Google OAuth
GOOGLE_CLIENT_ID=

# Optional: Seed script demo login email (never used automatically by runtime tests)
DEMO_USER_EMAIL=
```

> **Startup validation:** `JWT_SECRET` has **no** default fallback. Placeholder strings (`secret`, `your_jwt_secret_key_here`, `changeme`, `default`) or empty values fail validation cleanly via `server/config/env.js`. In `NODE_ENV=production`, both `JWT_SECRET` and `MONGO_URI` are mandatory at boot.

Create a frontend environment file at `client/.env`:

```env
VITE_API_BASE_URL=http://localhost:5000/api/v1
VITE_GOOGLE_CLIENT_ID=
```

---

## Database requirements

- **MongoDB Replica Set Required:** Stock-mutating workflows (receipts, deliveries, transfers, stock count approvals, invoice dispatches, purchase-order receipts, and customer returns) use multi-document ACID transactions via `runWithTransaction` in `server/services/inventory.service.js`.
- If connected to a **standalone** MongoDB instance without replica-set transactions, these operations intentionally abort before modifying records and return HTTP `503`. Use MongoDB Atlas or a local single-node replica set (`rs.initiate()`).
- **Automated Integration Tests:** `npm test` in `server/` provisions an isolated in-memory replica set (`MongoMemoryReplSet` via `mongodb-memory-server` in `server/tests/testDb.js`) and never connects to your production `MONGO_URI`.

---

## Verified setup, build & test steps

### 1. Clone and install dependencies

```bash
git clone https://github.com/sakshamgoel2106/stock_sense-odoo-hackthon.git
cd stock_sense-odoo-hackthon

cd server && npm install
cd ../client && npm install
```

### 2. Run isolated backend integration tests

```bash
cd server
npm test
```

Runs Jest (`jest --runInBand --detectOpenHandles`) against an isolated `MongoMemoryReplSet`, setting explicit test-only JWT configuration in `server/tests/setupEnv.js`.

### 3. Run frontend lint & production build

```bash
cd client
npm run lint
npm run build
```

- `npm run lint` runs `oxlint`.
- `npm run build` outputs the production static bundle to `client/dist/`.

### 4. Run locally in development or preview mode

```bash
# Terminal 1 (Backend on :5000)
cd server
npm run dev

# Terminal 2 (Frontend dev on :5173 or preview built dist)
cd client
npm run dev
# Or serve production build: npx vite preview --port 5173
```

---

## Migrations & Upgrading Existing StockSense Data

- **Backward Compatibility:** Existing `Company`, `Product`, `Warehouse`, `Stock`, `StockLayer`, `Operation`, `Invoice`, and `StockLedger` records remain intact without destructive rewrites. Products missing `trackingMode` operate cleanly as `QUANTITY`-tracked items, while historical `StockLedger` entries and `Invoice` references remain queryable.
- **Company-Scoped Index Migration (`server/scripts/migrateCompanyIndexes.js`):** Aligns `Product` (`{ company: 1, sku: 1 }`) and `Warehouse` (`{ company: 1, code: 1 }`) unique indexes away from legacy `owner`-scoped indexes:
  1. Run a **read-only duplicate-detection dry run** (`inspectCompanyIndexMigration`) before replacing any indexes:
     ```bash
     cd server
     node scripts/migrateCompanyIndexes.js
     ```
  2. Resolve any reported `missingCompanyCount` or `duplicateGroups` manually — the script never silently merges or deletes records.
  3. Only once `safeToApply` is true, apply index replacement explicitly against a verified non-production backup first:
     ```bash
     node scripts/migrateCompanyIndexes.js --apply
     ```
- **Legacy Owner-to-Company Backfill (`server/scripts/migrateCompanyData.js`):** Links pre-tenancy records to a company workspace; inspect and run only after backing up your target database.
- **Enterprise Settings & Membership Backfill (`server/scripts/migrateEnterpriseSettingsAndMemberships.js`):** Non-destructively backfills `Company.registeredAddress`, `billingSettings` defaults, and `Membership.warehouseAccessMode` (`SELECTED` when explicit warehouses exist, else `ALL`) + `joinedAt` without overwriting existing values or historical invoice snapshots:
  ```bash
  cd server
  node scripts/migrateEnterpriseSettingsAndMemberships.js          # Read-only dry run
  node scripts/migrateEnterpriseSettingsAndMemberships.js --apply  # Apply idempotently
  ```
- **Legacy Reservation & Service Job Reconciliation (`server/scripts/reconcileAndReleaseReservations.js`, `server/scripts/reconcileServiceJobs.js`):** Dry-run/read-only inspection scripts for environments upgrading from earlier versions that created reservations or service jobs.

---

## Demo Instructions

1. **Seed Isolated Demo Data (Optional local DB only — never point at production Atlas):**
   ```bash
   cd server
   npm run seed
   ```
2. **Walkthrough Flows to Verify:**
   - **Onboarding & Presets:** Create a new company (`/onboarding`) choosing an industry profile (`Retail`, `Grocery/Food`, `Electronics`, `Wholesale/Distribution`, `Industrial Supply & Stock`, `Spares & Parts Trade`, or `Custom`) and preview its defaults.
   - **Variants & Barcodes:** Create product variants (e.g., Blue Shirt Sizes `M` and `L`) with distinct SKUs/barcodes or import via Spreadsheet Import, then scan barcodes on `/receipts/new` and `/deliveries/new`.
   - **Serial & Lot/FEFO Tracking:** Receive serial-tracked items (e.g. two unique serials) or lot-tracked batches (two expiry dates), verify `/serials` and `/lots` history, dispatch via FEFO, and record customer returns (`SELLABLE` vs `INSPECTION`).
   - **Purchase Orders & Suppliers:** Create supplier + draft PO (`/purchase-orders`) -> Approve -> Receive partial (e.g. `60` of `100` -> `40` outstanding) -> Cancel remaining or Receive remainder -> inspect linked `PO-*` refs in `/ledger`.
   - **Deliveries & GST Invoices:** Dispatch goods via `/deliveries/new`, optionally generate a GST Tax Invoice, record full or partial payments on `/invoices`, and download GST Invoice / Payment Receipt PDFs.
   - **Stock Counting:** Create a blind count session (`/audits`), record physical quantities, review variance and approve to post ledger adjustments atomically.

---

## Known Limitations

1. **Accounting Valuation Method:** `FIFO` is the only active accounting valuation method; Weighted Average Cost (AVCO) was removed from UI options until backend calculation layers are implemented.
2. **Replica Set Dependency:** Stock transactions cannot run on a standalone single-instance `mongod`; deployments must use MongoDB Atlas or a replica-set configuration (`rs.initiate()`).
3. **Frontend Static Analysis Warnings:** `npm run lint` (`oxlint`) passes with `0` errors but currently reports non-blocking unused-import and `react/set-state-in-effect` / `exhaustive-deps` warnings across legacy pages.
4. **Live Browser E2E Verification:** Interactive Chrome verification requires a running Chrome session with DevTools remote debugging enabled (`DevToolsActivePort`); when headless browser attachment is unavailable, workflow coverage relies on backend Supertest + `MongoMemoryReplSet` integration suites.
5. **Legacy URLs:** Production hosting/repository links listed below still retain historical `stock-sense` naming until dedicated KarkhanaFlow endpoints are deployed.

---

## Deployment notes

Keep releases local until explicitly ready to deploy. Hosted infrastructure compatibility:

- Frontend: Vercel or Netlify (`client/dist`)
- Backend: Render, Railway, or Node 18+ host (`NODE_ENV=production`)
- Database: MongoDB Atlas (replica-set enabled by default)

---

## Key operational benefits

KarkhanaFlow is valuable because it solves the gap between raw inventory data and actionable management decisions. It helps organizations:

- avoid stockouts before they escalate
- move inventory to the right place faster
- maintain financial accuracy through valuation logic
- preserve traceability in every commodity movement
- support multi-warehouse transfers with approval governance
- operate an inventory network with secure team access
- provide clean GST billing, receipts, and FIFO cost valuation

---

## Future-ready positioning

This project is structured as a reliable operational inventory and billing platform focused on:

- clean multi-warehouse stock operations
- purchasing, suppliers, and goods receipt tracking
- GST invoicing, payments, and customer returns
- serial, lot/expiry (FEFO), and FIFO valuation accuracy

---

## Project status

KarkhanaFlow is implemented as a multi-tenant inventory, purchasing, sales, and billing management platform with company onboarding, warehouse management, stock operations, GST invoices and payments, stock aging, FIFO valuation, and physical stock counting workflows.

---

## License

This project is provided for educational, demo, and portfolio use unless otherwise specified by the repository owner.

## Links & Legacy Hosted URLs

These hosted endpoints and repository links still carry the original `stock-sense` / `stock_sense` names from the hackathon release and remain active until replacement KarkhanaFlow deployments are provisioned:

- **GitHub Repository** (used in `README.md` clone instructions): https://github.com/sakshamgoel2106/stock_sense-odoo-hackthon
- **Live Frontend (Vercel)** (used in `README.md` links): https://stock-sense-odoo-hackthon-iv5r.vercel.app/
- **Backend API (Vercel)** (used in `README.md` links; configure `VITE_API_BASE_URL` in `client/.env` if pointing a build to it): https://stock-sense-odoo-hackthon.vercel.app/api/v1
- **Demo Video**: https://youtu.be/dGGIwiUV6Ug?si=wz78s3EJzpOxL99k
