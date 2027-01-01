const { operationChanged } = require('../sockets/events');
const asyncHandler = require('express-async-handler');
const mongoose = require('mongoose');
const Invoice = require('../models/Invoice');
const Operation = require('../models/Operation');
const Product = require('../models/Product');
const Company = require('../models/Company');
const MediaAsset = require('../models/MediaAsset');
const { fetchLogoBufferForPdf } = require('../services/imagekit.service');

async function resolveLogoAssetBuffer(invoice) {
  try {
    const rawUrl = invoice?.sellerSnapshot?.logoUrl || '';
    const filePath = invoice?.sellerSnapshot?.logoFilePath || '';
    const match = String(rawUrl).match(/\/api\/v1\/assets\/([0-9a-fA-F]{24})\/([0-9a-fA-F]{32})/);
    if (match) {
      const asset = await MediaAsset.findOne({ _id: match[1], accessToken: match[2] }).select('data').lean();
      if (asset?.data) {
        return Buffer.isBuffer(asset.data)
          ? asset.data
          : Buffer.from(asset.data?.buffer ? asset.data.buffer : asset.data);
      }
    }
    if (/^https?:\/\//i.test(rawUrl) || filePath) {
      return await fetchLogoBufferForPdf({ filePath, url: rawUrl });
    }
    if (invoice?.company?.billingSettings?.branding?.logoAssetId) {
      const asset = await MediaAsset.findById(invoice.company.billingSettings.branding.logoAssetId).select('data').lean();
      if (asset?.data) {
        return Buffer.isBuffer(asset.data)
          ? asset.data
          : Buffer.from(asset.data?.buffer ? asset.data.buffer : asset.data);
      }
    }
    return null;
  } catch {
    return null;
  }
}
const { validateOperation, runWithTransaction } = require('../services/inventory.service');
const { assertWarehouseOperational } = require('../services/warehouseLifecycle.service');
const { assertWarehouseAccess, applyWarehouseFilter } = require('../middleware/auth.middleware');
const { generateNextDocumentNumber } = require('../services/documentNumber.service');
const { AppError } = require('../utils/appError');
const {
  resolveIndianState,
  normalizeCustomerPayload,
  toPaise,
  fromPaise,
  hasMoreThanTwoDecimals,
  computePlaceOfSupply,
  calculateAuthoritativeInvoice,
  calculatePaymentBalanceState,
  computeInvoiceFinancialSummary,
  numberToIndianWords,
} = require('../utils/indianTaxAndValidation');
const { buildInvoicePdfBuffer, buildReceiptPdfBuffer } = require('../utils/pdfDocumentGenerator');
const { buildSellerSnapshot } = require('../utils/companySanitizer');
const { hasPermission } = require('../utils/permissionService');
const { recordCompanyActivity } = require('../utils/activityLogger');
const { respondWithCache } = require('../middleware/cache.middleware');
const { CACHE_GROUPS, invalidateByMutation } = require('../services/cache/cache.service');

function sanitizeInvoiceForViewer(invoiceDoc, canViewPayments) {
  if (!invoiceDoc) return invoiceDoc;
  const plain = invoiceDoc.toObject ? invoiceDoc.toObject() : { ...invoiceDoc };
  const financialSummary = computeInvoiceFinancialSummary(plain);

  if (canViewPayments) {
    return {
      ...plain,
      financialSummary,
    };
  }

  const { payments: _p, paymentReference: _pr, bankName: _bn, payerDetails: _pd, ...rest } = plain;
  const {
    settledPaidAmount: _sp,
    pendingClearanceAmount: _pc,
    ...publicSummary
  } = financialSummary;
  return {
    ...rest,
    financialSummary: publicSummary,
  };
}

async function resolveInvoiceLineProducts(companyId, rawItems, session = null) {
  const productIds = [...new Set(rawItems.map((i) => String(i.product)).filter(Boolean))];
  const products = await Product.find({
    _id: { $in: productIds },
    company: companyId,
  })
    .select('name sku hsnCode unitOfMeasure prices status')
    .session(session)
    .lean();

  const productMap = new Map(products.map((p) => [String(p._id), p]));
  for (const pid of productIds) {
    if (!productMap.has(pid)) {
      throw new AppError('One or more selected products were not found in your active company.', {
        statusCode: 404,
        code: 'PRODUCT_NOT_FOUND',
      });
    }
  }

  return rawItems.map((item) => {
    const prod = productMap.get(String(item.product));
    const defaultSellingPrice = prod?.prices?.[0]?.amount ?? 0;
    const explicitPrice =
      item.unitPrice !== undefined && item.unitPrice !== null && item.unitPrice !== ''
        ? Number(item.unitPrice)
        : defaultSellingPrice;

    return {
      product: prod._id,
      name: item.name ? String(item.name).trim() : prod.name,
      sku: item.sku !== undefined && item.sku !== '' ? String(item.sku).trim() : (prod.sku || ''),
      hsnCode: item.hsnCode !== undefined && item.hsnCode !== '' ? String(item.hsnCode).trim().toUpperCase() : (prod.hsnCode || ''),
      unitOfMeasure: item.unitOfMeasure || prod.unitOfMeasure || 'Units',
      quantity: Number(item.quantity),
      unitPrice: explicitPrice,
      taxRate: item.taxRate !== undefined && item.taxRate !== null ? Number(item.taxRate) : 18,
      discount: item.discount !== undefined && item.discount !== null ? Number(item.discount) : 0,
      discountType: item.discountType,
    };
  });
}

function populateInvoiceQuery(query) {
  return query
    .populate('company', 'name code gstin address city state pincode phone email billingSettings')
    .populate('sourceWarehouse', 'name code location address')
    .populate('items.product', 'name sku hsnCode prices unitOfMeasure trackingMode variantAttributes')
    .populate('operation', 'type deliveryNumber deliveryDate deliveryMode status validatedAt')
    .populate('createdBy', 'name email')
    .populate('payments.recordedBy', 'name email');
}

