import {
  COUNTRIES,
  INDIAN_STATES,
  DIAL_CODES,
  getCountryConfig,
  splitPhoneInput,
  combinePhoneInput,
} from './warehouseUtils.js';

export { COUNTRIES, INDIAN_STATES, DIAL_CODES, getCountryConfig, splitPhoneInput, combinePhoneInput };

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export const PAYMENT_TERM_OPTIONS = [
  { key: 'ADVANCE', label: 'Advance Payment', type: 'ADVANCE', days: 0 },
  { key: 'ON_DELIVERY', label: 'Payment on Delivery', type: 'ON_DELIVERY', days: 0 },
  { key: 'NET_7', label: 'Net 7 Days', type: 'NET', days: 7 },
  { key: 'NET_15', label: 'Net 15 Days', type: 'NET', days: 15 },
  { key: 'NET_30', label: 'Net 30 Days', type: 'NET', days: 30 },
  { key: 'NET_45', label: 'Net 45 Days', type: 'NET', days: 45 },
  { key: 'NET_60', label: 'Net 60 Days', type: 'NET', days: 60 },
  { key: 'NET_90', label: 'Net 90 Days', type: 'NET', days: 90 },
  { key: 'CUSTOM', label: 'Custom Days', type: 'CUSTOM', days: null },
];

