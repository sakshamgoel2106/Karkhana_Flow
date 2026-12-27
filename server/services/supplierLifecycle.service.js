const PurchaseOrder = require('../models/PurchaseOrder');
const Supplier = require('../models/Supplier');
const { AppError } = require('../utils/appError');

const OPEN_PO_STATUSES = ['DRAFT', 'APPROVED', 'PARTIALLY_RECEIVED'];

/**
 * Ensures the referenced supplier belongs to the company and is ACTIVE
 * before allowing new Purchase Order creation or reassignment.
 */
const assertSupplierActiveForPo = async (supplierId, companyId, { session = null } = {}) => {
  if (!supplierId) {
    throw new AppError('Supplier is required.', {
      statusCode: 400,
      code: 'SUPPLIER_REQUIRED',
      fieldErrors: { supplier: 'Select an active supplier.' },
    });
  }

  const query = Supplier.findOne({ _id: supplierId, company: companyId });
  if (session) query.session(session);
  const supplier = await query;

  if (!supplier) {
    throw new AppError('Supplier not found in active company.', {
      statusCode: 404,
      code: 'SUPPLIER_NOT_FOUND',
      fieldErrors: { supplier: 'Selected supplier was not found.' },
    });
  }

  if (supplier.status === 'ARCHIVED') {
    throw new AppError(
      `Supplier "${supplier.name}" is archived and cannot be used for new purchase orders.`,
      {
        statusCode: 400,
        code: 'SUPPLIER_ARCHIVED',
        fieldErrors: { supplier: 'Archived suppliers cannot be used for new purchase orders.' },
      }
    );
  }

  if (supplier.status !== 'ACTIVE') {
    throw new AppError(
      `Supplier "${supplier.name}" is inactive. Activate this supplier before creating a purchase order.`,
      {
        statusCode: 400,
        code: 'SUPPLIER_INACTIVE',
        fieldErrors: { supplier: 'Selected supplier is inactive.' },
      }
    );
  }

  return supplier;
};

/**
 * Checks unresolved purchasing commitments before archiving a supplier.
 */
const checkSupplierDependencies = async (supplierId, companyId, session = null) => {
  const query = PurchaseOrder.find({
    company: companyId,
    supplier: supplierId,
    status: { $in: OPEN_PO_STATUSES },
  })
    .select('poNumber status destinationWarehouse items')
    .lean();

  if (session) query.session(session);
  const openOrders = await query;

  if (openOrders.length === 0) {
    return {
      blocked: false,
      openCount: 0,
      partiallyReceivedCount: 0,
      totalPoCount: await PurchaseOrder.countDocuments({ company: companyId, supplier: supplierId }),
      message: null,
      resolutionLinks: [],
    };
  }

  const partiallyReceivedCount = openOrders.filter((o) => o.status === 'PARTIALLY_RECEIVED').length;
  const count = openOrders.length;
  const noun = count === 1 ? 'purchase order is' : 'purchase orders are';

  return {
    blocked: true,
    openCount: count,
    partiallyReceivedCount,
    totalPoCount: await PurchaseOrder.countDocuments({ company: companyId, supplier: supplierId }),
    samplePoNumbers: openOrders.slice(0, 5).map((o) => o.poNumber),
    message: `This supplier cannot be archived because ${count} ${noun} still open.`,
    resolutionLinks: [
      { label: 'View Open Purchase Orders', to: `/purchase-orders?supplier=${supplierId}` },
    ],
  };
};

module.exports = {
  OPEN_PO_STATUSES,
  assertSupplierActiveForPo,
  checkSupplierDependencies,
};