// @desc    Get all invoices with filters
// @route   GET /api/v1/invoices
// @access  Private
const getInvoices = asyncHandler(async (req, res) => {
  const companyId = req.company ? req.company._id : null;
  const { status, search, warehouse, startDate, endDate } = req.query;

  const query = {};
  if (companyId) query.company = companyId;

  if (status && status !== 'ALL') {
    if (status === 'OVERDUE') {
      query.status = { $in: ['SENT', 'PARTIALLY_PAID', 'OVERDUE'] };
      query.dueDate = { $lt: new Date() };
    } else {
      query.status = status;
    }
  }

  const warehouseFilter = applyWarehouseFilter(req, warehouse || null, false);
  if (warehouseFilter !== undefined) {
    query.sourceWarehouse = warehouseFilter;
  }

  if (startDate || endDate) {
    query.invoiceDate = {};
    if (startDate) query.invoiceDate.$gte = new Date(startDate);
    if (endDate) {
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      query.invoiceDate.$lte = end;
    }
  }

  if (search && String(search).trim()) {
    const esc = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    query.$or = [
      { invoiceNumber: { $regex: esc, $options: 'i' } },
      { 'customer.name': { $regex: esc, $options: 'i' } },
      { 'customer.companyName': { $regex: esc, $options: 'i' } },
      { 'customer.phone': { $regex: esc, $options: 'i' } },
      { 'customer.gstin': { $regex: esc, $options: 'i' } },
    ];
  }

  const canViewPayments = hasPermission(req, 'payments.view');
  const hasHighCardinalitySearch = Boolean(search && String(search).trim());
  return respondWithCache({
    req,
    res,
    module: 'invoices',
    resource: 'list',
    group: CACHE_GROUPS.INVOICES,
    ttlSeconds: 30,
    isCacheable: !hasHighCardinalitySearch,
    relevantPermissions: ['payments.view'],
    query: { status, warehouse, startDate, endDate },
    loader: async () => {
      const invoices = await populateInvoiceQuery(Invoice.find(query)).sort({ invoiceDate: -1, createdAt: -1 });
      return invoices.map((inv) => sanitizeInvoiceForViewer(inv, canViewPayments));
    },
  });
});

// @desc    Get all payment records across all invoices
// @route   GET /api/v1/invoices/payments/all
// @access  Private
const getAllPayments = asyncHandler(async (req, res) => {
  const companyId = req.company ? req.company._id : null;
  const { search, paymentMethod, startDate, endDate } = req.query;

  const query = { 'payments.0': { $exists: true } };
  if (companyId) query.company = companyId;
  const warehouseFilter = applyWarehouseFilter(req, null, false);
  if (warehouseFilter !== undefined) {
    query.sourceWarehouse = warehouseFilter;
  }

  const hasHighCardinalitySearch = Boolean(search && String(search).trim());
  return respondWithCache({
    req,
    res,
    module: 'invoices',
    resource: 'payments_all',
    group: CACHE_GROUPS.PAYMENT_SUMMARIES,
    ttlSeconds: 30,
    isCacheable: !hasHighCardinalitySearch,
    query: { paymentMethod, startDate, endDate },
    loader: async () => {
      const invoices = await Invoice.find(query)
        .populate('sourceWarehouse', 'name code')
        .populate('payments.recordedBy', 'name email')
        .select('invoiceNumber invoiceDate customer totalAmount paidAmount creditAdjustments status payments sourceWarehouse sellerSnapshot');

      const allPayments = [];

      for (const inv of invoices) {
        const balanceState = calculatePaymentBalanceState(inv);
        for (const p of inv.payments || []) {
          let matches = true;

          if (paymentMethod && paymentMethod !== 'ALL' && p.paymentMethod !== paymentMethod) {
            matches = false;
          }

          if (startDate && new Date(p.paymentDate) < new Date(startDate)) {
            matches = false;
          }

          if (endDate) {
            const end = new Date(endDate);
            end.setHours(23, 59, 59, 999);
            if (new Date(p.paymentDate) > end) matches = false;
          }

          if (search && String(search).trim()) {
            const s = search.trim().toLowerCase();
            const inReceipt = p.receiptNumber?.toLowerCase().includes(s);
            const inRef = p.transactionReference?.toLowerCase().includes(s) || p.chequeNumber?.toLowerCase().includes(s);
            const inBank = p.bankName?.toLowerCase().includes(s);
            const inCust = (inv.customer?.companyName || inv.customer?.name || '').toLowerCase().includes(s);
            const inInv = inv.invoiceNumber?.toLowerCase().includes(s);
            if (!inReceipt && !inRef && !inBank && !inCust && !inInv) {
              matches = false;
            }
          }

          if (matches) {
            allPayments.push({
              _id: p._id,
              receiptNumber: p.receiptNumber,
              invoiceId: inv._id,
              invoiceNumber: inv.invoiceNumber,
              customerName: inv.customer?.companyName || inv.customer?.name || 'Customer',
              customerGstin: inv.customer?.gstin || '',
              warehouseName: inv.sourceWarehouse?.name || '',
              amount: p.amount,
              paymentDate: p.paymentDate,
              paymentMethod: p.paymentMethod,
              transactionReference: p.transactionReference || p.chequeNumber || '',
              chequeNumber: p.chequeNumber || '',
              chequeDate: p.chequeDate || null,
              bankName: p.bankName || '',
              payerDetails: p.payerDetails || '',
              notes: p.notes || '',
              status: p.status || 'SUCCESS',
              recordedBy: p.recordedBy ? { name: p.recordedBy.name, email: p.recordedBy.email } : null,
              invoiceTotalAmount: balanceState.effectiveTotal,
              invoicePaidAmount: balanceState.paidAmount,
              invoiceOutstandingBalance: balanceState.outstandingBalance,
              invoiceStatus: inv.status,
              sellerSnapshot: inv.sellerSnapshot || null,
            });
          }
        }
      }

      allPayments.sort((a, b) => new Date(b.paymentDate) - new Date(a.paymentDate));
      return allPayments;
    },
  });
});

// @desc    Get invoice summary metrics & KPI stats (paise-safe)
// @route   GET /api/v1/invoices/stats
// @access  Private
const getInvoiceStats = asyncHandler(async (req, res) => {
  const companyId = req.company ? req.company._id : null;
  const query = companyId ? { company: companyId } : {};
  const warehouseFilter = applyWarehouseFilter(req, null, false);
  if (warehouseFilter !== undefined) {
    query.sourceWarehouse = warehouseFilter;
  }

  const canViewPayments = hasPermission(req, 'payments.view');
  return respondWithCache({
    req,
    res,
    module: 'invoices',
    resource: 'stats',
    group: CACHE_GROUPS.INVOICE_STATS,
    ttlSeconds: 30,
    relevantPermissions: ['payments.view'],
    query: {},
    loader: async () => {
      const invoices = await Invoice.find(query)
        .select('status totalAmount paidAmount creditAdjustments dueDate payments')
        .lean();

      let totalBilledPaise = 0;
      let totalPaidPaise = 0;
      let totalOutstandingPaise = 0;
      let paidCount = 0;
      let pendingCount = 0;
      let overdueCount = 0;
      let draftCount = 0;
      let issuedCount = 0;
      let totalPaymentTransactions = 0;

      for (const inv of invoices) {
        totalPaymentTransactions += (inv.payments?.length || 0);
        if (inv.status === 'CANCELLED') continue;
        if (inv.status === 'DRAFT') {
          draftCount += 1;
          continue;
        }

        issuedCount += 1;
        const balance = calculatePaymentBalanceState(inv);
        totalBilledPaise += balance.effectivePaise;
        totalPaidPaise += toPaise(balance.paidAmount || 0);
        totalOutstandingPaise += balance.outstandingPaise;

        if (balance.isFullyPaid) {
          paidCount += 1;
        } else {
          pendingCount += 1;
          if (balance.isOverdue) {
            overdueCount += 1;
          }
        }
      }

      return {
        totalBilled: fromPaise(totalBilledPaise),
        totalPaid: fromPaise(totalPaidPaise),
        totalOutstanding: fromPaise(totalOutstandingPaise),
        totalInvoices: issuedCount,
        totalAllInvoices: invoices.length,
        draftCount,
        ...(canViewPayments ? { totalPaymentTransactions } : {}),
        paidCount,
        pendingCount,
        overdueCount,
      };
    },
  });
});

