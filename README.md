# KarkhanaFlow

> **Inventory for shops, warehouses, workshops, and factories.**

KarkhanaFlow is a multi-location inventory and business management platform for shops, warehouses, workshops and manufacturing businesses. It combines a full-stack MERN architecture with deterministic operational and financial workflows including demand forecasting, rule-based replenishment, inter-warehouse transfer optimization, what-if scenario planning, custody-aware stock aging, and FIFO-based valuation.

> *Project origin:* KarkhanaFlow began as **StockSense** during a hackathon and is now evolving into a configurable inventory platform across industries while preserving existing data and API compatibility.

This project is designed for real-world B2B, retail, workshop, and distribution operations where inventory is not just a count, but a live operational, financial, and decision-making asset.

## Why KarkhanaFlow exists

Most inventory systems stop at basic stock counts. KarkhanaFlow goes further by giving teams a single operational layer for:

- managing warehouses and team access across locations
- tracking stock movement in real time
- protecting cash through smarter replenishment decisions
- reducing inventory risk before it becomes a stockout
- preserving accurate financial inventory values with FIFO logic
- enabling inventory audits, approvals, reservations, and transfer governance
- planning reorders and stock transfers from historical ledger demand metrics

This makes it useful not only for warehouse teams but also for operations managers, finance teams, and leadership who need visibility over both stock health and business risk.

---

## Core value proposition / USP

### 1. Multi-warehouse operational control
The system is built around a multi-hub network model. Businesses can manage multiple warehouses, assign them to teams, restrict user visibility by warehouse, and run stock movement across the network without losing control over permissions or accountability.

### 2. Multi-tenant company architecture
Each company operates in its own isolated workspace. The backend applies a tenant-aware plugin that scopes data by company and ownership, which helps enforce business separation and privacy for teams managing multiple organizations or entities.

### 3. Intelligent replenishment and shortage prevention
KarkhanaFlow does not just show current stock; it evaluates risk categories like critical shortage, high risk, reorder soon, and excess inventory using demand trends, lead time, safety stock thresholds, and stock movement history. That turns stock data into operational decisions.

### 4. Transfer optimization instead of unnecessary buying
The platform identifies surplus stock in one warehouse and shortage risk in another, then calculates whether an inter-warehouse transfer is faster, safer, and cheaper than reordering from suppliers. It preserves source safety stock and recommends transfer quantities before approvals are processed.

### 5. FIFO-based stock aging and valuation
The system tracks stock layers by receipt and age, allowing it to calculate inventory value using remaining quantity and unit cost. This improves financial reporting and helps managers understand what is aging, what is moving, and what is at risk of obsolescence or write-down.

### 6. Unified stock planning and forecasting
A dedicated Stock Planning & Forecasting module (`client/src/pages/StockForecasting.jsx`, backed by `/api/v1/planning`) calculates:

- Average Daily Usage (ADU) across selectable velocity windows (7, 30, 90 days)
- Moving average, weighted moving average, and exponential smoothing demand forecasts with backtest MAE/WAPE metrics
- Days of runway, reorder levels, safety stock buffers, and supplier lead-time shortage alerts
- Read-only what-if simulations comparing no action, supplier purchasing, and inter-warehouse transfers

### 7. Approval-ready transfer governance
For sensitive warehouse movements, the workflow supports approval states such as pending, approved, and rejected. This lets managers validate transfers before stock changes are finalized, which is critical in regulated or operationally sensitive distribution environments.

### 8. Audit-ready inventory operations
Every validated stock movement is recorded in a stock ledger, and audits can be performed by product and warehouse. This ensures traceability from warehouse movements to inventory verification and reconciliation.

### 9. Finance and operations alignment
KarkhanaFlow connects inventory health to business value by combining product cost, warehouse value, and movement history. It supports the practical need to manage both stock level and financial exposure in one place.

---

## What this project delivers

KarkhanaFlow is built as a full-stack inventory management and intelligence platform with the following business and technical goals:

- reduce stockouts and emergency purchasing
- improve warehouse utilization across regions
- optimize transfer decisions between facilities
- strengthen stock traceability and ledger accountability
- support inventory audits and cycle counts
- give leadership a single dashboard for risk and financial visibility
- keep access secure through multi-role company-based permissions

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
- reorder threshold and safety logic
- unit of measure
- lead time and reorder strategy
- active/archive lifecycle status

