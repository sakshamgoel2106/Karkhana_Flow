const TRACKING_MODES = {
  QUANTITY: {
    code: 'QUANTITY',
    label: 'Quantity Tracking',
    shortLabel: 'Quantity',
    readyForDailyUse: true,
    statusLabel: 'Ready for daily use',
    description:
      'Tracks warehouse stock counts, FIFO cost layers, receipts, deliveries, transfers, and stock counts.',
  },
  LOT_BATCH: {
    code: 'LOT_BATCH',
    label: 'Lot / Batch Tracking',
    shortLabel: 'Lot / Batch',
    readyForDailyUse: true,
    statusLabel: 'Ready for daily use',
    description:
      'Captures supplier lot numbers and expiry dates on receipt, suggests earliest-expiry FEFO picking on dispatch while preserving separate FIFO accounting layers.',
  },
  SERIAL: {
    code: 'SERIAL',
    label: 'Individual Serial Tracking',
    shortLabel: 'Serial',
    readyForDailyUse: true,
    statusLabel: 'Ready for daily use',
    description:
      'Captures one unique serial per unit on receipts and selects available serials across deliveries, transfers, ledger history, and customer returns.',
  },
};

const TRACKING_MODE_CODES = Object.keys(TRACKING_MODES);

const INDUSTRY_PRESETS = {
  RETAIL: {
    code: 'RETAIL',
    label: 'Retail',
    tagline: 'Shops, apparel, footwear & multi-variant consumer goods',
    defaults: {
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      requireTransferApproval: false,
      lowStockThreshold: 10,
      valuationMethod: 'FIFO',
      defaultProductTrackingMode: 'QUANTITY',
    },
    recommendedTrackingModes: ['QUANTITY'],
    emphasizeVariants: true,
    variantExamples: ['Size', 'Colour', 'Fit'],
    notes: 'Optimized for fast counter/store replenishment and separate SKU variants such as Size and Colour.',
  },
  GROCERY_FOOD: {
    code: 'GROCERY_FOOD',
    label: 'Grocery/Food',
    tagline: 'Supermarkets, bakeries, FMCG & temperature-sensitive stock',
    defaults: {
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      requireTransferApproval: true,
      lowStockThreshold: 25,
      valuationMethod: 'FIFO',
      defaultProductTrackingMode: 'QUANTITY',
    },
    recommendedTrackingModes: ['QUANTITY', 'LOT_BATCH'],
    emphasizeVariants: true,
    variantExamples: ['Pack Size', 'Weight', 'Flavour'],
    notes: 'Uses higher low-stock thresholds with FIFO movement and supports Lot/Batch expiry tracking alongside Quantity items.',
  },
  ELECTRONICS: {
    code: 'ELECTRONICS',
    label: 'Electronics',
    tagline: 'Appliances, IT hardware, mobile devices & components',
    defaults: {
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      requireTransferApproval: true,
      lowStockThreshold: 5,
      valuationMethod: 'FIFO',
      defaultProductTrackingMode: 'QUANTITY',
    },
    recommendedTrackingModes: ['QUANTITY', 'SERIAL'],
    emphasizeVariants: true,
    variantExamples: ['Storage', 'Colour', 'Spec'],
    notes: 'Requires hub transfer approvals for higher-value units and supports Serial-tracked devices alongside Quantity accessories.',
  },
  WHOLESALE_DISTRIBUTION: {
    code: 'WHOLESALE_DISTRIBUTION',
    label: 'Wholesale/Distribution',
    tagline: 'Regional hubs, B2B bulk distribution & trade supply',
    defaults: {
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      requireTransferApproval: true,
      lowStockThreshold: 50,
      valuationMethod: 'FIFO',
      defaultProductTrackingMode: 'QUANTITY',
    },
    recommendedTrackingModes: ['QUANTITY', 'LOT_BATCH'],
    emphasizeVariants: true,
    variantExamples: ['Case Pack', 'Grade'],
    notes: 'Sets larger stock thresholds and governed inter-warehouse transfers for multi-hub distribution.',
  },
  MANUFACTURING: {
    code: 'MANUFACTURING',
    label: 'Industrial Supply & Stock',
    tagline: 'Trade components, industrial stockists & finished goods distribution',
    defaults: {
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      requireTransferApproval: true,
      lowStockThreshold: 20,
      valuationMethod: 'FIFO',
      defaultProductTrackingMode: 'QUANTITY',
    },
    recommendedTrackingModes: ['QUANTITY', 'LOT_BATCH', 'SERIAL'],
    emphasizeVariants: true,
    variantExamples: ['Grade', 'Dimension', 'Finish'],
    notes: 'Supports mixed catalogs across bulk Quantity supplies, Lot/Batch items, and Serial-tracked units.',
  },
  SERVICE_REPAIR: {
    code: 'SERVICE_REPAIR',
    label: 'Spares & Parts Trade',
    tagline: 'Spare parts counters, component distribution & hardware stockists',
    defaults: {
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      requireTransferApproval: true,
      lowStockThreshold: 5,
      valuationMethod: 'FIFO',
      defaultProductTrackingMode: 'QUANTITY',
    },
    recommendedTrackingModes: ['QUANTITY', 'SERIAL'],
    emphasizeVariants: false,
    variantExamples: ['Compatibility', 'Revision'],
    notes: 'Keeps strict approval checks on spare-part transfers and accommodates Quantity consumables alongside Serial-tracked parts.',
  },
  CUSTOM: {
    code: 'CUSTOM',
    label: 'Custom',
    tagline: 'Flexible baseline for mixed or specialized operations',
    defaults: {
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      requireTransferApproval: true,
      lowStockThreshold: 10,
      valuationMethod: 'FIFO',
      defaultProductTrackingMode: 'QUANTITY',
    },
    recommendedTrackingModes: ['QUANTITY'],
    emphasizeVariants: true,
    variantExamples: ['Size', 'Colour'],
    notes: 'Neutral configurable baseline. Every policy and per-product tracking mode remains independently editable.',
  },
};

