const asyncHandler = require('express-async-handler');
const mongoose = require('mongoose');
const Product = require('../models/Product');
const Stock = require('../models/Stock');
const StockLayer = require('../models/StockLayer');
const StockLedger = require('../models/StockLedger');
const Operation = require('../models/Operation');
const { AppError } = require('../utils/appError');
const { respondWithCache } = require('../middleware/cache.middleware');
const { CACHE_GROUPS, invalidateByMutation } = require('../services/cache/cache.service');
const {
  isValidTrackingMode,
  getEffectiveTrackingMode,
} = require('../config/industryPresets');

function sanitizeVariantAttributes(rawAttributes) {
  if (rawAttributes === undefined || rawAttributes === null) return undefined;
  if (!Array.isArray(rawAttributes)) {
    const err = new Error('variantAttributes must be an array of { name, value } entries');
    err.statusCode = 400;
    throw err;
  }

  const sanitized = [];
  for (const attr of rawAttributes) {
    const name = attr?.name !== undefined ? String(attr.name).trim() : '';
    const value = attr?.value !== undefined ? String(attr.value).trim() : '';
    if (!name && !value) continue;
    if (!name || !value) {
      const err = new Error('Each variant attribute requires both a name and a value');
      err.statusCode = 400;
      throw err;
    }
    sanitized.push({ name, value });
  }
  return sanitized;
}

async function resolveParentProduct(rawParentId, companyId, selfProductId = null) {
  if (rawParentId === undefined) return undefined;
  if (rawParentId === null || rawParentId === '') return null;

  const parentIdStr = String(rawParentId._id || rawParentId).trim();
  if (!mongoose.Types.ObjectId.isValid(parentIdStr)) {
    const err = new Error('Invalid parentProduct ID');
    err.statusCode = 400;
    throw err;
  }
  if (selfProductId && String(selfProductId) === parentIdStr) {
    const err = new Error('A product cannot be set as a variant of itself');
    err.statusCode = 400;
    throw err;
  }

  const query = { _id: parentIdStr };
  if (companyId) query.company = companyId;
  const parent = await Product.findOne(query).select('_id parentProduct');
  if (!parent) {
    const err = new Error('Referenced parent product not found in the active company');
    err.statusCode = 400;
    throw err;
  }
  return parent._id;
}

async function evaluateTrackingTransition(productId, companyId, currentMode, nextMode = null) {
  const scopeFilter = { product: productId };
  if (companyId) scopeFilter.company = companyId;

  const [stocks, layers, draftOperationsCount] = await Promise.all([
    Stock.find(scopeFilter).select('quantity reservedQuantity inspectionQuantity').lean(),
    StockLayer.find({ ...scopeFilter, remainingQuantity: { $gt: 0 } }).select('remainingQuantity').lean(),
    Operation.countDocuments({
      ...(companyId ? { company: companyId } : {}),
      status: 'DRAFT',
      'items.product': productId,
    }),
  ]);

  const onHandQuantity = stocks.reduce((sum, s) => sum + (Number(s.quantity) || 0), 0);
  const reservedQuantity = stocks.reduce((sum, s) => sum + (Number(s.reservedQuantity) || 0), 0);
  const inspectionQuantity = stocks.reduce((sum, s) => sum + (Number(s.inspectionQuantity) || 0), 0);
  const remainingLayerQuantity = layers.reduce((sum, l) => sum + (Number(l.remainingQuantity) || 0), 0);

  const blockers = {
    onHandQuantity,
    reservedQuantity,
    inspectionQuantity,
    remainingLayerQuantity,
    draftOperationsCount,
  };

  const hasBlockers =
    onHandQuantity > 0 ||
    reservedQuantity > 0 ||
    inspectionQuantity > 0 ||
    remainingLayerQuantity > 0 ||
    draftOperationsCount > 0;

  const allowed = !nextMode || nextMode === currentMode || !hasBlockers;

  let reason = null;
  if (hasBlockers) {
    const parts = [];
    if (onHandQuantity > 0) parts.push(`${onHandQuantity} unit(s) on hand`);
    if (reservedQuantity > 0) {
      parts.push(`${reservedQuantity} reserved unit(s)`);
    }
    if (draftOperationsCount > 0) parts.push(`${draftOperationsCount} open draft operation(s)`);
    reason =
      `Cannot change tracking mode while ${parts.join(', ')} exist. ` +
      'To transition safely without reinterpreting old stock or historical ledger entries: ' +
      '1) complete or cancel draft operations and reconcile any legacy reserved quantities, and ' +
      '2) bring on-hand stock across all warehouses to 0 via a validated Delivery, Adjustment, or Stock Count, then update the tracking mode.';
  }

  return { allowed, hasBlockers, blockers, reason };
}