// @desc    Read-only payment & invoice reconciliation report (never modifies database records)
// @route   GET /api/v1/invoices/reconciliation
// @access  Private (COMPANY_ADMIN, ADMIN, MANAGER)
const getPaymentReconciliationReport = asyncHandler(async (req, res) => {
  const companyId = req.company._id;
  const query = { company: companyId };
  const warehouseFilter = applyWarehouseFilter(req, null, false);
  if (warehouseFilter !== undefined) query.sourceWarehouse = warehouseFilter;

  const invoices = await Invoice.find(query)
    .select('invoiceNumber status totalAmount paidAmount creditAdjustments payments customer invoiceDate')
    .sort({ invoiceDate: -1 })
    .lean();

  const anomalies = [];
  for (const inv of invoices) {
    const ledgerPaidPaise = (inv.payments || [])
      .filter((p) => p && (p.status === 'SUCCESS' || !p.status))
      .reduce((sum, p) => sum + toPaise(p.amount || 0), 0);
    const storedPaidPaise = toPaise(inv.paidAmount || 0);
    const totalPaise = toPaise(inv.totalAmount || 0);
    const effectivePaise = Math.max(0, totalPaise - toPaise(inv.creditAdjustments || 0));

    const flags = [];
    if (ledgerPaidPaise > effectivePaise || storedPaidPaise > effectivePaise) {
      flags.push('OVERPAID');
    }
    if (inv.status === 'PAID' && (inv.payments || []).length === 0 && effectivePaise > 0) {
      flags.push('PAID_WITHOUT_RECEIPT');
    }
    if (Math.abs(ledgerPaidPaise - storedPaidPaise) > 0 && (inv.payments || []).length > 0) {
      flags.push('PAID_AMOUNT_MISMATCH');
    }
    if ((inv.payments || []).some((p) => Number(p.amount) <= 0)) {
      flags.push('NON_POSITIVE_PAYMENT_RECORD');
    }

    if (flags.length > 0) {
      anomalies.push({
        invoiceId: inv._id,
        invoiceNumber: inv.invoiceNumber,
        status: inv.status,
        customerName: inv.customer?.companyName || inv.customer?.name || 'Customer',
        totalAmount: inv.totalAmount,
        storedPaidAmount: inv.paidAmount || 0,
        ledgerPaidAmount: ledgerPaidPaise / 100,
        paymentCount: (inv.payments || []).length,
        flags,
      });
    }
  }

  res.json({
    readOnly: true,
    scannedInvoices: invoices.length,
    anomalyCount: anomalies.length,
    anomalies,
  });
});

// @desc    Get invoice by ID
// @route   GET /api/v1/invoices/:id
// @access  Private
const getInvoiceById = asyncHandler(async (req, res) => {
  const companyId = req.company ? req.company._id : null;
  const query = { _id: req.params.id };
  if (companyId) query.company = companyId;

  const invoice = await populateInvoiceQuery(Invoice.findOne(query));
  if (!invoice) {
    res.status(404);
    throw new Error('Invoice not found');
  }
  assertWarehouseAccess(req, invoice.sourceWarehouse?._id || invoice.sourceWarehouse);

  res.json(sanitizeInvoiceForViewer(invoice, hasPermission(req, 'payments.view')));
});

