const WAREHOUSE_TYPES = [
  { code: 'MAIN', label: 'Main Hub' },
  { code: 'REGIONAL', label: 'Regional Hub' },
  { code: 'MANUFACTURING', label: 'Manufacturing Unit' },
  { code: 'DISTRIBUTION', label: 'Distribution Center' },
  { code: 'RETAIL', label: 'Retail Store' },
  { code: 'RAW_MATERIAL', label: 'Raw Material Store' },
  { code: 'FINISHED_GOODS', label: 'Finished Goods Store' },
  { code: 'OTHER', label: 'Other / General' },
];

const WAREHOUSE_TYPE_CODES = WAREHOUSE_TYPES.map((t) => t.code);

const INDIAN_STATE_ABBREVIATIONS = {
  'andhra pradesh': 'AP',
  'arunachal pradesh': 'AR',
  assam: 'AS',
  bihar: 'BR',
  chhattisgarh: 'CG',
  chattisgarh: 'CG',
  goa: 'GA',
  gujarat: 'GJ',
  haryana: 'HR',
  'himachal pradesh': 'HP',
  jharkhand: 'JH',
  karnataka: 'KA',
  kerala: 'KL',
  'madhya pradesh': 'MP',
  maharashtra: 'MH',
  manipur: 'MN',
  meghalaya: 'ML',
  mizoram: 'MZ',
  nagaland: 'NL',
  odisha: 'OD',
  orissa: 'OD',
  punjab: 'PB',
  rajasthan: 'RJ',
  sikkim: 'SK',
  'tamil nadu': 'TN',
  telangana: 'TS',
  tripura: 'TR',
  'uttar pradesh': 'UP',
  uttarakhand: 'UK',
  uttaranchal: 'UK',
  'west bengal': 'WB',
  'andaman and nicobar islands': 'AN',
  chandigarh: 'CH',
  'dadra and nagar haveli and daman and diu': 'DD',
  'dadra and nagar haveli': 'DN',
  'daman and diu': 'DD',
  delhi: 'DL',
  'new delhi': 'DL',
  'national capital territory of delhi': 'DL',
  'jammu and kashmir': 'JK',
  ladakh: 'LA',
  lakshadweep: 'LD',
  puducherry: 'PY',
  pondicherry: 'PY',
};

const VALID_STATE_CODES = new Set(Object.values(INDIAN_STATE_ABBREVIATIONS));

const COUNTRY_CONFIGS = {
  India: { code: 'IN', dialCode: '+91', postalLabel: 'PIN Code', postalPattern: /^[1-9][0-9]{5}$/, postalHint: '6-digit Indian PIN code (e.g., 122001)' },
  'United States': { code: 'US', dialCode: '+1', postalLabel: 'ZIP Code', postalPattern: /^\d{5}(-\d{4})?$/, postalHint: '5-digit or ZIP+4 code (e.g., 94107)' },
  'United Kingdom': { code: 'GB', dialCode: '+44', postalLabel: 'Postcode', postalPattern: /^[A-Za-z0-9\s-]{3,10}$/, postalHint: 'UK postcode (e.g., SW1A 1AA)' },
  Canada: { code: 'CA', dialCode: '+1', postalLabel: 'Postal Code', postalPattern: /^[A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d$/, postalHint: 'Canadian postal code (e.g., M5V 2T6)' },
  Australia: { code: 'AU', dialCode: '+61', postalLabel: 'Postcode', postalPattern: /^\d{4}$/, postalHint: '4-digit Australian postcode' },
  Singapore: { code: 'SG', dialCode: '+65', postalLabel: 'Postal Code', postalPattern: /^\d{6}$/, postalHint: '6-digit Singapore postal code' },
  'United Arab Emirates': { code: 'AE', dialCode: '+971', postalLabel: 'Postal Code', postalPattern: /^[A-Za-z0-9\s-]{2,12}$/, postalHint: 'Postal / PO Box code' },
  Germany: { code: 'DE', dialCode: '+49', postalLabel: 'Postleitzahl', postalPattern: /^\d{5}$/, postalHint: '5-digit German postal code' },
  Other: { code: 'GL', dialCode: '+', postalLabel: 'Postal Code', postalPattern: /^[A-Za-z0-9\s-]{2,16}$/, postalHint: '2-16 alphanumeric postal code' },
};

const normalizeWarehouseName = (name) => {
  if (typeof name !== 'string') return '';
  return name.trim().replace(/\s+/g, ' ');
};

const normalizeWarehouseCode = (code) => {
  if (typeof code !== 'string') return '';
  return code.trim().toUpperCase().replace(/\s+/g, '-');
};

const deriveStateAbbreviation = ({ country = 'India', state = '', fallbackLocation = '' } = {}) => {
  const cleanCountry = String(country || 'India').trim();
  const cleanState = String(state || '').trim();

  if (cleanState) {
    const lower = cleanState.toLowerCase().replace(/\s+/g, ' ');
    if (INDIAN_STATE_ABBREVIATIONS[lower]) {
      return INDIAN_STATE_ABBREVIATIONS[lower];
    }
    const upperTwo = cleanState.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleanCountry.toLowerCase() === 'india' && upperTwo.length === 2 && VALID_STATE_CODES.has(upperTwo)) {
      return upperTwo;
    }
    if (upperTwo.length >= 2) {
      return upperTwo.slice(0, 2);
    }
  }

  if (fallbackLocation) {
    const parts = String(fallbackLocation).toLowerCase().split(/[,/|-]/).map((s) => s.trim());
    for (const part of parts) {
      if (INDIAN_STATE_ABBREVIATIONS[part]) {
        return INDIAN_STATE_ABBREVIATIONS[part];
      }
    }
  }

  if (cleanCountry.toLowerCase() !== 'india') {
    const cfg = Object.entries(COUNTRY_CONFIGS).find(([name]) => name.toLowerCase() === cleanCountry.toLowerCase());
    if (cfg?.[1]?.code) return cfg[1].code;
    const cleaned = cleanCountry.toUpperCase().replace(/[^A-Z]/g, '');
    if (cleaned.length >= 2) return cleaned.slice(0, 2);
  }

  return 'GEN';
};

