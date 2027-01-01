const express = require('express');
const router = express.Router();
const {
  getInvoices,
  getAllPayments,
  getInvoiceStats,
  getPaymentReconciliationReport,
  getInvoiceById,
  createInvoice,
  createInvoiceFromDelivery,
  updateInvoice,
  recordPayment,
  updatePaymentClearance,
  updateInvoiceStatus,
  downloadInvoicePdf,
  downloadReceiptPdf,
} = require('../controllers/invoice.controller');

const { protect, requireCompany } = require('../middleware/auth.middleware');
const { requirePermission, requireAnyPermission } = require('../middleware/permission.middleware');
const { createRateLimiter } = require('../middleware/rateLimit.middleware');
const { validate, validateObjectIds } = require('../middleware/validate.middleware');
const { invoiceSchemas } = require('../validations/schemas');

const readLimiter = createRateLimiter('INVENTORY_READ');
const invoiceWriteLimiter = createRateLimiter('INVOICE_WRITE');
const paymentWriteLimiter = createRateLimiter('PAYMENT_WRITE');
const exportLimiter = createRateLimiter('REPORT_EXPORT');

router.use(protect);
router.use(requireCompany);
router.use(createRateLimiter('GENERAL_API'));
router.param('id', validateObjectIds('id'));
router.param('operationId', validateObjectIds('operationId'));
router.param('paymentId', validateObjectIds('paymentId'));

router.get('/stats', readLimiter, requirePermission('invoices.view'), getInvoiceStats);
router.get('/reconciliation', readLimiter, requirePermission('payments.reconcile'), getPaymentReconciliationReport);
router.get('/payments/all', readLimiter, requirePermission('payments.view'), getAllPayments);
router.get('/', readLimiter, requirePermission('invoices.view'), getInvoices);
router.post('/', invoiceWriteLimiter, requirePermission('invoices.create'), validate(invoiceSchemas.create), createInvoice);
router.post('/from-delivery/:operationId', invoiceWriteLimiter, requirePermission('invoices.createFromDelivery'), createInvoiceFromDelivery);
router.get('/:id/pdf', exportLimiter, requirePermission('invoices.view'), downloadInvoicePdf);
router.get('/:id/payments/:paymentId/pdf', exportLimiter, requirePermission('payments.view'), downloadReceiptPdf);
router.get('/:id', readLimiter, requirePermission('invoices.view'), getInvoiceById);
router.put('/:id', invoiceWriteLimiter, requirePermission('invoices.update'), validate(invoiceSchemas.update), updateInvoice);
router.post('/:id/payment', paymentWriteLimiter, requirePermission('payments.create'), validate(invoiceSchemas.recordPayment), recordPayment);
router.patch('/:id/payments/:paymentId/clearance', paymentWriteLimiter, requirePermission('payments.updateClearance'), validate(invoiceSchemas.clearance), updatePaymentClearance);
router.put('/:id/status', invoiceWriteLimiter, requireAnyPermission(['invoices.update', 'invoices.cancel']), validate(invoiceSchemas.status), updateInvoiceStatus);

module.exports = router;