// @desc    Create a new customer invoice (optionally auto-dispatching delivery)
// @route   POST /api/v1/invoices
// @access  Private
const createInvoice = asyncHandler(async (req, res) => {
  const {
    customer,
    items,
    sourceWarehouse,
    isInterState,
    shippingCharge,
    otherCharges,
    discountTotal,
    roundOff,
    autoRoundOff,
    dueDate,
    status,
    documentType,
    paymentMethod,
    paymentReference,
    bankName,
    payerDetails,
    notes,
    terms,
    deductStock,
    dispatchDetails,
    idempotencyKey,
  } = req.body;

  const companyId = req.company._id;
  const userId = req.user ? req.user._id : null;
  const userRole = req.membership ? req.membership.role : (req.user ? req.user.role : null);

  const cleanIdemKey = String(idempotencyKey || req.headers['x-idempotency-key'] || '').trim() || null;
  if (cleanIdemKey) {
    const existing = await populateInvoiceQuery(
      Invoice.findOne({ company: companyId, idempotencyKey: cleanIdemKey })
    );
    if (existing) {
      return res.status(200).json(existing);
    }
  }

  const custCheck = normalizeCustomerPayload(customer || {}, {
    requireShipping: false,
    requireCustomerName: true,
  });
  if (!custCheck.valid) {
    const firstMsg = Object.values(custCheck.errors)[0] || 'Please fix highlighted buyer details.';
    throw new AppError(firstMsg, {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      fieldErrors: custCheck.errors,
    });
  }
  const normalizedCustomer = custCheck.normalized;

  if (!items || !Array.isArray(items) || items.length === 0) {
    throw new AppError('At least one item is required on the bill.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      fieldErrors: { items: 'Add at least one item.' },
    });
  }

  if (sourceWarehouse) {
    assertWarehouseAccess(req, sourceWarehouse, 'source warehouse');
    await assertWarehouseOperational(sourceWarehouse, companyId, { label: 'Dispatch warehouse' });
  }
  if (deductStock && !sourceWarehouse) {
    throw new AppError('Please select a dispatch warehouse to deduct stock.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      fieldErrors: { sourceWarehouse: 'Select a dispatch warehouse.' },
    });
  }

  const companyDoc = await Company.findById(companyId).lean();
  const sellerSnapshot = buildSellerSnapshot(companyDoc);
  const pos = computePlaceOfSupply({
    company: sellerSnapshot,
    customer: normalizedCustomer,
    isInterState: typeof isInterState === 'boolean' ? isInterState : undefined,
  });

  const resolvedItems = await resolveInvoiceLineProducts(companyId, items);
  const {
    processedItems,
    subtotal,
    taxBreakdown,
    taxSummary,
    totalAmount,
    roundOff: finalRoundOff,
  } = calculateAuthoritativeInvoice(resolvedItems, {
    isInterState: pos.isInterState,
    useUtgst: pos.useUtgst,
    shippingCharge: shippingCharge ?? 0,
    otherCharges: otherCharges ?? 0,
    discountTotal: discountTotal ?? 0,
    roundOff: roundOff ?? 0,
    autoRoundOff: Boolean(autoRoundOff),
  });

  const requestedStatus = status === 'DRAFT' ? 'DRAFT' : status === 'PAID' ? 'PAID' : 'SENT';
  if (requestedStatus === 'PAID' && totalAmount <= 0) {
    throw new AppError('A zero-value invoice cannot record an immediate payment.', { statusCode: 400 });
  }

  const bs = companyDoc?.billingSettings || {};
  const defaultDueDays = Number(bs.defaultPaymentTermsDays ?? 15);
  const resolvedDocType =
    documentType ||
    (sellerSnapshot.gstin || bs.gstRegistered ? 'TAX_INVOICE' : 'BILL_OF_SUPPLY');

  const createInTx = async (session = null) => {
    const invoiceNumber = await generateNextDocumentNumber({
      companyId,
      companyDoc,
      docType: 'INVOICE',
      session,
    });

    const initialPayments = [];
    if (requestedStatus === 'PAID') {
      const receiptNumber = await generateNextDocumentNumber({
        companyId,
        companyDoc,
        docType: 'RECEIPT',
        session,
      });
      initialPayments.push({
        receiptNumber,
        amount: totalAmount,
        paymentDate: new Date(),
        paymentMethod: paymentMethod && paymentMethod !== 'PENDING' ? paymentMethod : 'UPI',
        transactionReference: paymentReference || '',
        bankName: bankName || '',
        payerDetails: payerDetails || '',
        notes: 'Initial settlement on invoice creation',
        idempotencyKey: cleanIdemKey ? `${cleanIdemKey}-init-pay` : '',
        recordedBy: userId,
        status: 'SUCCESS',
      });
    }

    const invoice = new Invoice({
      company: companyId,
      invoiceNumber,
      documentType: resolvedDocType,
      invoiceDate: new Date(),
      dueDate: dueDate
        ? new Date(dueDate)
        : new Date(Date.now() + defaultDueDays * 24 * 60 * 60 * 1000),
      sourceWarehouse: sourceWarehouse || null,
      idempotencyKey: cleanIdemKey,
      sellerSnapshot,
      buyerSnapshot: normalizedCustomer,
      customer: normalizedCustomer,
      dispatchDetails: {
        ...(dispatchDetails || {}),
        placeOfSupply: pos.placeOfSupplyName,
        placeOfSupplyCode: pos.placeOfSupplyCode,
      },
      items: processedItems,
      subtotal,
      taxBreakdown,
      taxSummary,
      isInterState: pos.isInterState,
      shippingCharge: Math.max(0, Number(shippingCharge) || 0),
      otherCharges: Math.max(0, Number(otherCharges) || 0),
      discountTotal: Math.max(0, Number(discountTotal) || 0),
      roundOff: finalRoundOff,
      totalAmount,
      currency: companyDoc?.settings?.currency || 'INR',
      status: requestedStatus,
      paidAmount: requestedStatus === 'PAID' ? totalAmount : 0,
      paymentMethod: requestedStatus === 'PAID' ? (paymentMethod && paymentMethod !== 'PENDING' ? paymentMethod : 'UPI') : 'PENDING',
      paymentReference: requestedStatus === 'PAID' ? (paymentReference || '') : '',
      paymentDate: requestedStatus === 'PAID' ? new Date() : null,
      payments: initialPayments,
      notes: notes !== undefined ? notes : (bs.defaultNotes || 'Thank you for your business.'),
      terms: terms !== undefined ? terms : (bs.defaultTerms || 'Payment due within 15 days of invoice date.'),
      createdBy: userId,
      owner: userId,
    });

    if (deductStock && sourceWarehouse) {
      const deliveryNumber = await generateNextDocumentNumber({
        companyId,
        companyDoc,
        docType: 'DELIVERY',
        session,
      });
      const deliveryOperation = new Operation({
        company: companyId,
        owner: userId,
        createdBy: userId,
        type: 'DELIVERY',
        deliveryNumber,
        deliveryDate: new Date(),
        sourceWarehouse,
        status: 'DRAFT',
        approvalStatus: 'NOT_REQUIRED',
        invoice: invoice._id,
        isInterState: pos.isInterState,
        shippingCharge: Math.max(0, Number(shippingCharge) || 0),
        otherCharges: Math.max(0, Number(otherCharges) || 0),
        discountTotal: Math.max(0, Number(discountTotal) || 0),
        customer: normalizedCustomer,
        items: processedItems.map((item) => ({
          product: item.product,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          taxRate: item.taxRate,
          discount: item.discount,
          hsnCode: item.hsnCode,
          sku: item.sku,
        })),
      });

      const savedOp = await deliveryOperation.save({ session });
      const validatedOp = await validateOperation(savedOp._id, userId, userRole, { session });
      invoice.operation = validatedOp._id;
      invoice.dispatchDetails.deliveryNumber = deliveryNumber;
      invoice.dispatchDetails.deliveryDate = validatedOp.validatedAt || new Date();
    }

    return await invoice.save(session ? { session } : undefined);
  };

  let savedInvoice;
  try {
    if (deductStock && sourceWarehouse || requestedStatus === 'PAID') {
      savedInvoice = await runWithTransaction(async (session) => createInTx(session));
    } else {
      savedInvoice = await createInTx(null);
    }
  } catch (err) {
    if (!err.statusCode && err.name !== 'AppError') err.statusCode = 400;
    throw err;
  }

  const populatedInvoice = await populateInvoiceQuery(Invoice.findById(savedInvoice._id));
  await Promise.all([
    invalidateByMutation(req, 'INVOICE_CHANGED'),
    deductStock && sourceWarehouse ? invalidateByMutation(req, 'STOCK_CHANGED') : Promise.resolve(),
    requestedStatus === 'PAID' ? invalidateByMutation(req, 'PAYMENT_CHANGED') : Promise.resolve(),
  ]);
  if (deductStock && sourceWarehouse) {
    await operationChanged(req, { type: 'DELIVERY', sourceWarehouse }, true);
  }
  res.status(201).json(sanitizeInvoiceForViewer(populatedInvoice, hasPermission(req, 'payments.view')));
});