This provides the master data foundation for purchasing, operations, and forecasting.

### 4. Warehouse management
Each warehouse stores:

- warehouse code and name
- geographic location
- transfer costs and transit times
- active/inactive state

This makes it easy to model regional or branch-level network operations and evaluate transfer efficiency across them.

### 5. Stock overview and real-time balance visibility
The system tracks stock balances by product and warehouse, showing:

- current quantity
- reserved quantity
- availability after reservations
- product hierarchy and warehouse distribution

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

These are particularly useful during cycle counts and physical verification.

### 10. Reservation management
Reservations ensure inventory is held for future fulfillment without immediately reducing actual available stock. The model supports:

- reservation creation against a warehouse and product
- availability checks before reserving
- reservation cancellation
- fulfillment workflows

This is useful for sales orders, production planning, or high-priority outbound assignments.

### 11. Stock ledger and audit trail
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

### 14. Demand forecasting and replenishment
KarkhanaFlow tracks demand patterns from delivery history and evaluates replenishment risk. It estimates:

- lead-time demand
- stock runway
- safety thresholds
- reorder urgency
- days until stockout

This gives operations teams a practical early warning system before critical shortfalls occur.

### 15. Transfer opportunity optimization
The intelligence layer identifies when it is smarter to move surplus stock from a warehouse with excess to a warehouse with shortage. It evaluates:

- source surplus quantity
- destination risk level
- transfer cost
- transit days
- supplier lead time comparison
- capital preserved through transfer decisions

This reduces unnecessary procurement costs and protects working capital.

### 16. What-if simulation
Users can test scenarios such as:

- increased demand over a horizon
- custom quantity fluctuations
- reduced stock for a particular product
- warehouse-specific shortage conditions

This makes it easier to evaluate operational decisions before placing purchase orders or approving moves.

### 17. Manufacturing BOMs, production runs, and service repair jobs
The platform supports structured Bills of Materials (BOMs) and transactional production runs that consume raw materials, record production wastage, and receive finished goods together, alongside repair jobs for issuing spare parts, tracking consumed spares, and returning unused components.

### 18. Invoices and commercial operations
The app includes invoice management for commercial transactions, including invoice number generation, payment status handling, and invoice-level linking to stock movements for operational traceability.

### 19. Audits and reconciliation
Audit workflows let teams compare expected stock vs counted stock, record variances, and review or re-count when discrepancies emerge. This is especially valuable in physical inventory verification projects.

### 20. Team and company management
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

The client is organized by features such as dashboard, products, warehouses, receipts, deliveries, transfers, audits, billing/payments, production/service jobs, stock planning & forecasting, and settings.

### Backend
The backend is built with Node.js and Express. It handles:

- authentication and authorization
- multi-company workspace logic
- inventory validation and movement processing
- repository layer and schemas via Mongoose
- tenant-scoped queries
- stock planning, forecasting, transfer optimization, and reporting endpoints

### Database design
MongoDB is the system’s primary persistence layer. The app models high-level domain entities such as:

- User
- Company
- Membership
- Invitation
- Product
- Warehouse
- Stock
- Operation
- StockLayer
- StockLedger
- Reservation
- Audit
- Invoice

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

### Stock Planning & Forecasting layer (`/api/v1/planning`)
- moving average, weighted moving average, and exponential smoothing demand forecasting (`server/services/forecasting.service.js`)
- rule-based replenishment recommendation engine (`server/services/replenishment.service.js`)
- inter-warehouse transfer feasibility optimizer (`server/services/transferOptimizer.service.js`)
- read-only what-if scenario simulator (`server/services/simulation.service.js`)
- company- and warehouse-scoped in-memory cache (`server/services/planningCache.service.js`)
- legacy non-AI `/api/v1/intelligence/*` read/planning endpoints remain aliased for backward compatibility without conversational chat routes

---

## Typical user workflows

### Warehouse operator flow
1. Log in to the company workspace.
2. View assigned warehouses and stock availability.
3. Create or validate a receipt, delivery, transfer, or adjustment.
4. Review ledger entries and stock info.
5. Confirm inventory status during audit or cycle count tasks.

