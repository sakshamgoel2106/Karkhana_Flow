export const WAREHOUSE_TYPES = [
  { code: 'MAIN', label: 'Main Hub' },
  { code: 'REGIONAL', label: 'Regional Hub' },
  { code: 'MANUFACTURING', label: 'Manufacturing Unit' },
  { code: 'DISTRIBUTION', label: 'Distribution Center' },
  { code: 'RETAIL', label: 'Retail Store' },
  { code: 'RAW_MATERIAL', label: 'Raw Material Store' },
  { code: 'FINISHED_GOODS', label: 'Finished Goods Store' },
  { code: 'OTHER', label: 'Other / General' },
];

export const getWarehouseTypeLabel = (code) => {
  const match = WAREHOUSE_TYPES.find((t) => t.code === code);
  return match ? match.label : 'Other / General';
};

export const COUNTRIES = [
  { name: 'India', dialCode: '+91', postalLabel: 'PIN Code', postalPlaceholder: 'e.g., 122001', postalPattern: /^[1-9][0-9]{5}$/, postalHint: '6-digit Indian PIN code' },
  { name: 'United States', dialCode: '+1', postalLabel: 'ZIP Code', postalPlaceholder: 'e.g., 94107', postalPattern: /^\d{5}(-\d{4})?$/, postalHint: '5-digit or ZIP+4 code' },
  { name: 'United Kingdom', dialCode: '+44', postalLabel: 'Postcode', postalPlaceholder: 'e.g., SW1A 1AA', postalPattern: /^[A-Za-z0-9\s-]{3,10}$/, postalHint: 'Valid UK postcode' },
  { name: 'Canada', dialCode: '+1', postalLabel: 'Postal Code', postalPlaceholder: 'e.g., M5V 2T6', postalPattern: /^[A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d$/, postalHint: 'Canadian postal code' },
  { name: 'Australia', dialCode: '+61', postalLabel: 'Postcode', postalPlaceholder: 'e.g., 2000', postalPattern: /^\d{4}$/, postalHint: '4-digit postcode' },
  { name: 'Singapore', dialCode: '+65', postalLabel: 'Postal Code', postalPlaceholder: 'e.g., 018956', postalPattern: /^\d{6}$/, postalHint: '6-digit postal code' },
  { name: 'United Arab Emirates', dialCode: '+971', postalLabel: 'Postal / PO Box', postalPlaceholder: 'e.g., 00000', postalPattern: /^[A-Za-z0-9\s-]{2,12}$/, postalHint: 'Postal or PO Box code' },
  { name: 'Germany', dialCode: '+49', postalLabel: 'Postleitzahl', postalPlaceholder: 'e.g., 10115', postalPattern: /^\d{5}$/, postalHint: '5-digit German postcode' },
  { name: 'Other', dialCode: '+', postalLabel: 'Postal Code', postalPlaceholder: 'Postal / Area code', postalPattern: /^[A-Za-z0-9\s-]{2,16}$/, postalHint: '2-16 alphanumeric characters' },
];

export const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh',
  'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir',
  'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Madhya Pradesh', 'Maharashtra',
  'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab',
  'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh',
  'Uttarakhand', 'West Bengal', 'Chandigarh',
];

export const DIAL_CODES = [
  { code: '+91', label: 'India (+91)' },
  { code: '+1', label: 'US / Canada (+1)' },
  { code: '+44', label: 'UK (+44)' },
  { code: '+971', label: 'UAE (+971)' },
  { code: '+65', label: 'Singapore (+65)' },
  { code: '+61', label: 'Australia (+61)' },
  { code: '+49', label: 'Germany (+49)' },
];

export const getCountryConfig = (countryName = 'India') =>
  COUNTRIES.find((c) => c.name === countryName) || COUNTRIES[COUNTRIES.length - 1];