// @desc    Get all products
// @route   GET /api/v1/products
// @access  Private
const getProducts = asyncHandler(async (req, res) => {
  const { search, category, status, trackingMode, parentProduct } = req.query;
  const filter = {};

  if (req.company) {
    filter.company = req.company._id;
  }

  if (search) {
    filter.$or = [
      { name: { $regex: search, $options: 'i' } },
      { sku: { $regex: search, $options: 'i' } },
      { barcode: { $regex: search, $options: 'i' } }
    ];
  }
  if (category) filter.category = category;
  if (status) filter.status = status;
  if (trackingMode) {
    if (!isValidTrackingMode(trackingMode)) {
      res.status(400);
      throw new Error(`Invalid trackingMode '${trackingMode}'`);
    }
    if (trackingMode === 'QUANTITY') {
      filter.$and = [
        ...(filter.$and || []),
        { $or: [{ trackingMode: 'QUANTITY' }, { trackingMode: { $exists: false } }, { trackingMode: null }] },
      ];
    } else {
      filter.trackingMode = trackingMode;
    }
  }
  if (parentProduct === 'root') {
    filter.parentProduct = null;
  } else if (parentProduct) {
    filter.parentProduct = parentProduct;
  }

  const hasHighCardinalitySearch = Boolean(search && String(search).trim());
  return respondWithCache({
    req,
    res,
    module: 'products',
    resource: 'list',
    group: CACHE_GROUPS.PRODUCTS,
    ttlSeconds: 180,
    isCacheable: !hasHighCardinalitySearch,
    query: { category, status, trackingMode, parentProduct },
    loader: async () =>
      Product.find(filter)
        .populate('parentProduct', 'name sku trackingMode')
        .sort({ createdAt: -1 }),
  });
});

// @desc    Lookup product(s) by exact barcode/SKU or search term
// @route   GET /api/v1/products/lookup
// @access  Private
const lookupProductByCode = asyncHandler(async (req, res) => {
  const code = String(req.query.code || req.query.barcode || req.query.search || '').trim();
  if (!code) {
    res.status(400);
    throw new Error('Provide code or barcode query parameter');
  }

  const companyFilter = req.company ? { company: req.company._id } : {};
  const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const exactRegex = new RegExp(`^${escapeRegex(code)}$`, 'i');

  const exactMatch = await Product.findOne({
    ...companyFilter,
    $or: [{ barcode: exactRegex }, { sku: exactRegex }],
  }).populate('parentProduct', 'name sku trackingMode');

  const partialMatches = await Product.find({
    ...companyFilter,
    $or: [
      { barcode: { $regex: escapeRegex(code), $options: 'i' } },
      { sku: { $regex: escapeRegex(code), $options: 'i' } },
      { name: { $regex: escapeRegex(code), $options: 'i' } },
    ],
  })
    .populate('parentProduct', 'name sku trackingMode')
    .limit(20)
    .sort({ createdAt: -1 });

  res.json({
    exactMatch: exactMatch || null,
    matches: partialMatches,
  });
});