### Manager flow
1. Review the executive dashboard and KPI cards.
2. See critical stockout risks and transfer opportunities in Stock Planning & Forecasting.
3. Approve pending warehouse transfers.
4. Monitor aging, valuation, and excess inventory.
5. Run what-if scenarios before issuing supplier purchase orders.

### Admin flow
1. Create company and workspace structure.
2. Add team members and assign permissions by warehouse.
3. Define warehouse network and operational policies.
4. Review enterprise-level risk and operating performance.
5. Maintain settings and user access controls.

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

- **MongoDB Replica Set Required:** Stock-mutating workflows (receipts, deliveries, transfers, reservation fulfillment, audit approvals, invoice dispatches, purchase-order receipts, production runs, and service-job part issues/returns) use multi-document ACID transactions via `runWithTransaction` in `server/services/inventory.service.js`.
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

---

## Demo Instructions

1. **Seed Isolated Demo Data (Optional local DB only — never point at production Atlas):**
   ```bash
   cd server
   npm run seed
   ```
2. **Walkthrough Flows to Verify:**
   - **Onboarding & Presets:** Create a new company (`/onboarding`) choosing `Retail`, `Grocery/Food`, `Electronics`, `Wholesale/Distribution`, `Manufacturing`, `Service/Repair`, or `Custom` and preview its defaults.
   - **Variants & Barcodes:** Create product variants (e.g., Blue Shirt Sizes `M` and `L`) with distinct SKUs/barcodes or import via Spreadsheet Import, then scan barcodes on `/receipts/new` and `/deliveries/new`.
   - **Serial & Lot/FEFO Tracking:** Receive serial-tracked items (e.g. two unique serials) or lot-tracked batches (two expiry dates), verify `/serials` and `/lots` history, dispatch via FEFO, and record customer returns (`SELLABLE` vs `INSPECTION`).
   - **Purchase Orders & Suppliers:** Create supplier + draft PO (`/purchase-orders`) -> Approve -> Receive partial (e.g. `60` of `100` -> `40` outstanding) -> Cancel remaining or Receive remainder -> inspect linked `PO-*` refs in `/ledger`.
   - **Manufacturing & Service Workflows:** Define a BOM and execute a Production Run (`/production`) to consume raw materials + wastage and receive finished goods in one transaction; or open a Repair Job (`/service-jobs`), issue spares to a technician, record parts used, and return unused parts back into warehouse stock.
   - **Unavailable / Reserved Material Guard:** Reserve units on `/reservations`, then attempt a delivery, production run, or service issue exceeding `On-Hand - Reserved` to confirm atomic rejection (`400`) with zero partial stock changes.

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
- operate an inventory network with secure team access
- make better decisions from deterministic forecasting and clear replenishment math

---

## Future-ready positioning

This project is not just a CRUD inventory tool. It is structured as an operational platform with the foundations needed for:

- ERP-like inventory workflows
- multi-location control tower views
- rule-based replenishment and transfer optimization
- purchase planning integration
- broader analytics across procurement, distribution, manufacturing, and finance

It is a strong base for a real-world stock and supply chain system that can grow from warehouse operations into a larger inventory management platform.

---

## Project status

KarkhanaFlow is implemented as a multi-feature inventory and business management application with company onboarding, warehouse management, stock operations, valuation, stock planning and forecasting, transfer optimization, GST invoice and payment support, production/BOM, service jobs, and audit workflows.

---

## License

This project is provided for educational, demo, and portfolio use unless otherwise specified by the repository owner.

## Links & Legacy Hosted URLs

These hosted endpoints and repository links still carry the original `stock-sense` / `stock_sense` names from the hackathon release and remain active until replacement KarkhanaFlow deployments are provisioned:

- **GitHub Repository** (used in `README.md` clone instructions): https://github.com/sakshamgoel2106/stock_sense-odoo-hackthon
- **Live Frontend (Vercel)** (used in `README.md` links): https://stock-sense-odoo-hackthon-iv5r.vercel.app/
- **Backend API (Vercel)** (used in `README.md` links; configure `VITE_API_BASE_URL` in `client/.env` if pointing a build to it): https://stock-sense-odoo-hackthon.vercel.app/api/v1
- **Demo Video**: https://youtu.be/dGGIwiUV6Ug?si=wz78s3EJzpOxL99k
