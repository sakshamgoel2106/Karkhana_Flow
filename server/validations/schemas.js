const Joi = require('joi');

const objectId = Joi.string().pattern(/^[0-9a-fA-F]{24}$/).messages({
  'string.pattern.base': 'Must be a valid record ID.',
});

const emailField = Joi.string().trim().lowercase().email({ tlds: { allow: false } }).messages({
  'string.email': 'Enter a valid email address.',
  'string.empty': 'Email address is required.',
  'any.required': 'Email address is required.',
});

const optionalEmptyString = Joi.string().allow('', null).optional();

const gstinField = Joi.string().trim().uppercase().allow('', null).pattern(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/).messages({
  'string.pattern.base': 'Enter a valid 15-character GSTIN (e.g., 27AABCA1234F1Z5) or leave blank.',
});

const authSchemas = {
  register: {
    body: Joi.object({
      name: Joi.string().trim().min(2).max(120).required().messages({
        'string.empty': 'Full name is required.',
        'string.min': 'Full name must be at least 2 characters.',
        'any.required': 'Full name is required.',
      }),
      email: emailField.required(),
      password: Joi.string().min(6).max(128).required().messages({
        'string.empty': 'Password is required.',
        'string.min': 'Password must be at least 6 characters.',
        'any.required': 'Password is required.',
      }),
    }),
  },
  login: {
    body: Joi.object({
      email: emailField.required(),
      password: Joi.string().min(1).required().messages({
        'string.empty': 'Password is required.',
        'any.required': 'Password is required.',
      }),
    }),
  },
  inviteLogin: {
    body: Joi.object({
      email: emailField.required(),
      token: Joi.string().trim().min(4).required().messages({
        'string.empty': 'Invitation code is required.',
        'string.min': 'Invitation code looks incomplete.',
        'any.required': 'Invitation code is required.',
      }),
      password: Joi.string().min(6).allow('', null).optional(),
    }),
  },
  forgotPassword: {
    body: Joi.object({
      email: emailField.required(),
    }),
  },
  verifyOtp: {
    body: Joi.object({
      email: emailField.required(),
      otp: Joi.string().trim().pattern(/^\d{6}$/).required().messages({
        'string.pattern.base': 'Enter the 6-digit OTP code.',
        'any.required': 'OTP code is required.',
      }),
    }),
  },
  resetPassword: {
    body: Joi.object({
      email: emailField.required(),
      resetToken: Joi.string().trim().min(6).required(),
      password: Joi.string().min(6).max(128).required().messages({
        'string.min': 'New password must be at least 6 characters.',
        'any.required': 'New password is required.',
      }),
    }),
  },
  googleAuth: {
    body: Joi.object({
      credential: Joi.string().trim().min(10).required().messages({
        'string.empty': 'Google sign-in token is missing.',
        'any.required': 'Google sign-in token is missing.',
      }),
    }),
  },
  updateProfile: {
    body: Joi.object({
      name: Joi.string().trim().min(2).max(120).optional().messages({
        'string.min': 'Name must be at least 2 characters.',
      }),
    }),
  },
  updatePassword: {
    body: Joi.object({
      currentPassword: Joi.string().min(1).required().messages({
        'string.empty': 'Current password is required.',
        'any.required': 'Current password is required.',
      }),
      newPassword: Joi.string().min(6).max(128).required().messages({
        'string.min': 'New password must be at least 6 characters.',
        'any.required': 'New password is required.',
      }),
    }),
  },
};

const companySchemas = {
  create: {
    body: Joi.object({
      name: Joi.string().trim().min(2).max(120).required().messages({
        'string.empty': 'Company name is required.',
        'string.min': 'Company name must be at least 2 characters.',
        'any.required': 'Company name is required.',
      }),
      code: optionalEmptyString.max(24),
      industryPreset: Joi.string().optional(),
      settings: Joi.object({
        lowStockThreshold: Joi.number().min(0).optional(),
        valuationMethod: Joi.string().optional(),
        industryPreset: Joi.string().optional(),
      }).optional(),
    }),
  },
  update: {
    body: Joi.object({
      name: Joi.string().trim().min(2).max(120).optional(),
      gstin: gstinField.optional(),
      email: Joi.string().trim().email({ tlds: { allow: false } }).allow('', null).optional().messages({
        'string.email': 'Enter a valid business email address.',
      }),
      phone: optionalEmptyString.max(30),
      settings: Joi.object({
        lowStockThreshold: Joi.number().min(0).optional(),
        requireTransferApproval: Joi.boolean().optional(),
        currency: Joi.string().trim().max(10).optional(),
        valuationMethod: Joi.string().optional(),
        industryPreset: Joi.string().optional(),
      }).optional(),
    }),
  },
};