// @desc    Generate customer bill directly from a DELIVERY operation
// @route   POST /api/v1/invoices/from-delivery/:operationId
// @access  Private
const createInvoiceFromDelivery = asyncHandler(async (req, res) => {
  const { operationId } = req.params;
  const companyId = req.company._id;
  const userId = req.user ? req.user._id : null;
  const userRole = req.membership ? req.membership.role : (req.user ? req.user.role : null);
  const shouldDispatch = req.body.dispatchGoods !== false;

  const companyDoc = await Company.findById(companyId).lean();
  const sellerSnapshot = buildSellerSnapshot(companyDoc);

  let txOutcome;
  try {
    txOutcome = await runWithTransaction(async (session) => {
      const operation = await Operation.findOne({ _id: operationId, company: companyId })
        .populate('items.product', 'name sku hsnCode prices unitOfMeasure')
        .populate('sourceWarehouse', 'name code')
        .session(session);

      if (!operation) {
        const err = new Error('Operation not found');
        err.statusCode = 404;
        throw err;
      }
      assertWarehouseAccess(req, operation.sourceWarehouse?._id || operation.sourceWarehouse, 'source warehouse');

      if (operation.type !== 'DELIVERY') {
        throw new Error(
          `Billing is strictly for customer deliveries. Internal movements of type "${operation.type}" cannot be billed to users.`
        );
      }

      const existingInvoice = await populateInvoiceQuery(
        Invoice.findOne({ operation: operation._id, company: companyId })
      ).session(session);
      if (existingInvoice) {
        return { existingInvoice };
      }

      // If still DRAFT and requested, deduct inventory ONCE atomically
      const wasDraft = operation.status === 'DRAFT';
      if (wasDraft && shouldDispatch) {
        await validateOperation(operation._id, userId, userRole, { session });
      }

      const mergedCustInput = {
        ...(operation.customer?.toObject ? operation.customer.toObject() : (operation.customer || {})),
        ...(req.body?.customer || {}),
      };
      if (!mergedCustInput.name && !mergedCustInput.companyName) {
        mergedCustInput.name = 'Client Company';
      }
      const custCheck = normalizeCustomerPayload(mergedCustInput, {
        requireShipping: false,
        requireCustomerName: true,
      });
      if (!custCheck.valid) {
        const firstMsg = Object.values(custCheck.errors)[0] || 'Invalid customer details.';
        throw new AppError(firstMsg, {
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          fieldErrors: custCheck.errors,
        });
      }
      const normalizedCustomer = custCheck.normalized;

      const enrichedItems = operation.items.map((i) => {
        const prod = i.product;
        const sellingPrice =
          i.unitPrice !== null && i.unitPrice !== undefined
            ? Number(i.unitPrice)
            : (prod?.prices?.[0]?.amount ?? 0);
        return {
          product: prod?._id || i.product,
          name: prod?.name || 'Delivered Product',
          sku: i.sku || prod?.sku || '',
          hsnCode: i.hsnCode || prod?.hsnCode || '',
          unitOfMeasure: prod?.unitOfMeasure || 'Units',
          quantity: i.quantity,
          unitPrice: sellingPrice,
          taxRate: i.taxRate ?? 18,
          discount: i.discount ?? 0,
        };
      });

      const requestedInterState =
        typeof req.body?.isInterState === 'boolean'
          ? req.body.isInterState
          : typeof operation.isInterState === 'boolean'
          ? operation.isInterState
          : undefined;

      const pos = computePlaceOfSupply({
        company: sellerSnapshot,
        customer: normalizedCustomer,
        isInterState: requestedInterState,
      });

      const {
        processedItems,
        subtotal,
        taxBreakdown,
        taxSummary,
        totalAmount,
        roundOff,
      } = calculateAuthoritativeInvoice(enrichedItems, {
        isInterState: pos.isInterState,
        useUtgst: pos.useUtgst,
        shippingCharge: req.body?.shippingCharge ?? operation.shippingCharge ?? 0,
        otherCharges: req.body?.otherCharges ?? operation.otherCharges ?? 0,
        discountTotal: req.body?.discountTotal ?? operation.discountTotal ?? 0,
        autoRoundOff: Boolean(req.body?.autoRoundOff),
      });

      const invoiceNumber = await generateNextDocumentNumber({
        companyId,
        companyDoc,
        docType: 'INVOICE',
        session,
      });

      const bs = companyDoc?.billingSettings || {};
      const defaultDueDays = Number(bs.defaultPaymentTermsDays ?? 15);
      const resolvedDocType =
        sellerSnapshot.gstin || bs.gstRegistered ? 'TAX_INVOICE' : 'BILL_OF_SUPPLY';

      const invoice = new Invoice({
        company: companyId,
        invoiceNumber,
        documentType: resolvedDocType,
        invoiceDate: new Date(),
        dueDate: new Date(Date.now() + defaultDueDays * 24 * 60 * 60 * 1000),
        operation: operation._id,
        sourceWarehouse: operation.sourceWarehouse?._id || operation.sourceWarehouse,
        sellerSnapshot,
        buyerSnapshot: normalizedCustomer,
        customer: normalizedCustomer,
        dispatchDetails: {
          deliveryNumber: operation.deliveryNumber || `DEL-${String(operation._id).slice(-6).toUpperCase()}`,
          deliveryDate: operation.deliveryDate || operation.validatedAt || operation.createdAt,
          deliveryMode: operation.deliveryMode || 'SHIPPING',
          customerReference: operation.customerReference || '',
          ...(operation.dispatchDetails || {}),
          placeOfSupply: pos.placeOfSupplyName,
          placeOfSupplyCode: pos.placeOfSupplyCode,
        },
        items: processedItems,
        subtotal,
        taxBreakdown,
        taxSummary,
        isInterState: pos.isInterState,
        shippingCharge: req.body?.shippingCharge ?? operation.shippingCharge ?? 0,
        otherCharges: req.body?.otherCharges ?? operation.otherCharges ?? 0,
        discountTotal: req.body?.discountTotal ?? operation.discountTotal ?? 0,
        roundOff,
        totalAmount,
        currency: companyDoc?.settings?.currency || 'INR',
        status: 'SENT',
        paidAmount: 0,
        paymentMethod: 'PENDING',
        payments: [],
        notes: bs.defaultNotes || 'Thank you for your business.',
        terms: bs.defaultTerms || 'Payment due within 15 days of invoice date.',
        createdBy: userId,
        owner: userId,
      });

      const savedInvoice = await invoice.save({ session });

      await Operation.findOneAndUpdate(
        { _id: operation._id, company: companyId },
        { $set: { invoice: savedInvoice._id, customer: normalizedCustomer } },
        { session }
      );

      return { savedInvoice, dispatchedGoods: wasDraft && shouldDispatch, sourceWarehouse: operation.sourceWarehouse?._id || operation.sourceWarehouse };
    });
  } catch (dispatchErr) {
    if (!dispatchErr.statusCode && dispatchErr.name !== 'AppError') dispatchErr.statusCode = 400;
    throw dispatchErr;
  }

  if (txOutcome.existingInvoice) {
    return res.json(sanitizeInvoiceForViewer(txOutcome.existingInvoice, hasPermission(req, 'payments.view')));
  }

  const populatedInvoice = await populateInvoiceQuery(Invoice.findById(txOutcome.savedInvoice._id));
  await Promise.all([
    invalidateByMutation(req, 'INVOICE_CHANGED'),
    shouldDispatch ? invalidateByMutation(req, 'STOCK_CHANGED') : Promise.resolve(),
  ]);
  if (txOutcome.dispatchedGoods && txOutcome.sourceWarehouse) {
    await operationChanged(req, { type: 'DELIVERY', sourceWarehouse: txOutcome.sourceWarehouse }, true);
  }
  res.status(201).json(sanitizeInvoiceForViewer(populatedInvoice, hasPermission(req, 'payments.view')));
});

