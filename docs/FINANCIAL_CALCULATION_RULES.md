# KarkhanaFlow Financial Calculation Rules

## 1. Integer Paise Arithmetic

All monetary calculations use exact integer paise (`1 INR = 100 paise` via `toPaise()` / `fromPaise()`) in both the backend ([indianTaxAndValidation.js](file:///e:/BIG%20PROJECTS/stock_sense/server/utils/indianTaxAndValidation.js)) and frontend ([invoiceUtils.js](file:///e:/BIG%20PROJECTS/stock_sense/client/src/lib/invoiceUtils.js)). Two-decimal precision is preserved across billing statistics, invoice lists, details, payment drawers, PDF generation, and Excel exports (`formatINR`). Never truncate currency totals using `Math.round(paise / 100)`.

## 2. Canonical Invoice Statuses (`INVOICE_STATUSES`)

- `DRAFT`
- `SENT`
- `PARTIALLY_PAID`
- `PAID`
- `OVERDUE`
- `CANCELLED`

(Deprecated status strings such as `PARTIAL` are disallowed.)

## 3. Unified Formulas (`calculatePaymentBalanceState` / `getInvoiceFinancialSummary`)

Given an invoice:
- **`originalInvoiceTotal`** = `totalAmount` (non-negative paise)
- **`creditAdjustments`** = approved `creditAdjustments` (non-negative paise)
- **`effectiveInvoiceTotal`** = `max(0, originalInvoiceTotal - creditAdjustments)`
- **`settledPaidAmount`**:
  - When `payments[]` exists: sum of payments with `status === 'SUCCESS'` (or unset legacy status). `BOUNCED`, `REFUNDED`, and `PENDING_CLEARANCE` payments do **not** count as settled.
  - When `payments[]` is empty (historical summary records): fallback to `invoice.paidAmount`, capped by `effectiveInvoiceTotal`.
- **`pendingClearanceAmount`** = sum of payments with `status === 'PENDING_CLEARANCE'`.
- **`outstandingAmount`**:
  - For `DRAFT`, `CANCELLED`, or `PAID`: `0`.
  - Otherwise: `max(0, effectiveInvoiceTotal - settledPaidAmount)`.
- **`collectibleAmount`** (maximum additional collectible payment):
  - For `DRAFT`, `CANCELLED`, or `PAID`: `0`.
  - Otherwise: `max(0, outstandingAmount - pendingClearanceAmount)` (prevents double-collecting while cheques/DDs are awaiting clearance).
- **`canCollectPayment`** = `!isDraft && !isCancelled && !isPaid && collectiblePaise > 0`.

## 4. Dashboard & Reporting Aggregation (`GET /api/v1/invoices/stats`)

- `DRAFT` invoices are excluded from `totalBilled`, `totalPaid`, `totalOutstanding`, `pendingCount`, and `overdueCount`, and reported separately as `draftCount`.
- `CANCELLED` invoices are excluded from active billing and receivable totals.
- Overdue count includes issued unpaid invoices past `dueDate` with `outstandingPaise > 0`.