const productSchemas = {
  create: {
    body: Joi.object({
      name: Joi.string().trim().min(1).max(200).required().messages({
        'string.empty': 'Product name is required.',
        'any.required': 'Product name is required.',
      }),
      sku: Joi.string().trim().min(1).max(80).required().messages({
        'string.empty': 'SKU is required.',
        'any.required': 'SKU is required.',
      }),
      barcode: optionalEmptyString.max(100),
      unitOfMeasure: Joi.string().trim().max(32).optional(),
      costPrice: Joi.number().min(0).optional().messages({
        'number.min': 'Cost price cannot be negative.',
      }),
      reorderLevel: Joi.number().min(0).optional().messages({
        'number.min': 'Reorder level cannot be negative.',
      }),
      prices: Joi.array().items(
        Joi.object({
          currency: Joi.string().trim().required(),
          amount: Joi.number().min(0).required().messages({
            'number.min': 'Price amount cannot be negative.',
          }),
        })
      ).optional(),
      trackingMode: Joi.string().optional(),
    }),
  },
  update: {
    body: Joi.object({
      name: Joi.string().trim().min(1).max(200).optional(),
      sku: Joi.string().trim().min(1).max(80).optional(),
      barcode: optionalEmptyString.max(100),
      costPrice: Joi.number().min(0).optional(),
      reorderLevel: Joi.number().min(0).optional(),
      prices: Joi.array().items(
        Joi.object({
          currency: Joi.string().trim().required(),
          amount: Joi.number().min(0).required(),
        })
      ).optional(),
      status: Joi.string().valid('ACTIVE', 'ARCHIVED').optional(),
    }),
  },
  bulkImport: {
    body: Joi.object({
      products: Joi.array().min(1).required().messages({
        'array.min': 'Provide at least one product row to import.',
        'any.required': 'Products list is required for import.',
      }),
    }),
  },
};

const warehouseSchemas = {
  create: {
    body: Joi.object({
      name: Joi.string().trim().min(1).max(160).required().messages({
        'string.empty': 'Warehouse name is required.',
        'any.required': 'Warehouse name is required.',
      }),
      code: Joi.string().trim().min(1).max(40).required().messages({
        'string.empty': 'Warehouse code is required.',
        'any.required': 'Warehouse code is required.',
      }),
      location: optionalEmptyString,
      transitLeadTimeDays: Joi.number().min(0).optional(),
      transferCostPerUnit: Joi.number().min(0).optional(),
    }),
  },
  update: {
    body: Joi.object({
      name: Joi.string().trim().min(1).max(160).optional(),
      code: Joi.string().trim().min(1).max(40).optional(),
      location: optionalEmptyString,
      transitLeadTimeDays: Joi.number().min(0).optional(),
      transferCostPerUnit: Joi.number().min(0).optional(),
      isActive: Joi.boolean().optional(),
    }),
  },
  bulkImport: {
    body: Joi.object({
      warehouses: Joi.array().min(1).required().messages({
        'array.min': 'Provide at least one warehouse row to import.',
      }),
    }),
  },
};

const lotAllocItemSchema = Joi.object({
  lotNumber: Joi.string().trim().required(),
  expiryDate: Joi.date().iso().allow(null, '').optional(),
  quantity: Joi.number().greater(0).required().messages({
    'number.greater': 'Lot quantity must be greater than zero.',
  }),
});

const operationItemSchema = Joi.object({
  product: objectId.required().messages({
    'any.required': 'Each line requires a valid product.',
  }),
  quantity: Joi.number().required().messages({
    'number.base': 'Quantity must be a valid number.',
    'any.required': 'Quantity is required.',
  }),
  unitCost: Joi.number().min(0).optional(),
  serialNumbers: Joi.array().items(Joi.string()).optional(),
  lotNumber: Joi.string().trim().allow(null, '').optional(),
  expiryDate: Joi.date().iso().allow(null, '').optional(),
  lotAllocations: Joi.array().items(lotAllocItemSchema).optional(),
});