// @desc    Record payment for an invoice with atomic concurrency, idempotency, and overpayment guards
// @route   POST /api/v1/invoices/:id/payment
// @access  Private
const recordPayment = asyncHandler(async (req, res) => {
  const {
    amount,
    paymentMethod,
    transactionReference,
    bankName,
    payerDetails,
    chequeNumber,
    chequeDate,
    paymentDate,
    notes,
    status: requestedPaymentStatus,
    idempotencyKey,
  } = req.body;

  const companyId = req.company._id;
  const userId = req.user ? req.user._id : null;
  const cleanIdemKey = String(idempotencyKey || req.headers['x-idempotency-key'] || '').trim();

  const paymentVal = Number(amount);
  if (!Number.isFinite(paymentVal) || paymentVal <= 0 || hasMoreThanTwoDecimals(paymentVal)) {
    throw new AppError('Enter a valid positive payment amount with up to 2 decimal places.', {
      statusCode: 400,
      code: 'INVALID_PAYMENT_AMOUNT',
      fieldErrors: { amount: 'Enter a valid positive amount (up to 2 decimal places).' },
    });
  }

  const paymentStatus = requestedPaymentStatus === 'PENDING_CLEARANCE' ? 'PENDING_CLEARANCE' : 'SUCCESS';
  const resolvedMethod = paymentMethod || 'UPI';

  let txResult;
  try {
    txResult = await runWithTransaction(async (session) => {
      const invoice = await Invoice.findOne({ _id: req.params.id, company: companyId }).session(session);
      if (!invoice) {
        throw new AppError('Invoice not found.', { statusCode: 404, code: 'INVOICE_NOT_FOUND' });
      }
      assertWarehouseAccess(req, invoice.sourceWarehouse);

      if (invoice.status === 'CANCELLED') {
        throw new AppError('Payments cannot be recorded against a cancelled invoice.', {
          statusCode: 409,
          code: 'INVOICE_CANCELLED',
        });
      }
      if (invoice.status === 'DRAFT') {
        throw new AppError('Issue this draft invoice before recording customer payments.', {
          statusCode: 409,
          code: 'INVOICE_DRAFT',
        });
      }

      if (cleanIdemKey) {
        const duplicate = (invoice.payments || []).find((p) => p.idempotencyKey === cleanIdemKey);
        if (duplicate) {
          if (toPaise(duplicate.amount) === toPaise(paymentVal) && duplicate.paymentMethod === resolvedMethod) {
            return { idempotentReplay: true, receiptNumber: duplicate.receiptNumber, invoiceId: invoice._id };
          }
          throw new AppError('This payment reference key was already used for a different amount or method.', {
            statusCode: 409,
            code: 'IDEMPOTENCY_CONFLICT',
          });
        }
      }

      const balanceBefore = calculatePaymentBalanceState(invoice);
      if (invoice.status === 'PAID' || balanceBefore.outstandingPaise <= 0) {
        throw new AppError('This invoice is already paid in full. Overpayment is not allowed.', {
          statusCode: 409,
          code: 'INVOICE_ALREADY_PAID',
        });
      }

      const payPaise = toPaise(paymentVal);
      if (payPaise > balanceBefore.collectiblePaise) {
        const hasPendingReservation = balanceBefore.pendingClearanceAmount > 0;
        throw new AppError(
          hasPendingReservation
            ? `Pending clearance payment(s) reserve ₹${balanceBefore.pendingClearanceAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}. Maximum additional collectible amount is ₹${balanceBefore.collectibleAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}.`
            : `Payment amount ₹${paymentVal.toLocaleString('en-IN', { minimumFractionDigits: 2 })} exceeds remaining balance of ₹${balanceBefore.collectibleAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}.`,
          {
            statusCode: 400,
            code: 'OVERPAYMENT_REJECTED',
            fieldErrors: {
              amount: `Maximum collectible amount is ₹${balanceBefore.collectibleAmount.toFixed(2)}.`,
            },
          }
        );
      }

      const companyDoc = await Company.findById(companyId).select('billingSettings').session(session).lean();
      const receiptNumber = await generateNextDocumentNumber({
        companyId,
        companyDoc,
        docType: 'RECEIPT',
        date: paymentDate ? new Date(paymentDate) : new Date(),
        session,
      });

      const newPaymentRecord = {
        receiptNumber,
        amount: paymentVal,
        paymentDate: paymentDate ? new Date(paymentDate) : new Date(),
        paymentMethod: resolvedMethod,
        transactionReference: String(transactionReference || req.body.paymentReference || '').trim(),
        bankName: String(bankName || '').trim(),
        payerDetails: String(payerDetails || '').trim(),
        chequeNumber: String(chequeNumber || '').trim(),
        chequeDate: chequeDate ? new Date(chequeDate) : null,
        notes: String(notes || '').trim(),
        idempotencyKey: cleanIdemKey,
        recordedBy: userId,
        status: paymentStatus,
      };

      const projectedPayments = [...(invoice.payments || []), newPaymentRecord];
      const balanceAfter = calculatePaymentBalanceState({
        totalAmount: invoice.totalAmount,
        creditAdjustments: invoice.creditAdjustments || 0,
        payments: projectedPayments,
      });

      let nextStatus = invoice.status;
      if (paymentStatus === 'SUCCESS') {
        if (balanceAfter.outstandingPaise === 0) {
          nextStatus = 'PAID';
        } else if (balanceAfter.settledPaidPaise > 0) {
          nextStatus = 'PARTIALLY_PAID';
        }
      }

      const updatedDoc = await Invoice.findOneAndUpdate(
        {
          _id: invoice._id,
          company: companyId,
          __v: invoice.__v,
          status: { $nin: ['PAID', 'CANCELLED', 'DRAFT'] },
        },
        {
          $push: { payments: newPaymentRecord },
          $set: {
            paidAmount: balanceAfter.paidAmount,
            status: nextStatus,
            paymentMethod: resolvedMethod,
            paymentReference: newPaymentRecord.transactionReference || invoice.paymentReference,
            paymentDate: newPaymentRecord.paymentDate,
          },
          $inc: { __v: 1 },
        },
        { new: true, session }
      );

      if (!updatedDoc) {
        throw new AppError('Invoice was updated concurrently. Please review its current balance and retry.', {
          statusCode: 409,
          code: 'CONCURRENT_PAYMENT_CONFLICT',
        });
      }

      return { idempotentReplay: false, receiptNumber, invoiceId: updatedDoc._id };
    });
  } catch (err) {
    if (!err.statusCode && err.name !== 'AppError') err.statusCode = 400;
    throw err;
  }

  const populatedInvoice = await populateInvoiceQuery(Invoice.findById(txResult.invoiceId));
  if (!txResult.idempotentReplay) {
    await recordCompanyActivity({
      companyId: req.company._id,
      actorUser: req.user,
      actorMembership: req.membership,
      action: 'PAYMENT_RECORDED',
      resourceType: 'Invoice',
      resourceId: txResult.invoiceId,
      requestId: req.requestId || '',
      details: { receiptNumber: txResult.receiptNumber, amount: paymentVal },
    });
    await invalidateByMutation(req, 'PAYMENT_CHANGED');
  }
  res.json({
    message: txResult.idempotentReplay
      ? `Payment receipt ${txResult.receiptNumber} already recorded.`
      : `Payment of ₹${paymentVal.toLocaleString('en-IN', { minimumFractionDigits: 2 })} recorded successfully.`,
    receiptNumber: txResult.receiptNumber,
    idempotentReplay: txResult.idempotentReplay,
    invoice: sanitizeInvoiceForViewer(populatedInvoice, hasPermission(req, 'payments.view')),
  });
});

