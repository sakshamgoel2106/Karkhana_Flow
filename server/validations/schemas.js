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
      displayName: Joi.string().trim().max(80).allow('', null).optional(),
      phone: Joi.string().trim().max(24).allow('', null).optional(),
      personalPreferences: Joi.object({
        dateFormat: Joi.string().valid('DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD').optional(),
        timezone: Joi.string().trim().max(60).optional(),
        defaultWarehouseId: objectId.allow(null, '').optional(),
        emailAlerts: Joi.boolean().optional(),
      }).optional(),
    }),
  },
  updatePassword: {
    body: Joi.object({
      currentPassword: Joi.string().allow('', null).optional(),
      newPassword: Joi.string().min(6).max(128).required().messages({
        'string.min': 'New password must be at least 6 characters.',
        'any.required': 'New password is required.',
      }),
    }),
  },
};

const structuredAddressSchema = Joi.object({
  addressLine1: Joi.string().trim().max(200).allow('', null).optional(),
  addressLine2: Joi.string().trim().max(200).allow('', null).optional(),
  landmark: Joi.string().trim().max(160).allow('', null).optional(),
  city: Joi.string().trim().max(80).allow('', null).optional(),
  district: Joi.string().trim().max(80).allow('', null).optional(),
  state: Joi.string().trim().max(80).allow('', null).optional(),
  stateCode: Joi.string().trim().max(10).allow('', null).optional(),
  pincode: Joi.string().trim().max(20).allow('', null).optional(),
  country: Joi.string().trim().max(80).allow('', null).optional(),
});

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
        currency: Joi.string().trim().max(10).optional(),
        requireTransferApproval: Joi.boolean().optional(),
      }).optional(),
    }),
  },
  update: {
    body: Joi.object({
      name: Joi.string().trim().min(2).max(120).optional(),
      code: Joi.string().trim().max(24).optional(),
      gstin: gstinField.optional(),
      address: Joi.string().trim().max(300).allow('', null).optional(),
      city: Joi.string().trim().max(80).allow('', null).optional(),
      state: Joi.string().trim().max(80).allow('', null).optional(),
      pincode: Joi.string().trim().max(20).allow('', null).optional(),
      email: Joi.string().trim().email({ tlds: { allow: false } }).allow('', null).optional().messages({
        'string.email': 'Enter a valid business email address.',
      }),
      phone: optionalEmptyString.max(30),
      alternatePhone: optionalEmptyString.max(30),
      businessCategory: Joi.string().trim().max(100).allow('', null).optional(),
      businessConstitution: Joi.string().trim().max(100).allow('', null).optional(),
      contactPerson: Joi.string().trim().max(120).allow('', null).optional(),
      registeredAddress: structuredAddressSchema.optional(),
      sameAsRegisteredAddress: Joi.boolean().optional(),
      billingAddress: structuredAddressSchema.optional(),
      applyPresetDefaults: Joi.boolean().optional(),
      settings: Joi.object({
        lowStockThreshold: Joi.number().min(0).optional(),
        requireTransferApproval: Joi.boolean().optional(),
        requireAdjustmentApproval: Joi.boolean().optional(),
        requireStockCountApproval: Joi.boolean().optional(),
        preventNegativeStock: Joi.boolean().optional(),
        barcodePreference: Joi.string().valid('SKU_OR_BARCODE', 'BARCODE_ONLY', 'AUTO_PREFIX').optional(),
        defaultWarehouseId: objectId.allow(null, '').optional(),
        defaultProductTrackingMode: Joi.string().valid('QUANTITY', 'LOT_BATCH', 'SERIAL').optional(),
        currency: Joi.string().trim().max(10).optional(),
        timezone: Joi.string().trim().max(60).optional(),
        dateFormat: Joi.string().valid('DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD').optional(),
        financialYearStartMonth: Joi.number().integer().min(1).max(12).optional(),
        numberFormat: Joi.string().valid('INDIAN', 'INTERNATIONAL').optional(),
        quantityPrecision: Joi.number().integer().min(0).max(4).optional(),
        currencyPrecision: Joi.number().integer().min(0).max(2).optional(),
        valuationMethod: Joi.string().optional(),
        industryPreset: Joi.string().optional(),
      }).optional(),
      billingSettings: Joi.object({
        legalName: Joi.string().trim().max(160).allow('', null).optional(),
        tradeName: Joi.string().trim().max(160).allow('', null).optional(),
        pan: Joi.string().trim().uppercase().max(10).allow('', null).optional(),
        cin: Joi.string().trim().uppercase().max(21).allow('', null).optional(),
        gstRegistered: Joi.boolean().optional(),
        gstRegistrationStatus: Joi.string().valid('REGISTERED', 'UNREGISTERED', 'COMPOSITION').optional(),
        website: Joi.string().trim().max(200).allow('', null).optional(),
        invoicePrefix: Joi.string().trim().uppercase().max(12).allow('', null).optional(),
        purchaseOrderPrefix: Joi.string().trim().uppercase().max(12).allow('', null).optional(),
        receiptPrefix: Joi.string().trim().uppercase().max(12).allow('', null).optional(),
        deliveryPrefix: Joi.string().trim().uppercase().max(12).allow('', null).optional(),
        useFinancialYear: Joi.boolean().optional(),
        defaultPaymentTermsDays: Joi.number().integer().min(0).max(365).optional(),
        defaultPaymentTermsText: Joi.string().trim().max(100).allow('', null).optional(),
        defaultNotes: Joi.string().trim().max(1000).allow('', null).optional(),
        defaultTerms: Joi.string().trim().max(2000).allow('', null).optional(),
        returnPolicy: Joi.string().trim().max(1000).allow('', null).optional(),
        additionalInstructions: Joi.string().trim().max(1000).allow('', null).optional(),
        showSignature: Joi.boolean().optional(),
        signatureName: Joi.string().trim().max(120).allow('', null).optional(),
        signatureDesignation: Joi.string().trim().max(120).allow('', null).optional(),
        bankDetails: Joi.object({
          accountHolder: Joi.string().trim().max(120).allow('', null).optional(),
          bankName: Joi.string().trim().max(120).allow('', null).optional(),
          accountNumber: Joi.string().trim().max(40).allow('', null).optional(),
          confirmAccountNumber: Joi.string().trim().max(40).allow('', null).optional(),
          ifsc: Joi.string().trim().uppercase().max(20).allow('', null).optional(),
          branch: Joi.string().trim().max(120).allow('', null).optional(),
          accountType: Joi.string().trim().max(40).allow('', null).optional(),
          upiId: Joi.string().trim().max(120).allow('', null).optional(),
          instructions: Joi.string().trim().max(500).allow('', null).optional(),
        }).optional(),
        paymentSettings: Joi.object({
          showBankDetailsOnInvoice: Joi.boolean().optional(),
          showUpiOnInvoice: Joi.boolean().optional(),
          showPaymentQrOnInvoice: Joi.boolean().optional(),
          acceptedPaymentMethods: Joi.array().items(Joi.string().trim().max(40)).optional(),
        }).optional(),
        branding: Joi.object({
          accentColor: Joi.string().trim().max(20).allow('', null).optional(),
          showLogoOnInvoice: Joi.boolean().optional(),
          footerMessage: Joi.string().trim().max(300).allow('', null).optional(),
        }).optional(),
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
      hsnCode: Joi.string().trim().uppercase().max(16).allow('', null).optional(),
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
      hsnCode: Joi.string().trim().uppercase().max(16).allow('', null).optional(),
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

const warehouseAddressValidation = Joi.object({
  country: Joi.string().trim().max(80).allow('').optional(),
  state: Joi.string().trim().max(80).allow('').optional(),
  city: Joi.string().trim().max(80).allow('').optional(),
  postalCode: Joi.string().trim().max(20).allow('').optional(),
  addressLine1: Joi.string().trim().max(200).allow('').optional(),
  addressLine2: Joi.string().trim().max(200).allow('').optional(),
});

const warehouseTypeValidation = Joi.string()
  .valid('MAIN', 'REGIONAL', 'MANUFACTURING', 'DISTRIBUTION', 'RETAIL', 'RAW_MATERIAL', 'FINISHED_GOODS', 'OTHER')
  .messages({
    'any.only': 'Select a valid warehouse type.',
  });

const warehouseSchemas = {
  create: {
    body: Joi.object({
      name: Joi.string().trim().min(2).max(100).required().messages({
        'string.empty': 'Warehouse name is required.',
        'string.min': 'Warehouse name must be at least 2 characters.',
        'string.max': 'Warehouse name must be 100 characters or fewer.',
        'any.required': 'Warehouse name is required.',
      }),
      code: Joi.string()
        .trim()
        .uppercase()
        .max(40)
        .pattern(/^[A-Z0-9-]+$/)
        .allow('', null)
        .optional()
        .messages({
          'string.max': 'Warehouse code must be 40 characters or fewer.',
          'string.pattern.base': 'Warehouse code may only contain uppercase letters, numbers, and hyphens.',
        }),
      autoGenerateCode: Joi.boolean().optional(),
      warehouseType: warehouseTypeValidation.optional(),
      manager: objectId.allow(null, '').optional().messages({
        'string.pattern.base': 'Selected warehouse manager is invalid.',
      }),
      contactNumber: Joi.string().trim().max(32).allow('', null).optional(),
      address: warehouseAddressValidation.optional(),
      location: Joi.string().trim().max(300).allow('', null).optional(),
      transitLeadTimeDays: Joi.number().integer().min(0).optional().messages({
        'number.integer': 'Transfer lead time must be a whole number of days.',
        'number.min': 'Transfer lead time cannot be negative.',
      }),
      transferCostPerUnit: Joi.number().min(0).optional().messages({
        'number.min': 'Transfer cost per unit cannot be negative.',
      }),
      isActive: Joi.boolean().strict().optional().messages({
        'boolean.base': 'Status must be a boolean value.',
      }),
    }),
  },
  update: {
    body: Joi.object({
      name: Joi.string().trim().min(2).max(100).optional().messages({
        'string.empty': 'Warehouse name cannot be blank.',
        'string.min': 'Warehouse name must be at least 2 characters.',
        'string.max': 'Warehouse name must be 100 characters or fewer.',
      }),
      code: Joi.string()
        .trim()
        .uppercase()
        .max(40)
        .pattern(/^[A-Z0-9-]+$/)
        .optional()
        .messages({
          'string.max': 'Warehouse code must be 40 characters or fewer.',
          'string.pattern.base': 'Warehouse code may only contain uppercase letters, numbers, and hyphens.',
        }),
      warehouseType: warehouseTypeValidation.optional(),
      manager: objectId.allow(null, '').optional().messages({
        'string.pattern.base': 'Selected warehouse manager is invalid.',
      }),
      contactNumber: Joi.string().trim().max(32).allow('', null).optional(),
      address: warehouseAddressValidation.optional(),
      location: Joi.string().trim().max(300).allow('', null).optional(),
      transitLeadTimeDays: Joi.number().integer().min(0).optional().messages({
        'number.integer': 'Transfer lead time must be a whole number of days.',
        'number.min': 'Transfer lead time cannot be negative.',
      }),
      transferCostPerUnit: Joi.number().min(0).optional().messages({
        'number.min': 'Transfer cost per unit cannot be negative.',
      }),
      isActive: Joi.boolean().strict().optional().messages({
        'boolean.base': 'Status must be a boolean value.',
      }),
    }),
  },
  status: {
    body: Joi.object({
      isActive: Joi.boolean().strict().required().messages({
        'boolean.base': 'Status must be a valid boolean (true or false).',
        'any.required': 'isActive status flag is required.',
      }),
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
  purchaseOrderItemId: objectId.allow(null, '').optional(),
  quantity: Joi.number().required().messages({
    'number.base': 'Quantity must be a valid number.',
    'any.required': 'Quantity is required.',
  }),
  unitCost: Joi.number().min(0).optional(),
  unitPrice: Joi.number().min(0).allow(null).optional(),
  taxRate: Joi.number().min(0).max(100).optional(),
  discount: Joi.number().min(0).optional(),
  hsnCode: Joi.string().trim().uppercase().max(16).allow('', null).optional(),
  sku: Joi.string().trim().max(80).allow('', null).optional(),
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
      supplier: objectId.allow(null, '').optional(),
      supplierReference: Joi.string().trim().max(120).allow(null, '').optional(),
      receiptDate: Joi.date().iso().allow(null, '').optional(),
      notes: Joi.string().trim().max(1000).allow(null, '').optional(),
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
  updateOperation: {
    body: Joi.object({
      type: Joi.string().valid('RECEIPT', 'DELIVERY', 'TRANSFER', 'ADJUSTMENT', 'RETURN').optional(),
      sourceWarehouse: objectId.allow(null, '').optional(),
      destinationWarehouse: objectId.allow(null, '').optional(),
      supplier: objectId.allow(null, '').optional(),
      supplierReference: Joi.string().trim().max(120).allow(null, '').optional(),
      receiptDate: Joi.date().iso().allow(null, '').optional(),
      notes: Joi.string().trim().max(1000).allow(null, '').optional(),
      items: Joi.array().items(operationItemSchema).min(1).optional(),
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
        name: Joi.string().trim().allow('', null).optional(),
        companyName: Joi.string().trim().allow('', null).optional(),
        contactName: Joi.string().trim().allow('', null).optional(),
        gstin: optionalEmptyString.max(20),
      }).required(),
      items: Joi.array().items(
        Joi.object({
          product: objectId.required(),
          quantity: Joi.number().greater(0).required().messages({
            'number.greater': 'Invoice item quantity must be positive.',
          }),
          unitPrice: Joi.number().min(0).optional().messages({
            'number.min': 'Selling price cannot be negative.',
          }),
          taxRate: Joi.number().min(0).max(100).optional(),
          discount: Joi.number().min(0).optional(),
          hsnCode: Joi.string().trim().uppercase().max(16).allow('', null).optional(),
        })
      ).min(1).required().messages({
        'array.min': 'Add at least one item to the invoice.',
      }),
      sourceWarehouse: objectId.allow(null, '').optional(),
      shippingCharge: Joi.number().min(0).optional(),
      otherCharges: Joi.number().min(0).optional(),
      discountTotal: Joi.number().min(0).optional(),
      idempotencyKey: Joi.string().trim().max(120).allow(null, '').optional(),
    }),
  },
  update: {
    body: Joi.object({
      customer: Joi.object().optional(),
      items: Joi.array().items(
        Joi.object({
          product: objectId.required(),
          quantity: Joi.number().greater(0).required(),
          unitPrice: Joi.number().min(0).optional(),
          taxRate: Joi.number().min(0).max(100).optional(),
          discount: Joi.number().min(0).optional(),
          hsnCode: Joi.string().trim().uppercase().max(16).allow('', null).optional(),
        })
      ).min(1).optional(),
      shippingCharge: Joi.number().min(0).optional(),
      otherCharges: Joi.number().min(0).optional(),
      discountTotal: Joi.number().min(0).optional(),
      status: Joi.string().valid('DRAFT', 'SENT', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED').optional(),
    }),
  },
  recordPayment: {
    body: Joi.object({
      amount: Joi.number().greater(0).required().messages({
        'number.greater': 'Payment amount must be greater than zero.',
        'any.required': 'Payment amount is required.',
      }),
      paymentMethod: Joi.string()
        .valid('UPI', 'BANK_TRANSFER', 'NEFT', 'RTGS', 'IMPS', 'CASH', 'CREDIT_CARD', 'NET_BANKING', 'CHEQUE', 'DEMAND_DRAFT', 'OTHER')
        .required()
        .messages({ 'any.only': 'Select a valid payment method.' }),
      transactionReference: Joi.string().trim().max(120).allow('', null).optional(),
      bankName: Joi.string().trim().max(120).allow('', null).optional(),
      payerDetails: Joi.string().trim().max(160).allow('', null).optional(),
      chequeNumber: Joi.string().trim().max(40).allow('', null).optional(),
      chequeDate: Joi.date().iso().allow(null, '').optional(),
      paymentDate: Joi.date().iso().allow(null, '').optional(),
      notes: Joi.string().trim().max(500).allow('', null).optional(),
      status: Joi.string().valid('SUCCESS', 'PENDING_CLEARANCE').optional(),
      idempotencyKey: Joi.string().trim().max(120).allow('', null).optional(),
    }),
  },
  clearance: {
    body: Joi.object({
      status: Joi.string().valid('SUCCESS', 'BOUNCED', 'PENDING_CLEARANCE').required(),
      notes: Joi.string().trim().max(500).allow('', null).optional(),
    }),
  },
  status: {
    body: Joi.object({
      status: Joi.string().valid('DRAFT', 'SENT', 'OVERDUE', 'CANCELLED', 'PAID', 'PARTIALLY_PAID').required(),
    }),
  },
};

const supplierAddressDetailsValidation = Joi.object({
  country: Joi.string().trim().max(80).allow('').optional(),
  state: Joi.string().trim().max(80).allow('').optional(),
  city: Joi.string().trim().max(80).allow('').optional(),
  postalCode: Joi.string().trim().max(20).allow('').optional(),
  addressLine1: Joi.string().trim().max(200).allow('').optional(),
  addressLine2: Joi.string().trim().max(200).allow('').optional(),
});

const paymentTermsTypeValidation = Joi.string()
  .valid('ADVANCE', 'ON_DELIVERY', 'NET', 'CUSTOM')
  .messages({ 'any.only': 'Select a valid payment terms type.' });

const preferredPaymentMethodValidation = Joi.string()
  .valid('BANK_TRANSFER', 'UPI', 'CASH', 'CHEQUE', 'CARD', 'OTHER', '')
  .messages({ 'any.only': 'Select a valid preferred payment method.' });

const supplierSchemas = {
  create: {
    body: Joi.object({
      name: Joi.string().trim().min(2).max(160).required().messages({
        'string.empty': 'Supplier name is required.',
        'string.min': 'Supplier name must be at least 2 characters.',
        'string.max': 'Supplier name must be 160 characters or fewer.',
        'any.required': 'Supplier name is required.',
      }),
      code: Joi.string()
        .trim()
        .uppercase()
        .max(40)
        .pattern(/^[A-Z0-9-]+$/)
        .allow('', null)
        .optional()
        .messages({
          'string.max': 'Supplier code must be 40 characters or fewer.',
          'string.pattern.base': 'Supplier code may only contain uppercase letters, numbers, and hyphens.',
        }),
      contactPerson: Joi.string().trim().max(120).allow('', null).optional(),
      email: Joi.string().trim().email({ tlds: { allow: false } }).max(160).allow('', null).optional().messages({
        'string.email': 'Enter a valid supplier email address.',
      }),
      phone: Joi.string().trim().max(32).allow('', null).optional(),
      gstin: gstinField.optional(),
      address: Joi.string().trim().max(400).allow('', null).optional(),
      addressDetails: supplierAddressDetailsValidation.optional(),
      leadTimeDays: Joi.number().integer().min(0).allow(null, '').optional().messages({
        'number.integer': 'Delivery lead time must be a whole number of days.',
        'number.min': 'Delivery lead time cannot be negative.',
      }),
      paymentTermsType: paymentTermsTypeValidation.optional(),
      paymentTermsDays: Joi.number().integer().min(0).allow(null, '').optional().messages({
        'number.integer': 'Credit days must be a whole number.',
        'number.min': 'Payment terms days cannot be negative.',
      }),
      preferredPaymentMethod: preferredPaymentMethodValidation.allow(null).optional(),
      notes: Joi.string().trim().max(1000).allow('', null).optional().messages({
        'string.max': 'Notes must be 1000 characters or fewer.',
      }),
      status: Joi.string().valid('ACTIVE', 'INACTIVE').optional(),
    }),
  },
  update: {
    body: Joi.object({
      name: Joi.string().trim().min(2).max(160).optional().messages({
        'string.empty': 'Supplier name cannot be blank.',
        'string.min': 'Supplier name must be at least 2 characters.',
        'string.max': 'Supplier name must be 160 characters or fewer.',
      }),
      code: Joi.string()
        .trim()
        .uppercase()
        .max(40)
        .pattern(/^[A-Z0-9-]+$/)
        .allow('', null)
        .optional()
        .messages({
          'string.max': 'Supplier code must be 40 characters or fewer.',
          'string.pattern.base': 'Supplier code may only contain uppercase letters, numbers, and hyphens.',
        }),
      contactPerson: Joi.string().trim().max(120).allow('', null).optional(),
      email: Joi.string().trim().email({ tlds: { allow: false } }).max(160).allow('', null).optional().messages({
        'string.email': 'Enter a valid supplier email address.',
      }),
      phone: Joi.string().trim().max(32).allow('', null).optional(),
      gstin: gstinField.optional(),
      address: Joi.string().trim().max(400).allow('', null).optional(),
      addressDetails: supplierAddressDetailsValidation.optional(),
      leadTimeDays: Joi.number().integer().min(0).allow(null, '').optional().messages({
        'number.integer': 'Delivery lead time must be a whole number of days.',
        'number.min': 'Delivery lead time cannot be negative.',
      }),
      paymentTermsType: paymentTermsTypeValidation.optional(),
      paymentTermsDays: Joi.number().integer().min(0).allow(null, '').optional().messages({
        'number.integer': 'Credit days must be a whole number.',
        'number.min': 'Payment terms days cannot be negative.',
      }),
      preferredPaymentMethod: preferredPaymentMethodValidation.allow(null).optional(),
      notes: Joi.string().trim().max(1000).allow('', null).optional().messages({
        'string.max': 'Notes must be 1000 characters or fewer.',
      }),
      status: Joi.string().valid('ACTIVE', 'INACTIVE', 'ARCHIVED').optional(),
    }),
  },
  status: {
    body: Joi.object({
      status: Joi.string().valid('ACTIVE', 'INACTIVE').required().messages({
        'any.only': 'Status must be ACTIVE or INACTIVE.',
        'any.required': 'Supplier status is required.',
      }),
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
      supplierReference: Joi.string().trim().max(120).allow(null, '').optional(),
      receiptDate: Joi.date().iso().allow(null, '').optional(),
      notes: Joi.string().trim().max(1000).allow(null, '').optional(),
      items: Joi.array().items(
        Joi.object({
          purchaseOrderItemId: objectId.allow(null, '').optional(),
          product: objectId.required(),
          quantity: Joi.number().greater(0).required().messages({
            'number.greater': 'Receive quantity must be greater than zero.',
          }),
          unitCost: Joi.number().min(0).optional(),
          serialNumbers: Joi.array().items(Joi.string()).optional(),
          lotNumber: Joi.string().trim().allow(null, '').optional(),
          expiryDate: Joi.date().iso().allow(null, '').optional(),
          lotAllocations: Joi.array().items(lotAllocItemSchema).optional(),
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
  auditSchemas,
  invoiceSchemas,
  supplierSchemas,
  purchaseOrderSchemas,
};