export const formatWarehouseAddress = (warehouse) => {
  if (!warehouse) return 'No location recorded';
  const addr = warehouse.address || {};
  const parts = [
    addr.addressLine1,
    addr.addressLine2,
    addr.city,
    addr.state,
    addr.postalCode,
    addr.country && addr.country !== 'India' ? addr.country : null,
  ]
    .map((v) => (typeof v === 'string' ? v.trim() : ''))
    .filter(Boolean);

  if (parts.length > 0) return parts.join(', ');
  if (warehouse.location && warehouse.location.trim()) return warehouse.location.trim();
  return 'Location not specified';
};

export const splitPhoneInput = (raw = '', defaultDialCode = '+91') => {
  const clean = String(raw || '').trim();
  if (!clean) return { dialCode: defaultDialCode, phoneBody: '' };
  const sortedCodes = [...DIAL_CODES].sort((a, b) => b.code.length - a.code.length);
  for (const item of sortedCodes) {
    if (clean.startsWith(item.code)) {
      return {
        dialCode: item.code,
        phoneBody: clean.slice(item.code.length).trim(),
      };
    }
  }
  return { dialCode: defaultDialCode, phoneBody: clean };
};

export const combinePhoneInput = (dialCode, phoneBody) => {
  const body = String(phoneBody || '').trim();
  if (!body) return '';
  if (body.startsWith('+')) return body;
  const prefix = dialCode && dialCode !== '+' ? `${dialCode} ` : '';
  return `${prefix}${body}`.trim();
};

export const validateWarehouseForm = (form, { isEdit = false, autoGenerateCode = false } = {}) => {
  const errors = {};
  const cleanName = String(form.name || '').trim().replace(/\s+/g, ' ');
  if (!cleanName) {
    errors.name = 'Warehouse name is required.';
  } else if (cleanName.length < 2 || cleanName.length > 100) {
    errors.name = 'Warehouse name must be between 2 and 100 characters.';
  }

  const requireManualCode = isEdit || !autoGenerateCode;
  const cleanCode = String(form.code || '').trim().toUpperCase();
  if (requireManualCode && !cleanCode) {
    errors.code = 'Warehouse code is required when custom code mode is selected.';
  } else if (cleanCode && (!/^[A-Z0-9-]+$/.test(cleanCode) || cleanCode.length > 40)) {
    errors.code = 'Code may only use uppercase letters, numbers, and hyphens (max 40 chars).';
  }

  const countryCfg = getCountryConfig(form.address?.country || 'India');
  const postal = String(form.address?.postalCode || '').trim();
  if (postal && !countryCfg.postalPattern.test(postal)) {
    errors['address.postalCode'] =
      countryCfg.name === 'India'
        ? 'Indian PIN code must be a valid 6-digit number.'
        : `Enter a valid ${countryCfg.postalLabel} (${countryCfg.postalHint}).`;
  }

  const combinedPhone = combinePhoneInput(form.dialCode, form.phoneBody);
  if (combinedPhone) {
    const digits = combinedPhone.replace(/[\s\-()]/g, '');
    if (!/^\+?[0-9]{7,15}$/.test(digits)) {
      errors.contactNumber = 'Enter a valid contact number (7–15 digits).';
    } else if (countryCfg.name === 'India' && (digits.startsWith('+91') || !digits.startsWith('+'))) {
      const national = digits.startsWith('+91') ? digits.slice(3) : digits.replace(/^0/, '');
      if (!/^[6-9][0-9]{9}$/.test(national)) {
        errors.contactNumber = 'Enter a valid 10-digit Indian mobile number (with or without +91).';
      }
    }
  }

  const lead = Number(form.transitLeadTimeDays);
  if (form.transitLeadTimeDays === '' || form.transitLeadTimeDays === null || !Number.isFinite(lead) || !Number.isInteger(lead) || lead < 0) {
    errors.transitLeadTimeDays = 'Transfer lead time must be a non-negative whole number (0 or greater).';
  }

  const cost = Number(form.transferCostPerUnit);
  if (form.transferCostPerUnit === '' || form.transferCostPerUnit === null || !Number.isFinite(cost) || cost < 0) {
    errors.transferCostPerUnit = 'Transfer cost per unit must be 0 or a positive number.';
  }

  return errors;
};