// @desc    Update clearance status for a pending cheque/DD payment
// @route   PATCH /api/v1/invoices/:id/payments/:paymentId/clearance
// @access  Private
const updatePaymentClearance = asyncHandler(async (req, res) => {
  const { status: nextClearanceStatus, notes } = req.body;
  const companyId = req.company._id;

  const updated = await runWithTransaction(async (session) => {
    const invoice = await Invoice.findOne({ _id: req.params.id, company: companyId }).session(session);
    if (!invoice) {
      throw new AppError('Invoice not found.', { statusCode: 404 });
    }
    assertWarehouseAccess(req, invoice.sourceWarehouse);

    const payment = invoice.payments.id(req.params.paymentId);
    if (!payment) {
      throw new AppError('Payment record not found.', { statusCode: 404 });
    }

    payment.status = nextClearanceStatus;
    if (notes !== undefined && String(notes).trim()) {
      payment.notes = `${payment.notes ? `${payment.notes} | ` : ''}${String(notes).trim()}`;
    }

    const balanceAfter = calculatePaymentBalanceState(invoice);
    if (balanceAfter.outstandingPaise === 0) {
      invoice.status = 'PAID';
    } else if (balanceAfter.settledPaidPaise > 0) {
      invoice.status = 'PARTIALLY_PAID';
    } else if (invoice.status === 'PAID' || invoice.status === 'PARTIALLY_PAID') {
      invoice.status = invoice.dueDate && new Date(invoice.dueDate) < new Date() ? 'OVERDUE' : 'SENT';
    }
    invoice.paidAmount = balanceAfter.paidAmount;
    await invoice.save({ session });
    return invoice;
  });

  const populatedInvoice = await populateInvoiceQuery(Invoice.findById(updated._id));
  await recordCompanyActivity({
    companyId: req.company._id,
    actorUser: req.user,
    actorMembership: req.membership,
    action: 'PAYMENT_CLEARANCE_UPDATED',
    resourceType: 'Invoice',
    resourceId: updated._id,
    requestId: req.requestId || '',
    details: { clearanceStatus: nextClearanceStatus },
  });
  await invalidateByMutation(req, 'PAYMENT_CHANGED');
  res.json({
    message: 'Payment clearance updated',
    invoice: sanitizeInvoiceForViewer(populatedInvoice, hasPermission(req, 'payments.view')),
  });
});

// @desc    Update invoice status (forbids bypassing payment ledger to set PAID)
// @route   PUT /api/v1/invoices/:id/status
// @access  Private
const updateInvoiceStatus = asyncHandler(async (req, res) => {
  const { status } = req.body;
  const invoice = await Invoice.findOne({ _id: req.params.id, company: req.company._id });

  if (!invoice) {
    res.status(404);
    throw new Error('Invoice not found');
  }
  assertWarehouseAccess(req, invoice.sourceWarehouse);

  if (status === 'CANCELLED' && !hasPermission(req, 'invoices.cancel')) {
    throw new AppError('You do not have permission to cancel invoices.', {
      statusCode: 403,
      code: 'PERMISSION_DENIED',
    });
  }
  if (status !== 'CANCELLED' && !hasPermission(req, 'invoices.update')) {
    throw new AppError('You do not have permission to update invoice status.', {
      statusCode: 403,
      code: 'PERMISSION_DENIED',
    });
  }

  if (status === 'PAID' || status === 'PARTIALLY_PAID') {
    throw new AppError(
      'Direct status change to Paid is not allowed. Use Record Payment so a verifiable receipt voucher is generated.',
      { statusCode: 400, code: 'PAYMENT_STATUS_BYPASS_FORBIDDEN' }
    );
  }

  const balanceState = calculatePaymentBalanceState(invoice);
  if (status === 'CANCELLED' && balanceState.settledPaidPaise > 0) {
    throw new AppError(
      'Cannot cancel an invoice that already has recorded payments.',
      { statusCode: 409, code: 'CANNOT_CANCEL_PAID_INVOICE' }
    );
  }

  invoice.status = status;
  const updated = await invoice.save();
  if (status === 'CANCELLED') {
    await recordCompanyActivity({
      companyId: req.company._id,
      actorUser: req.user,
      actorMembership: req.membership,
      action: 'INVOICE_CANCELLED',
      resourceType: 'Invoice',
      resourceId: updated._id,
      requestId: req.requestId || '',
      details: { invoiceNumber: updated.invoiceNumber },
    });
  }
  await invalidateByMutation(req, 'INVOICE_CHANGED');
  res.json(sanitizeInvoiceForViewer(updated, hasPermission(req, 'payments.view')));
});

