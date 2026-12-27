import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INVOICE_STATUSES,
  getInvoiceFinancialSummary,
  formatINR,
} from '../src/lib/invoiceUtils.js';

test('getInvoiceFinancialSummary satisfies all 8 centralized invoice & decimal precision rules', () => {
  // Test 1: Invoice 1000, Payment 400, Credit 100 => Outstanding 500
  const t1 = getInvoiceFinancialSummary({
    totalAmount: 1000,
    creditAdjustments: 100,
    status: INVOICE_STATUSES.PARTIALLY_PAID,
    payments: [{ amount: 400, status: 'SUCCESS' }],
  });
  assert.equal(t1.effectiveInvoiceTotal, 900);
  assert.equal(t1.settledPaidAmount, 400);
  assert.equal(t1.outstandingAmount, 500);
  assert.equal(t1.canCollectPayment, true);

  // Test 2: Invoice 500.75, Payment 0 => Outstanding 500.75
  const t2 = getInvoiceFinancialSummary({
    totalAmount: 500.75,
    status: INVOICE_STATUSES.SENT,
    payments: [],
  });
  assert.equal(t2.outstandingAmount, 500.75);
  assert.equal(formatINR(t2.outstandingAmount), '₹500.75');

  // Test 3: Invoice 1250.50, Payment 250.25 => Outstanding 1000.25
  const t3 = getInvoiceFinancialSummary({
    totalAmount: 1250.5,
    status: INVOICE_STATUSES.PARTIALLY_PAID,
    payments: [{ amount: 250.25, status: 'SUCCESS' }],
  });
  assert.equal(t3.outstandingAmount, 1000.25);

  // Test 4: Fully paid 1000 => Outstanding 0 & payment collection disabled
  const t4 = getInvoiceFinancialSummary({
    totalAmount: 1000,
    status: INVOICE_STATUSES.PAID,
    payments: [{ amount: 1000, status: 'SUCCESS' }],
  });
  assert.equal(t4.outstandingAmount, 0);
  assert.equal(t4.collectibleAmount, 0);
  assert.equal(t4.canCollectPayment, false);
  assert.equal(t4.isFullyPaid, true);

  // Test 5: Draft invoice 500 => collectible & outstanding 0
  const t5 = getInvoiceFinancialSummary({
    totalAmount: 500,
    status: INVOICE_STATUSES.DRAFT,
    payments: [],
  });
  assert.equal(t5.outstandingAmount, 0);
  assert.equal(t5.collectibleAmount, 0);
  assert.equal(t5.canCollectPayment, false);

  // Test 6: Cancelled invoice 2000 => collectible & outstanding 0
  const t6 = getInvoiceFinancialSummary({
    totalAmount: 2000,
    status: INVOICE_STATUSES.CANCELLED,
    payments: [],
  });
  assert.equal(t6.outstandingAmount, 0);
  assert.equal(t6.collectibleAmount, 0);
  assert.equal(t6.canCollectPayment, false);

  // Test 7: Successful 300 + Bounced 200 on 1000 => Outstanding 700
  const t7 = getInvoiceFinancialSummary({
    totalAmount: 1000,
    status: INVOICE_STATUSES.PARTIALLY_PAID,
    payments: [
      { amount: 300, status: 'SUCCESS' },
      { amount: 200, status: 'BOUNCED' },
    ],
  });
  assert.equal(t7.settledPaidAmount, 300);
  assert.equal(t7.outstandingAmount, 700);

  // Test 8: Successful 700 + Credit 300 on 1000 => Outstanding 0
  const t8 = getInvoiceFinancialSummary({
    totalAmount: 1000,
    creditAdjustments: 300,
    status: INVOICE_STATUSES.PAID,
    payments: [{ amount: 700, status: 'SUCCESS' }],
  });
  assert.equal(t8.outstandingAmount, 0);
  assert.equal(t8.isFullyPaid, true);
  assert.equal(t8.canCollectPayment, false);

  // Pending clearance reserves collectible balance against duplicate payment
  const pendingCheck = getInvoiceFinancialSummary({
    totalAmount: 1000,
    status: INVOICE_STATUSES.SENT,
    payments: [
      { amount: 400, status: 'SUCCESS' },
      { amount: 600, status: 'PENDING_CLEARANCE' },
    ],
  });
  assert.equal(pendingCheck.outstandingAmount, 600);
  assert.equal(pendingCheck.pendingClearanceAmount, 600);
  assert.equal(pendingCheck.collectibleAmount, 0);
  assert.equal(pendingCheck.canCollectPayment, false);
});