// @desc    Get distinct product categories from active company's catalog
// @route   GET /api/v1/products/categories
// @access  Private
const getProductCategories = asyncHandler(async (req, res) => {
  const filter = { company: req.company._id };
  return respondWithCache({
    req,
    res,
    module: 'products',
    resource: 'categories',
    group: CACHE_GROUPS.PRODUCT_CATEGORIES,
    ttlSeconds: 900,
    query: {},
    loader: async () => {
      const rawCategories = await Product.distinct('category', filter);
      return rawCategories
        .map(c => (typeof c === 'string' ? c.trim() : ''))
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b));
    },
  });
});

// @desc    Create a product
// @route   POST /api/v1/products
// @access  Private
const createProduct = asyncHandler(async (req, res) => {
  const { 
    name, sku, barcode, hsnCode, description, category, prices, costPrice,
    leadTimeDays, safetyStockDays, minOrderQuantity,
    unitOfMeasure, reorderLevel, status,
    trackingMode, parentProduct, variantAttributes
  } = req.body;

  if (trackingMode !== undefined && !isValidTrackingMode(trackingMode)) {
    res.status(400);
    throw new Error(`Invalid tracking mode '${trackingMode}'. Supported values: QUANTITY, LOT_BATCH, SERIAL.`);
  }

  const skuQuery = { sku };
  if (req.company) skuQuery.company = req.company._id;

  const productExists = await Product.findOne(skuQuery);
  if (productExists) {
    throw new AppError('This SKU is already used in your company. Enter a different SKU.', {
      statusCode: 400,
      code: 'DUPLICATE_SKU',
      fieldErrors: { sku: 'This SKU is already used in your company. Enter a different SKU.' },
    });
  }

  const cleanBarcode = barcode !== undefined && barcode !== null ? String(barcode).trim() : '';
  if (cleanBarcode) {
    const barcodeQuery = { barcode: new RegExp(`^${cleanBarcode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') };
    if (req.company) barcodeQuery.company = req.company._id;
    const dupBarcode = await Product.findOne(barcodeQuery);
    if (dupBarcode) {
      throw new AppError(`Barcode '${cleanBarcode}' is already assigned to another product in your company.`, {
        statusCode: 400,
        code: 'DUPLICATE_BARCODE',
        fieldErrors: { barcode: `Barcode '${cleanBarcode}' is already used in your company.` },
      });
    }
  }

  const sanitizedAttributes = sanitizeVariantAttributes(variantAttributes);
  const resolvedParent = await resolveParentProduct(parentProduct, req.company?._id);

  const product = await Product.create({
    name, sku, barcode: cleanBarcode, hsnCode: hsnCode ? String(hsnCode).trim().toUpperCase() : '', description, category, prices, 
    costPrice: costPrice !== undefined ? costPrice : (prices?.[0]?.amount || 0),
    leadTimeDays: leadTimeDays || 4,
    safetyStockDays: safetyStockDays || 3,
    minOrderQuantity: minOrderQuantity || 1,
    unitOfMeasure, reorderLevel, status,
    trackingMode: trackingMode || 'QUANTITY',
    parentProduct: resolvedParent ?? null,
    variantAttributes: sanitizedAttributes || [],
    company: req.company?._id,
    owner: req.user._id
  });

  const populated = await Product.findById(product._id).populate('parentProduct', 'name sku trackingMode');
  await invalidateByMutation(req, 'PRODUCT_CHANGED');
  res.status(201).json(populated || product);
});

// @desc    Get product by ID
// @route   GET /api/v1/products/:id
// @access  Private
const getProductById = asyncHandler(async (req, res) => {
  const query = { _id: req.params.id };
  if (req.company) query.company = req.company._id;

  return respondWithCache({
    req,
    res,
    module: 'products',
    resource: `detail_${req.params.id}`,
    group: CACHE_GROUPS.PRODUCTS,
    ttlSeconds: 300,
    query: {},
    loader: async () => {
      const product = await Product.findOne(query).populate('parentProduct', 'name sku trackingMode');
      if (!product) {
        res.status(404);
        throw new Error('Product not found');
      }
      return product;
    },
  });
});

// @desc    Check whether a product can safely transition its tracking mode
// @route   GET /api/v1/products/:id/tracking-eligibility
// @access  Private
const getTrackingEligibility = asyncHandler(async (req, res) => {
  const query = { _id: req.params.id };
  if (req.company) query.company = req.company._id;

  const product = await Product.findOne(query);
  if (!product) {
    res.status(404);
    throw new Error('Product not found');
  }

  const currentTrackingMode = getEffectiveTrackingMode(product);
  const eligibility = await evaluateTrackingTransition(product._id, req.company?._id, currentTrackingMode);
  res.json({
    productId: product._id,
    currentTrackingMode,
    canChangeTrackingMode: !eligibility.hasBlockers,
    ...eligibility,
  });
});

// @desc    Update a product
// @route   PUT /api/v1/products/:id
// @access  Private
const updateProduct = asyncHandler(async (req, res) => {
  const { 
    name, sku, barcode, hsnCode, description, category, prices, costPrice,
    leadTimeDays, safetyStockDays, minOrderQuantity,
    unitOfMeasure, reorderLevel, status,
    trackingMode, parentProduct, variantAttributes
  } = req.body;

  if (trackingMode !== undefined && !isValidTrackingMode(trackingMode)) {
    res.status(400);
    throw new Error(`Invalid tracking mode '${trackingMode}'. Supported values: QUANTITY, LOT_BATCH, SERIAL.`);
  }

  const query = { _id: req.params.id };
  if (req.company) query.company = req.company._id;

  const product = await Product.findOne(query);

  if (product) {
    if (sku && sku !== product.sku) {
      const skuQuery = { sku };
      if (req.company) skuQuery.company = req.company._id;
      const productExists = await Product.findOne(skuQuery);
      if (productExists) {
        throw new AppError('This SKU is already used in your company. Enter a different SKU.', {
          statusCode: 400,
          code: 'DUPLICATE_SKU',
          fieldErrors: { sku: 'This SKU is already used in your company. Enter a different SKU.' },
        });
      }
    }

    if (barcode !== undefined) {
      const cleanBarcode = barcode !== null ? String(barcode).trim() : '';
      if (cleanBarcode && cleanBarcode.toLowerCase() !== (product.barcode || '').toLowerCase()) {
        const barcodeQuery = {
          _id: { $ne: product._id },
          barcode: new RegExp(`^${cleanBarcode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
        };
        if (req.company) barcodeQuery.company = req.company._id;
        const dupBarcode = await Product.findOne(barcodeQuery);
        if (dupBarcode) {
          throw new AppError(`Barcode '${cleanBarcode}' is already assigned to another product in your company.`, {
            statusCode: 400,
            code: 'DUPLICATE_BARCODE',
            fieldErrors: { barcode: `Barcode '${cleanBarcode}' is already used in your company.` },
          });
        }
      }
      product.barcode = cleanBarcode;
    }

    const currentMode = getEffectiveTrackingMode(product);
    if (trackingMode !== undefined && trackingMode !== currentMode) {
      const transition = await evaluateTrackingTransition(
        product._id,
        req.company?._id,
        currentMode,
        trackingMode
      );
      if (!transition.allowed) {
        return res.status(409).json({
          message: transition.reason,
          code: 'TRACKING_MODE_TRANSITION_BLOCKED',
          fromTrackingMode: currentMode,
          toTrackingMode: trackingMode,
          blockers: transition.blockers,
        });
      }
    }

    const sanitizedAttributes = sanitizeVariantAttributes(variantAttributes);
    const resolvedParent = await resolveParentProduct(parentProduct, req.company?._id, product._id);

    product.name = name || product.name;
    product.sku = sku || product.sku;
    if (hsnCode !== undefined) product.hsnCode = String(hsnCode || '').trim().toUpperCase();
    product.description = description !== undefined ? description : product.description;
    product.category = category !== undefined ? category : product.category;
    product.prices = prices !== undefined ? prices : product.prices;
    if (costPrice !== undefined) product.costPrice = costPrice;
    if (leadTimeDays !== undefined) product.leadTimeDays = leadTimeDays;
    if (safetyStockDays !== undefined) product.safetyStockDays = safetyStockDays;
    if (minOrderQuantity !== undefined) product.minOrderQuantity = minOrderQuantity;
    product.unitOfMeasure = unitOfMeasure !== undefined ? unitOfMeasure : product.unitOfMeasure;
    product.reorderLevel = reorderLevel !== undefined ? reorderLevel : product.reorderLevel;
    product.status = status || product.status;
    if (trackingMode !== undefined) {
      product.trackingMode = trackingMode;
    } else if (!product.trackingMode) {
      product.trackingMode = 'QUANTITY';
    }
    if (resolvedParent !== undefined) product.parentProduct = resolvedParent;
    if (sanitizedAttributes !== undefined) product.variantAttributes = sanitizedAttributes;

    const updatedProduct = await product.save();
    const populated = await Product.findById(updatedProduct._id).populate('parentProduct', 'name sku trackingMode');
    await invalidateByMutation(req, 'PRODUCT_CHANGED');
    res.json(populated || updatedProduct);
  } else {
    res.status(404);
    throw new Error('Product not found');
  }
});