// @desc    Update invoice details (company details, items, financial adjustments, terms)
// @route   PUT /api/v1/invoices/:id
// @access  Private
const updateInvoice = asyncHandler(async (req, res) => {
  const companyId = req.company._id;
  const invoice = await Invoice.findOne({ _id: req.params.id, company: companyId });

  if (!invoice) {
    res.status(404);
    throw new Error('Invoice not found');
  }
  assertWarehouseAccess(req, invoice.sourceWarehouse);

  const {
    customer,
    items,
    dueDate,
    isInterState,
    shippingCharge,
    otherCharges,
    discountTotal,
    roundOff,
    autoRoundOff,
    notes,
    terms,
    status,
    dispatchDetails,
  } = req.body;

  if (status === 'CANCELLED' && !hasPermission(req, 'invoices.cancel')) {
    throw new AppError('You do not have permission to cancel invoices.', {
      statusCode: 403,
      code: 'PERMISSION_DENIED',
    });
  }

  if (status && status === 'PAID' && invoice.status !== 'PAID') {
    throw new AppError(
      'Cannot mark invoice as Paid via edit. Use Record Payment to collect funds and issue a receipt.',
      { statusCode: 400, code: 'PAYMENT_STATUS_BYPASS_FORBIDDEN' }
    );
  }

  if (customer) {
    const mergedCust = {
      ...(invoice.customer?.toObject ? invoice.customer.toObject() : (invoice.customer || {})),
      ...customer,
      address: {
        ...(invoice.customer?.address?.toObject ? invoice.customer.address.toObject() : (invoice.customer?.address || {})),
        ...(typeof customer.address === 'object' ? customer.address : customer.address ? { street: customer.address } : {}),
      },
      shippingAddress: {
        ...(invoice.customer?.shippingAddress?.toObject ? invoice.customer.shippingAddress.toObject() : (invoice.customer?.shippingAddress || {})),
        ...(typeof customer.shippingAddress === 'object' ? customer.shippingAddress : {}),
      },
    };
    const custCheck = normalizeCustomerPayload(mergedCust, {
      requireShipping: false,
      requireCustomerName: true,
    });
    if (!custCheck.valid) {
      const firstMsg = Object.values(custCheck.errors)[0] || 'Invalid customer details.';
      throw new AppError(firstMsg, {
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        fieldErrors: custCheck.errors,
      });
    }
    invoice.customer = custCheck.normalized;
    invoice.buyerSnapshot = custCheck.normalized;

    if (invoice.operation) {
      await Operation.findOneAndUpdate(
        { _id: invoice.operation, company: companyId },
        { customer: custCheck.normalized }
      );
    }
  }

  if (dueDate) invoice.dueDate = new Date(dueDate);
  if (notes !== undefined) invoice.notes = notes;
  if (terms !== undefined) invoice.terms = terms;
  if (isInterState !== undefined) invoice.isInterState = Boolean(isInterState);
  if (shippingCharge !== undefined) invoice.shippingCharge = Math.max(0, Number(shippingCharge) || 0);
  if (otherCharges !== undefined) invoice.otherCharges = Math.max(0, Number(otherCharges) || 0);
  if (discountTotal !== undefined) invoice.discountTotal = Math.max(0, Number(discountTotal) || 0);
  if (dispatchDetails) {
    invoice.dispatchDetails = {
      ...(invoice.dispatchDetails?.toObject ? invoice.dispatchDetails.toObject() : (invoice.dispatchDetails || {})),
      ...dispatchDetails,
    };
  }

  if (items || isInterState !== undefined || shippingCharge !== undefined || otherCharges !== undefined || discountTotal !== undefined || roundOff !== undefined || autoRoundOff !== undefined) {
    const resolvedItems = items
      ? await resolveInvoiceLineProducts(companyId, items)
      : invoice.items;
    const pos = computePlaceOfSupply({
      company: invoice.sellerSnapshot || req.company,
      customer: invoice.customer,
      isInterState: invoice.isInterState,
    });
    const calc = calculateAuthoritativeInvoice(resolvedItems, {
      isInterState: pos.isInterState,
      useUtgst: pos.useUtgst,
      shippingCharge: invoice.shippingCharge,
      otherCharges: invoice.otherCharges || 0,
      discountTotal: invoice.discountTotal,
      roundOff: roundOff !== undefined ? roundOff : (invoice.roundOff || 0),
      autoRoundOff: Boolean(autoRoundOff),
    });

    const currentBalance = calculatePaymentBalanceState({
      totalAmount: calc.totalAmount,
      creditAdjustments: invoice.creditAdjustments || 0,
      payments: invoice.payments || [],
    });

    if (currentBalance.settledPaidPaise > currentBalance.effectivePaise) {
      throw new AppError(
        `Invoice total (₹${calc.totalAmount.toFixed(2)}) cannot be reduced below already collected payments (₹${currentBalance.settledPaidTotal.toFixed(2)}).`,
        { statusCode: 400, code: 'TOTAL_BELOW_PAID' }
      );
    }

    invoice.items = calc.processedItems;
    invoice.subtotal = calc.subtotal;
    invoice.taxBreakdown = calc.taxBreakdown;
    invoice.taxSummary = calc.taxSummary;
    invoice.roundOff = calc.roundOff;
    invoice.totalAmount = calc.totalAmount;
    invoice.paidAmount = currentBalance.paidAmount;

    if (currentBalance.outstandingPaise === 0 && currentBalance.effectivePaise > 0 && currentBalance.settledPaidPaise > 0) {
      invoice.status = 'PAID';
    } else if (currentBalance.settledPaidPaise > 0) {
      invoice.status = 'PARTIALLY_PAID';
    } else if (status && status !== 'PAID' && status !== 'PARTIALLY_PAID') {
      invoice.status = status;
    } else if (invoice.status === 'PAID' || invoice.status === 'PARTIALLY_PAID') {
      invoice.status = 'SENT';
    }
  } else if (status && status !== 'PAID' && status !== 'PARTIALLY_PAID') {
    const balanceState = calculatePaymentBalanceState(invoice);
    if (status === 'CANCELLED' && balanceState.settledPaidPaise > 0) {
      throw new AppError('Cannot cancel an invoice with recorded payments.', { statusCode: 409 });
    }
    invoice.status = status;
  }

  await invoice.save();

  const populatedInvoice = await populateInvoiceQuery(Invoice.findById(invoice._id));
  await invalidateByMutation(req, 'INVOICE_CHANGED');
  res.json(sanitizeInvoiceForViewer(populatedInvoice, hasPermission(req, 'payments.view')));
});

// @desc    Download real vector A4 PDF for an invoice
// @route   GET /api/v1/invoices/:id/pdf
// @access  Private
const downloadInvoicePdf = asyncHandler(async (req, res) => {
  const invoice = await populateInvoiceQuery(
    Invoice.findOne({ _id: req.params.id, company: req.company._id })
  ).lean();

  if (!invoice) {
    res.status(404);
    throw new Error('Invoice not found');
  }
  assertWarehouseAccess(req, invoice.sourceWarehouse?._id || invoice.sourceWarehouse);

  const logoAssetBuffer = await resolveLogoAssetBuffer(invoice);
  const buffer = buildInvoicePdfBuffer(invoice, { numberToIndianWords, logoAssetBuffer });
  const safeFilename = `${String(invoice.invoiceNumber || 'Invoice').replace(/[\\/]/g, '-')}.pdf`;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
  res.setHeader('Content-Length', buffer.length);
  res.send(buffer);
});

// @desc    Download real vector PDF voucher for a specific payment receipt
// @route   GET /api/v1/invoices/:id/payments/:paymentId/pdf
// @access  Private
const downloadReceiptPdf = asyncHandler(async (req, res) => {
  const invoice = await populateInvoiceQuery(
    Invoice.findOne({ _id: req.params.id, company: req.company._id })
  ).lean();

  if (!invoice) {
    res.status(404);
    throw new Error('Invoice not found');
  }
  assertWarehouseAccess(req, invoice.sourceWarehouse?._id || invoice.sourceWarehouse);

  const payment = (invoice.payments || []).find((p) => String(p._id) === String(req.params.paymentId));
  if (!payment) {
    res.status(404);
    throw new Error('Payment receipt not found');
  }

  const logoAssetBuffer = await resolveLogoAssetBuffer(invoice);
  const buffer = buildReceiptPdfBuffer(payment, invoice, invoice.company, { numberToIndianWords, logoAssetBuffer });
  const safeFilename = `${String(payment.receiptNumber || 'Receipt').replace(/[\\/]/g, '-')}.pdf`;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
  res.setHeader('Content-Length', buffer.length);
  res.send(buffer);
});

module.exports = {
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
};
