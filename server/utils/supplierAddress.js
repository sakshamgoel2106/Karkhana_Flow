const {
  sanitizeAddress,
  hasStructuredAddressData,
  formatWarehouseLocation,
  validatePostalCodeForCountry,
  normalizeAndValidateContactNumber,
} = require('./warehouseAddress');

const PAYMENT_TERM_TYPES = ['ADVANCE', 'ON_DELIVERY', 'NET', 'CUSTOM'];
const PAYMENT_METHODS = ['BANK_TRANSFER', 'UPI', 'CASH', 'CHEQUE', 'CARD', 'OTHER'];
const SUPPLIER_STATUSES = ['ACTIVE', 'INACTIVE', 'ARCHIVED'];

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

const normalizeSupplierName = (name) => {
  if (typeof name !== 'string') return '';
  return name.trim().replace(/\s+/g, ' ');
};

const normalizeSupplierCode = (code) => {
  if (typeof code !== 'string') return '';
  return code.trim().toUpperCase().replace(/\s+/g, '-');
};

const formatSupplierLocation = (addressDetails = {}, fallbackAddress = '') =>
  formatWarehouseLocation(addressDetails, fallbackAddress);

const resolvePaymentTerms = ({ paymentTermsType, paymentTermsDays, existing = null } = {}) => {
  const type = paymentTermsType || existing?.paymentTermsType || 'NET';
  if (!PAYMENT_TERM_TYPES.includes(type)) {
    return { valid: false, error: 'Select a valid payment terms type.' };
  }

  if (type === 'ADVANCE' || type === 'ON_DELIVERY') {
    return { valid: true, paymentTermsType: type, paymentTermsDays: 0 };
  }

  if (type === 'CUSTOM') {
    if (paymentTermsDays === undefined || paymentTermsDays === null || paymentTermsDays === '') {
      return {
        valid: false,
        error: 'Custom credit days are required when Custom Days payment terms is selected.',
      };
    }
    const num = Number(paymentTermsDays);
    if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0) {
      return { valid: false, error: 'Credit days must be a non-negative whole number.' };
    }
    return { valid: true, paymentTermsType: 'CUSTOM', paymentTermsDays: num };
  }

  const rawNet =
    paymentTermsDays !== undefined && paymentTermsDays !== null && paymentTermsDays !== ''
      ? paymentTermsDays
      : existing?.paymentTermsDays ?? 30;
  const numNet = Number(rawNet);
  if (!Number.isFinite(numNet) || !Number.isInteger(numNet) || numNet < 0) {
    return { valid: false, error: 'Payment terms days must be a non-negative whole number.' };
  }
  return { valid: true, paymentTermsType: 'NET', paymentTermsDays: numNet };
};

const formatPaymentTermsLabel = (paymentTermsType, paymentTermsDays) => {
  if (paymentTermsType === 'ADVANCE') return 'Advance Payment';
  if (paymentTermsType === 'ON_DELIVERY') return 'Payment on Delivery';
  const days = Number(paymentTermsDays ?? 0);
  if (paymentTermsType === 'CUSTOM') return `Custom (${days} day${days === 1 ? '' : 's'})`;
  return `Net ${days} Day${days === 1 ? '' : 's'}`;
};

module.exports = {
  PAYMENT_TERM_TYPES,
  PAYMENT_METHODS,
  SUPPLIER_STATUSES,
  GSTIN_REGEX,
  normalizeSupplierName,
  normalizeSupplierCode,
  sanitizeAddress,
  hasStructuredAddressData,
  formatSupplierLocation,
  validatePostalCodeForCountry,
  normalizeAndValidateContactNumber,
  resolvePaymentTerms,
  formatPaymentTermsLabel,
};