const inventorySchemas = {
  createOperation: {
    body: Joi.object({
      type: Joi.string().valid('RECEIPT', 'DELIVERY', 'TRANSFER', 'ADJUSTMENT', 'RETURN').required().messages({
        'any.only': 'Operation type must be RECEIPT, DELIVERY, TRANSFER, ADJUSTMENT, or RETURN.',
        'any.required': 'Operation type is required.',
      }),
      sourceWarehouse: objectId.allow(null, '').optional(),
      destinationWarehouse: objectId.allow(null, '').optional(),
      originalOperation: objectId.allow(null, '').optional(),
      purchaseOrder: objectId.allow(null, '').optional(),
      returnDisposition: Joi.string().valid('SELLABLE', 'INSPECTION').allow(null, '').optional(),
      idempotencyKey: Joi.string().trim().max(120).allow(null, '').optional(),
      items: Joi.array().items(operationItemSchema).min(1).required().messages({
        'array.min': 'Add at least one item to proceed.',
        'any.required': 'At least one line item is required.',
      }),
    }).custom((val, helpers) => {
      if ((val.type === 'DELIVERY' || val.type === 'TRANSFER') && !val.sourceWarehouse) {
        return helpers.error('any.custom', { message: 'Source warehouse is required.' });
      }
      if ((val.type === 'RECEIPT' || val.type === 'TRANSFER' || val.type === 'RETURN' || val.type === 'ADJUSTMENT') && !val.destinationWarehouse) {
        return helpers.error('any.custom', { message: 'Destination warehouse is required.' });
      }
      if (val.type === 'TRANSFER' && val.sourceWarehouse && val.destinationWarehouse && val.sourceWarehouse === val.destinationWarehouse) {
        return helpers.error('any.custom', { message: 'Source and destination warehouses must be different.' });
      }
      if (val.type !== 'ADJUSTMENT') {
        for (const item of val.items || []) {
          if (Number(item.quantity) <= 0) {
            return helpers.error('any.custom', { message: `${val.type} quantities must be greater than zero.` });
          }
        }
      } else {
        for (const item of val.items || []) {
          if (Number(item.quantity) === 0) {
            return helpers.error('any.custom', { message: 'Adjustment quantity cannot be zero.' });
          }
        }
      }
      return val;
    }).messages({
      'any.custom': '{{#message}}',
    }),
  },
  createReturn: {
    body: Joi.object({
      originalOperation: objectId.required(),
      destinationWarehouse: objectId.required(),
      returnDisposition: Joi.string().valid('SELLABLE', 'INSPECTION').optional(),
      items: Joi.array().items(operationItemSchema).min(1).required(),
    }),
  },
};

const reservationSchemas = {
  create: {
    body: Joi.object({
      product: objectId.required().messages({ 'any.required': 'Select a product to reserve.' }),
      warehouse: objectId.required().messages({ 'any.required': 'Select a warehouse.' }),
      quantity: Joi.number().greater(0).required().messages({
        'number.greater': 'Reservation quantity must be greater than zero.',
        'any.required': 'Reservation quantity is required.',
      }),
      orderReference: Joi.string().trim().min(1).max(100).required().messages({
        'string.empty': 'Order reference is required.',
        'any.required': 'Order reference is required.',
      }),
    }),
  },
};

const auditSchemas = {
  create: {
    body: Joi.object({
      warehouse: objectId.required().messages({ 'any.required': 'Select a warehouse to audit.' }),
      productIds: Joi.array().items(objectId).min(1).required().messages({
        'array.min': 'Select at least one product to include in the audit.',
      }),
    }),
  },
  updateCounts: {
    body: Joi.object({
      items: Joi.array().items(
        Joi.object({
          _id: objectId.required(),
          countedQuantity: Joi.number().min(0).allow(null).optional().messages({
            'number.min': 'Physical audit count cannot be negative (zero is allowed).',
            'number.base': 'Enter a valid physical count.',
          }),
        })
      ).min(1).required(),
    }),
  },
};

