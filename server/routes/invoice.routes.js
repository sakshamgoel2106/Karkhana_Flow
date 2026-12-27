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
const { validate, validateObjectIds } = require('../middleware/validate.middleware');
const { invoiceSchemas } = require('../validations/schemas');

router.use(protect);
router.use(requireCompany);
router.param('id', validateObjectIds('id'));
router.param('operationId', validateObjectIds('operationId'));
router.param('paymentId', validateObjectIds('paymentId'));

router.get('/stats', requirePermission('invoices.view'), getInvoiceStats);
router.get('/reconciliation', requirePermission('payments.reconcile'), getPaymentReconciliationReport);
router.get('/payments/all', requirePermission('payments.view'), getAllPayments);
router.get('/', requirePermission('invoices.view'), getInvoices);
router.post('/', requirePermission('invoices.create'), validate(invoiceSchemas.create), createInvoice);
router.post('/from-delivery/:operationId', requirePermission('invoices.createFromDelivery'), createInvoiceFromDelivery);
router.get('/:id/pdf', requirePermission('invoices.view'), downloadInvoicePdf);
router.get('/:id/payments/:paymentId/pdf', requirePermission('payments.view'), downloadReceiptPdf);
router.get('/:id', requirePermission('invoices.view'), getInvoiceById);
router.put('/:id', requirePermission('invoices.update'), validate(invoiceSchemas.update), updateInvoice);
router.post('/:id/payment', requirePermission('payments.create'), validate(invoiceSchemas.recordPayment), recordPayment);
router.patch('/:id/payments/:paymentId/clearance', requirePermission('payments.updateClearance'), validate(invoiceSchemas.clearance), updatePaymentClearance);
router.put('/:id/status', requireAnyPermission(['invoices.update', 'invoices.cancel']), validate(invoiceSchemas.status), updateInvoiceStatus);

module.exports = router;