// @desc    Delete a product
// @route   DELETE /api/v1/products/:id
// @access  Private
const deleteProduct = asyncHandler(async (req, res) => {
  const query = { _id: req.params.id };
  if (req.company) query.company = req.company._id;

  const product = await Product.findOne(query);

  if (!product) {
    res.status(404);
    throw new Error('Product not found');
  }

  // Check if product is in use in Stock or Ledger within active company
  const stockExists = await Stock.findOne({ company: req.company._id, product: product._id, quantity: { $gt: 0 } });
  if (stockExists) {
    res.status(400);
    throw new Error('Cannot delete product with existing stock in a warehouse. Archive it instead.');
  }

  const ledgerExists = await StockLedger.findOne({ company: req.company._id, product: product._id });
  if (ledgerExists) {
    res.status(400);
    throw new Error('Cannot delete product with operation history. Archive it instead.');
  }

  await product.deleteOne();
  await invalidateByMutation(req, 'PRODUCT_CHANGED');
  res.json({ message: 'Product removed' });
});

// @desc    Bulk create products from Excel / CSV / JSON
// @route   POST /api/v1/products/bulk
// @access  Private (COMPANY_ADMIN, ADMIN, MANAGER)
const createProductsBulk = asyncHandler(async (req, res) => {
  const products = req.body.products || req.body.items || req.body.data;

  if (!products || !Array.isArray(products) || products.length === 0) {
    res.status(400);
    throw new Error('Please provide an array of products to import');
  }

  const companyId = req.company ? req.company._id : null;
  const ownerId = req.user ? req.user._id : null;

  // Fetch existing SKUs & barcodes for duplicate detection and ParentSKU resolution
  const skuQuery = {};
  if (companyId) skuQuery.company = companyId;
  const existingProducts = await Product.find(skuQuery).select('sku barcode');
  const existingSkuToId = new Map(existingProducts.map(p => [p.sku.toLowerCase().trim(), p._id]));
  const existingBarcodeSet = new Set(
    existingProducts
      .map(p => (p.barcode || '').toLowerCase().trim())
      .filter(Boolean)
  );

  const created = [];
  const errors = [];
  const seenBatchSkus = new Set();
  const seenBatchBarcodes = new Set();

  // First validate standalone fields and build candidate queue so parents resolve regardless of row order
  const pendingRows = [];
  for (let idx = 0; idx < products.length; idx++) {
    const p = products[idx];
    const rowNum = idx + 1;

    const name = p.name ? String(p.name).trim() : '';
    const sku = p.sku ? String(p.sku).trim() : '';
    const barcode = p.barcode !== undefined && p.barcode !== null ? String(p.barcode).trim() : '';

    if (!name) {
      errors.push({
        row: rowNum,
        column: 'name',
        sku,
        error: 'Product name is required',
        correction: 'Enter a non-empty product name in the "name" column.',
      });
      continue;
    }
    if (!sku) {
      errors.push({
        row: rowNum,
        column: 'sku',
        sku,
        error: 'Product SKU is required',
        correction: 'Provide a unique SKU code in the "sku" column.',
      });
      continue;
    }

    const skuLower = sku.toLowerCase();
    if (existingSkuToId.has(skuLower)) {
      errors.push({
        row: rowNum,
        column: 'sku',
        sku,
        error: `SKU "${sku}" is already used in your company`,
        correction: `Change "${sku}" in the "sku" column to an unused SKU.`,
      });
      continue;
    }
    if (seenBatchSkus.has(skuLower)) {
      errors.push({
        row: rowNum,
        column: 'sku',
        sku,
        error: `Duplicate SKU "${sku}" found multiple times in this upload`,
        correction: `Ensure each row has a distinct value in the "sku" column.`,
      });
      continue;
    }

    const barcodeLower = barcode.toLowerCase();
    if (barcodeLower) {
      if (existingBarcodeSet.has(barcodeLower)) {
        errors.push({
          row: rowNum,
          column: 'barcode',
          sku,
          error: `Barcode "${barcode}" already exists in company catalog`,
          correction: `Assign a different barcode or leave the "barcode" column empty.`,
        });
        continue;
      }
      if (seenBatchBarcodes.has(barcodeLower)) {
        errors.push({
          row: rowNum,
          column: 'barcode',
          sku,
          error: `Duplicate barcode "${barcode}" found multiple times in this upload`,
          correction: `Use a unique value per product in the "barcode" column.`,
        });
        continue;
      }
      seenBatchBarcodes.add(barcodeLower);
    }

    const bulkTrackingMode = p.trackingMode ? String(p.trackingMode).trim().toUpperCase() : 'QUANTITY';
    if (!isValidTrackingMode(bulkTrackingMode)) {
      errors.push({
        row: rowNum,
        column: 'trackingMode',
        sku,
        error: `Invalid trackingMode "${p.trackingMode}"`,
        correction: 'Set "trackingMode" to QUANTITY, LOT_BATCH, or SERIAL.',
      });
      continue;
    }

    let sanitizedAttrs = [];
    try {
      if (Array.isArray(p.variantAttributes)) {
        sanitizedAttrs = sanitizeVariantAttributes(p.variantAttributes) || [];
      } else if (typeof p.variantAttributes === 'string' && p.variantAttributes.trim()) {
        const rawStr = p.variantAttributes.trim();
        if (rawStr.startsWith('[')) {
          sanitizedAttrs = sanitizeVariantAttributes(JSON.parse(rawStr)) || [];
        } else {
          sanitizedAttrs = rawStr
            .split(/[;,]/)
            .map(pair => pair.trim())
            .filter(Boolean)
            .map(pair => {
              const sep = pair.includes(':') ? ':' : '=';
              const [k, ...rest] = pair.split(sep);
              return { name: (k || '').trim(), value: rest.join(sep).trim() };
            })
            .filter(a => a.name && a.value);
        }
      }
    } catch (attrErr) {
      errors.push({
        row: rowNum,
        column: 'variantAttributes',
        sku,
        error: attrErr.message,
        correction: 'Use "Name: Value; Name2: Value2" (e.g., "Size: M; Colour: Blue").',
      });
      continue;
    }

    seenBatchSkus.add(skuLower);
    pendingRows.push({
      rowNum,
      name,
      sku,
      skuLower,
      barcode,
      barcodeLower,
      bulkTrackingMode,
      sanitizedAttrs,
      parentSku: p.parentSku ? String(p.parentSku).trim() : '',
      rawParentId: p.parentProduct || null,
      raw: p,
    });
  }

  let remaining = pendingRows;
  let progress = true;
  while (remaining.length > 0 && progress) {
    progress = false;
    const nextRemaining = [];

    for (const entry of remaining) {
      let resolvedParent = null;
      if (entry.rawParentId) {
        try {
          resolvedParent = await resolveParentProduct(entry.rawParentId, companyId);
        } catch (err) {
          errors.push({
            row: entry.rowNum,
            column: 'parentProduct',
            sku: entry.sku,
            error: err.message,
            correction: 'Verify parentProduct references an existing product in this company.',
          });
          progress = true;
          continue;
        }
      } else if (entry.parentSku) {
        const parentKey = entry.parentSku.toLowerCase();
        if (parentKey === entry.skuLower) {
          errors.push({
            row: entry.rowNum,
            column: 'parentSku',
            sku: entry.sku,
            error: 'A product cannot reference itself as parentSku',
            correction: 'Leave parentSku empty for parent products or point to a different parent SKU.',
          });
          progress = true;
          continue;
        }
        const matchedId = existingSkuToId.get(parentKey);
        if (!matchedId) {
          nextRemaining.push(entry);
          continue;
        }
        resolvedParent = matchedId;
      }

      try {
        const p = entry.raw;
        const currency = p.currency || (req.company?.settings?.currency || 'INR');
        const amount = Number(p.price !== undefined ? p.price : (p.amount !== undefined ? p.amount : (p.prices?.[0]?.amount || 0)));
        const costPrice = Number(p.costPrice !== undefined ? p.costPrice : (amount * 0.7));
        const leadTimeDays = Number(p.leadTimeDays || 4);
        const safetyStockDays = Number(p.safetyStockDays || 3);
        const minOrderQuantity = Number(p.minOrderQuantity || 1);
        const reorderLevel = Number(p.reorderLevel || 0);

        const newProduct = await Product.create({
          name: entry.name,
          sku: entry.sku,
          barcode: entry.barcode,
          description: p.description || '',
          category: p.category || 'General',
          prices: [{ currency, amount: isNaN(amount) ? 0 : amount }],
          costPrice: isNaN(costPrice) ? 0 : costPrice,
          leadTimeDays: isNaN(leadTimeDays) ? 4 : leadTimeDays,
          safetyStockDays: isNaN(safetyStockDays) ? 3 : safetyStockDays,
          minOrderQuantity: isNaN(minOrderQuantity) ? 1 : minOrderQuantity,
          unitOfMeasure: p.unitOfMeasure || 'Units',
          reorderLevel: isNaN(reorderLevel) ? 0 : reorderLevel,
          trackingMode: entry.bulkTrackingMode,
          parentProduct: resolvedParent,
          variantAttributes: entry.sanitizedAttrs,
          status: p.status === 'ARCHIVED' ? 'ARCHIVED' : 'ACTIVE',
          company: companyId,
          owner: ownerId
        });

        existingSkuToId.set(entry.skuLower, newProduct._id);
        if (entry.barcodeLower) existingBarcodeSet.add(entry.barcodeLower);
        created.push({ ...newProduct.toObject(), row: entry.rowNum });
        progress = true;
      } catch (err) {
        errors.push({
          row: entry.rowNum,
          column: 'row',
          sku: entry.sku,
          error: 'Could not save this product row.',
          correction: 'Verify price, costPrice, and leadTimeDays are valid non-negative numbers.',
        });
        progress = true;
      }
    }

    remaining = nextRemaining;
  }

  for (const unresolved of remaining) {
    errors.push({
      row: unresolved.rowNum,
      column: 'parentSku',
      sku: unresolved.sku,
      error: `Referenced parentSku "${unresolved.parentSku}" was not found in existing catalog or import batch`,
      correction: `Include a row for "${unresolved.parentSku}" or correct the spelling in "parentSku".`,
    });
  }

  if (created.length > 0) {
    await invalidateByMutation(req, 'PRODUCT_CHANGED');
  }

  res.status(201).json({
    message: `Successfully imported ${created.length} product(s)${errors.length ? ` (${errors.length} skipped or failed)` : ''}`,
    total: products.length,
    successCount: created.length,
    failedCount: errors.length,
    savedRows: created.map((c) => ({ row: c.row, _id: c._id, name: c.name, sku: c.sku })),
    created,
    errors
  });
});

module.exports = {
  getProducts,
  lookupProductByCode,
  getProductCategories,
  createProduct,
  createProductsBulk,
  getProductById,
  getTrackingEligibility,
  updateProduct,
  deleteProduct
};