const sanitizeAddress = (rawAddress = {}) => {
  if (!rawAddress || typeof rawAddress !== 'object') {
    return {
      country: 'India',
      state: '',
      city: '',
      postalCode: '',
      addressLine1: '',
      addressLine2: '',
    };
  }
  return {
    country: String(rawAddress.country ?? 'India').trim() || 'India',
    state: String(rawAddress.state ?? '').trim(),
    city: String(rawAddress.city ?? '').trim(),
    postalCode: String(rawAddress.postalCode ?? '').trim(),
    addressLine1: String(rawAddress.addressLine1 ?? '').trim(),
    addressLine2: String(rawAddress.addressLine2 ?? '').trim(),
  };
};

const hasStructuredAddressData = (address = {}) =>
  Boolean(
    address &&
      (address.addressLine1 ||
        address.addressLine2 ||
        address.city ||
        address.state ||
        address.postalCode)
  );

const formatWarehouseLocation = (address = {}, fallbackLocation = '') => {
  if (hasStructuredAddressData(address)) {
    const segments = [
      address.addressLine1,
      address.addressLine2,
      address.city,
      address.state,
      address.postalCode,
      address.country && address.country !== 'India' ? address.country : null,
    ]
      .map((s) => (typeof s === 'string' ? s.trim() : ''))
      .filter(Boolean);
    if (segments.length > 0) {
      return segments.join(', ');
    }
  }
  return typeof fallbackLocation === 'string' ? fallbackLocation.trim() : '';
};

const validatePostalCodeForCountry = (postalCode, country = 'India') => {
  if (!postalCode || !String(postalCode).trim()) return null;
  const trimmed = String(postalCode).trim();
  const cfg = COUNTRY_CONFIGS[country] || COUNTRY_CONFIGS.Other;
  if (!cfg.postalPattern.test(trimmed)) {
    if (country === 'India') {
      return 'Indian PIN code must be a valid 6-digit number.';
    }
    return `Enter a valid ${cfg.postalLabel} (${cfg.postalHint}).`;
  }
  return null;
};

const normalizeAndValidateContactNumber = (rawNumber, country = 'India') => {
  if (rawNumber === undefined || rawNumber === null) {
    return { valid: true, value: '' };
  }
  const trimmed = String(rawNumber).trim();
  if (!trimmed) {
    return { valid: true, value: '' };
  }

  // Collapse spaces, hyphens, parentheses
  const cleaned = trimmed.replace(/[\s\-()]/g, '');
  if (!/^\+?[0-9]{7,15}$/.test(cleaned)) {
    return {
      valid: false,
      error: 'Enter a valid contact number (7 to 15 digits, optional country code like +91).',
    };
  }

  if (country === 'India') {
    let national = cleaned;
    if (cleaned.startsWith('+91')) {
      national = cleaned.slice(3);
    } else if (cleaned.startsWith('91') && cleaned.length === 12) {
      national = cleaned.slice(2);
    } else if (cleaned.startsWith('0') && cleaned.length === 11) {
      national = cleaned.slice(1);
    } else if (cleaned.startsWith('+') && !cleaned.startsWith('+91')) {
      // Explicit foreign country code entered on an Indian warehouse -> validate E.164 length
      return { valid: true, value: cleaned };
    }

    if (!/^[6-9][0-9]{9}$/.test(national)) {
      return {
        valid: false,
        error: 'Enter a valid 10-digit Indian mobile number (with or without +91).',
      };
    }
    return { valid: true, value: `+91 ${national}` };
  }

  const normalized = cleaned.startsWith('+') ? cleaned : cleaned;
  return { valid: true, value: normalized };
};

module.exports = {
  WAREHOUSE_TYPES,
  WAREHOUSE_TYPE_CODES,
  INDIAN_STATE_ABBREVIATIONS,
  COUNTRY_CONFIGS,
  normalizeWarehouseName,
  normalizeWarehouseCode,
  deriveStateAbbreviation,
  sanitizeAddress,
  hasStructuredAddressData,
  formatWarehouseLocation,
  validatePostalCodeForCountry,
  normalizeAndValidateContactNumber,
};
