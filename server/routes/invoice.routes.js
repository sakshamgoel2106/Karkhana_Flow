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

const { protect, requireCompany, authorize } = require('../middleware/auth.middleware');
const { validate, validateObjectIds } = require('../middleware/validate.middleware');
const { invoiceSchemas } = require('../validations/schemas');

router.use(protect);
router.use(requireCompany);
router.param('id', validateObjectIds('id'));
router.param('operationId', validateObjectIds('operationId'));
router.param('paymentId', validateObjectIds('paymentId'));

router.get('/stats', getInvoiceStats);
router.get('/reconciliation', authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), getPaymentReconciliationReport);
router.get('/payments/all', getAllPayments);
router.get('/', getInvoices);
router.post('/', authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), validate(invoiceSchemas.create), createInvoice);
router.post('/from-delivery/:operationId', authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER', 'WORKER'), createInvoiceFromDelivery);
router.get('/:id/pdf', downloadInvoicePdf);
router.get('/:id/payments/:paymentId/pdf', downloadReceiptPdf);
router.get('/:id', getInvoiceById);
router.put('/:id', authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), validate(invoiceSchemas.update), updateInvoice);
router.post('/:id/payment', authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), validate(invoiceSchemas.recordPayment), recordPayment);
router.patch('/:id/payments/:paymentId/clearance', authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), validate(invoiceSchemas.clearance), updatePaymentClearance);
router.put('/:id/status', authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), validate(invoiceSchemas.status), updateInvoiceStatus);

module.exports = router;