const INDUSTRY_PRESET_CODES = Object.keys(INDUSTRY_PRESETS);

const isValidIndustryPreset = (code) => Boolean(code && INDUSTRY_PRESETS[code]);
const isValidTrackingMode = (code) => Boolean(code && TRACKING_MODES[code]);

const getPresetDefinition = (code) => INDUSTRY_PRESETS[code] || INDUSTRY_PRESETS.CUSTOM;

const getEffectiveTrackingMode = (product) => {
  if (product && isValidTrackingMode(product.trackingMode)) {
    return product.trackingMode;
  }
  return 'QUANTITY';
};

const resolveSettingsForNewCompany = (incomingSettings = {}) => {
  const presetCode = incomingSettings.industryPreset || 'CUSTOM';
  const preset = getPresetDefinition(presetCode);
  return {
    currency: incomingSettings.currency ?? preset.defaults.currency,
    timezone: incomingSettings.timezone ?? preset.defaults.timezone,
    requireTransferApproval:
      incomingSettings.requireTransferApproval !== undefined
        ? Boolean(incomingSettings.requireTransferApproval)
        : preset.defaults.requireTransferApproval,
    lowStockThreshold:
      incomingSettings.lowStockThreshold !== undefined
        ? Number(incomingSettings.lowStockThreshold)
        : preset.defaults.lowStockThreshold,
    valuationMethod: incomingSettings.valuationMethod ?? preset.defaults.valuationMethod,
    industryPreset: preset.code,
    defaultProductTrackingMode: preset.defaults.defaultProductTrackingMode,
    presetUpdatedAt: new Date(),
  };
};

module.exports = {
  TRACKING_MODES,
  TRACKING_MODE_CODES,
  INDUSTRY_PRESETS,
  INDUSTRY_PRESET_CODES,
  isValidIndustryPreset,
  isValidTrackingMode,
  getPresetDefinition,
  getEffectiveTrackingMode,
  resolveSettingsForNewCompany,
};