export const PAYMENT_METHOD_OPTIONS = [
  { code: '', label: 'Select payment method (optional)' },
  { code: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { code: 'UPI', label: 'UPI' },
  { code: 'CASH', label: 'Cash' },
  { code: 'CHEQUE', label: 'Cheque' },
  { code: 'CARD', label: 'Card' },
  { code: 'OTHER', label: 'Other' },
];

export const getPaymentMethodLabel = (code) => {
  const found = PAYMENT_METHOD_OPTIONS.find((m) => m.code === code);
  return found && found.code ? found.label : 'Not specified';
};

export const resolveTermOptionKey = (paymentTermsType, paymentTermsDays) => {
  if (paymentTermsType === 'ADVANCE') return 'ADVANCE';
  if (paymentTermsType === 'ON_DELIVERY') return 'ON_DELIVERY';
  if (paymentTermsType === 'CUSTOM') return 'CUSTOM';
  const days = Number(paymentTermsDays ?? 30);
  const preset = PAYMENT_TERM_OPTIONS.find((opt) => opt.type === 'NET' && opt.days === days);
  return preset ? preset.key : 'CUSTOM';
};

export const parseTermOptionKey = (key, customDays = 30) => {
  const found = PAYMENT_TERM_OPTIONS.find((o) => o.key === key);
  if (!found || key === 'CUSTOM') {
    return {
      paymentTermsType: 'CUSTOM',
      paymentTermsDays: customDays === '' || customDays === null ? '' : Number(customDays),
    };
  }
  return {
    paymentTermsType: found.type,
    paymentTermsDays: found.days,
  };
};

export const formatPaymentTermsLabel = (supplier) => {
  if (!supplier) return 'Net 30 Days';
  const type = supplier.paymentTermsType || 'NET';
  const days = Number(supplier.paymentTermsDays ?? 30);
  if (type === 'ADVANCE') return 'Advance Payment';
  if (type === 'ON_DELIVERY') return 'Payment on Delivery';
  if (type === 'CUSTOM') return `Custom (${days} day${days === 1 ? '' : 's'})`;
  return `Net ${days} Day${days === 1 ? '' : 's'}`;
};

export const formatSupplierAddress = (supplier) => {
  if (!supplier) return 'Not specified';
  const addr = supplier.addressDetails || {};
  const parts = [
    addr.addressLine1,
    addr.addressLine2,
    addr.city,
    addr.state,
    addr.postalCode,
    addr.country && addr.country !== 'India' ? addr.country : null,
  ]
    .map((s) => (typeof s === 'string' ? s.trim() : ''))
    .filter(Boolean);

  if (parts.length > 0) return parts.join(', ');
  if (supplier.address && supplier.address.trim()) return supplier.address.trim();
  return 'Not specified';
};

export const suggestExpectedDeliveryDate = (leadTimeDays) => {
  if (leadTimeDays === null || leadTimeDays === undefined || leadTimeDays === '') return '';
  const days = Number(leadTimeDays);
  if (!Number.isFinite(days) || days < 0) return '';
  const d = new Date(Date.now() + days * 86400000);
  return d.toISOString().slice(0, 10);
};

export const validateSupplierForm = (form) => {
  const errors = {};
  const sections = { basic: false, address: false, payment: false };

  const cleanName = String(form.name || '').trim().replace(/\s+/g, ' ');
  if (!cleanName) {
    errors.name = 'Supplier name is required.';
    sections.basic = true;
  } else if (cleanName.length < 2 || cleanName.length > 160) {
    errors.name = 'Supplier name must be between 2 and 160 characters.';
    sections.basic = true;
  }

  const cleanCode = String(form.code || '').trim().toUpperCase();
  if (cleanCode && (!/^[A-Z0-9-]+$/.test(cleanCode) || cleanCode.length > 40)) {
    errors.code = 'Code may only use uppercase letters, numbers, and hyphens (max 40 chars).';
    sections.basic = true;
  }

  const cleanEmail = String(form.email || '').trim();
  if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    errors.email = 'Enter a valid supplier email address.';
    sections.basic = true;
  }

  const countryCfg = getCountryConfig(form.addressDetails?.country || 'India');
  const combinedPhone = combinePhoneInput(form.dialCode, form.phoneBody);
  if (combinedPhone) {
    const digits = combinedPhone.replace(/[\s\-()]/g, '');
    if (!/^\+?[0-9]{7,15}$/.test(digits)) {
      errors.phone = 'Enter a valid contact number (7–15 digits).';
      sections.basic = true;
    } else if (countryCfg.name === 'India' && (digits.startsWith('+91') || !digits.startsWith('+'))) {
      const national = digits.startsWith('+91') ? digits.slice(3) : digits.replace(/^0/, '');
      if (!/^[6-9][0-9]{9}$/.test(national)) {
        errors.phone = 'Enter a valid 10-digit Indian mobile number (with or without +91).';
        sections.basic = true;
      }
    }
  }

  const cleanGstin = String(form.gstin || '').trim().toUpperCase();
  if (cleanGstin && !GSTIN_REGEX.test(cleanGstin)) {
    errors.gstin = 'Enter a valid 15-character GSTIN (e.g., 27AABCU9603R1ZM).';
    sections.basic = true;
  }

  const postal = String(form.addressDetails?.postalCode || '').trim();
  if (postal && !countryCfg.postalPattern.test(postal)) {
    errors['addressDetails.postalCode'] =
      countryCfg.name === 'India'
        ? 'Indian PIN code must be a valid 6-digit number.'
        : `Enter a valid ${countryCfg.postalLabel} (${countryCfg.postalHint}).`;
    sections.address = true;
  }

  if (form.leadTimeDays !== '' && form.leadTimeDays !== null && form.leadTimeDays !== undefined) {
    const lead = Number(form.leadTimeDays);
    if (!Number.isFinite(lead) || !Number.isInteger(lead) || lead < 0) {
      errors.leadTimeDays = 'Delivery lead time must be 0 or a positive whole number of days.';
      sections.payment = true;
    }
  }

  if (form.termOptionKey === 'CUSTOM') {
    const daysRaw = form.customDays;
    const days = Number(daysRaw);
    if (daysRaw === '' || daysRaw === null || daysRaw === undefined || !Number.isFinite(days) || !Number.isInteger(days) || days < 0) {
      errors.paymentTermsDays = 'Enter custom credit days (0 or a positive whole number).';
      sections.payment = true;
    }
  }

  if (form.notes && String(form.notes).length > 1000) {
    errors.notes = 'Notes must be 1000 characters or fewer.';
    sections.payment = true;
  }

  return { errors, sections };
};