const invoiceSchemas = {
  create: {
    body: Joi.object({
      customer: Joi.object({
        name: Joi.string().trim().min(1).required().messages({
          'string.empty': 'Customer name is required.',
        }),
        gstin: gstinField.optional(),
      }).required(),
      items: Joi.array().items(
        Joi.object({
          product: objectId.required(),
          quantity: Joi.number().greater(0).required().messages({
            'number.greater': 'Invoice item quantity must be positive.',
          }),
          unitPrice: Joi.number().min(0).optional(),
        })
      ).min(1).required(),
      sourceWarehouse: objectId.allow(null, '').optional(),
    }),
  },
  recordPayment: {
    body: Joi.object({
      amount: Joi.number().greater(0).required().messages({
        'number.greater': 'Payment amount must be greater than zero.',
        'any.required': 'Payment amount is required.',
      }),
      paymentMethod: Joi.string().trim().required(),
    }),
  },
};

const supplierSchemas = {
  create: {
    body: Joi.object({
      name: Joi.string().trim().min(1).max(160).required().messages({
        'string.empty': 'Supplier name is required.',
      }),
      code: optionalEmptyString.max(40),
      gstin: gstinField.optional(),
      email: Joi.string().trim().email({ tlds: { allow: false } }).allow('', null).optional().messages({
        'string.email': 'Enter a valid supplier email address.',
      }),
      paymentTermsDays: Joi.number().min(0).optional(),
    }),
  },
};

const purchaseOrderSchemas = {
  create: {
    body: Joi.object({
      supplier: objectId.required().messages({ 'any.required': 'Supplier is required.' }),
      destinationWarehouse: objectId.required().messages({ 'any.required': 'Destination warehouse is required.' }),
      items: Joi.array().items(
        Joi.object({
          product: objectId.required(),
          orderedQuantity: Joi.number().greater(0).required().messages({
            'number.greater': 'Ordered quantity must be greater than zero.',
          }),
          unitCost: Joi.number().min(0).optional(),
        })
      ).min(1).required().messages({ 'array.min': 'Add at least one item to the purchase order.' }),
      expectedDeliveryDate: Joi.date().iso().allow(null, '').optional(),
    }),
  },
  receive: {
    body: Joi.object({
      idempotencyKey: Joi.string().trim().max(120).allow(null, '').optional(),
      items: Joi.array().items(
        Joi.object({
          product: objectId.required(),
          quantity: Joi.number().greater(0).required().messages({
            'number.greater': 'Receive quantity must be greater than zero.',
          }),
          unitCost: Joi.number().min(0).optional(),
        })
      ).min(1).required(),
    }),
  },
};

const productionSchemas = {
  createBom: {
    body: Joi.object({
      name: Joi.string().trim().min(1).max(160).required(),
      finishedProduct: objectId.required(),
      outputQuantity: Joi.number().greater(0).required(),
      components: Joi.array().items(
        Joi.object({
          product: objectId.required(),
          quantityPerBatch: Joi.number().greater(0).required(),
          expectedWastagePercent: Joi.number().min(0).max(100).optional(),
        })
      ).min(1).required(),
    }),
  },
  createRun: {
    body: Joi.object({
      bom: objectId.required(),
      rawMaterialWarehouse: objectId.required(),
      finishedGoodsWarehouse: objectId.required(),
      plannedOutputQuantity: Joi.number().greater(0).optional(),
      actualOutputQuantity: Joi.number().greater(0).optional(),
    }),
  },
};

const serviceJobSchemas = {
  create: {
    body: Joi.object({
      title: Joi.string().trim().min(1).max(200).required().messages({
        'string.empty': 'Service job title is required.',
      }),
      warehouse: objectId.required().messages({ 'any.required': 'Warehouse is required.' }),
      technicianName: Joi.string().trim().min(1).max(120).required().messages({
        'string.empty': 'Technician name is required.',
      }),
    }),
  },
  partItems: {
    body: Joi.object({
      items: Joi.array().items(
        Joi.object({
          product: objectId.required(),
          quantity: Joi.number().greater(0).required().messages({
            'number.greater': 'Part quantity must be greater than zero.',
          }),
        })
      ).min(1).required(),
    }),
  },
};

module.exports = {
  authSchemas,
  companySchemas,
  productSchemas,
  warehouseSchemas,
  inventorySchemas,
  reservationSchemas,
  auditSchemas,
  invoiceSchemas,
  supplierSchemas,
  purchaseOrderSchemas,
  productionSchemas,
  serviceJobSchemas,
};
