/**
 * Shared Invoice Calculation, Indian GSTIN/Phone/PIN Validation & Formatting Utilities
 * Mirrors authoritative backend logic in server/utils/indianTaxAndValidation.js.
 */

export const GSTIN_FORMAT_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const UPI_ID_REGEX = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z0-9.-]{2,64}$/;
export const PINCODE_REGEX = /^[1-9][0-9]{5}$/;
export const EMAIL_REGEX = /^[^\s@]+@[^\s@.]+\.[a-zA-Z]{2,}$/;
const GSTIN_CHARSET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export const INDIAN_STATES_AND_UTS = [
  { code: '01', name: 'Jammu and Kashmir', isUnionTerritory: true, useUtgst: false },
  { code: '02', name: 'Himachal Pradesh', isUnionTerritory: false, useUtgst: false },
  { code: '03', name: 'Punjab', isUnionTerritory: false, useUtgst: false },
  { code: '04', name: 'Chandigarh', isUnionTerritory: true, useUtgst: true },
  { code: '05', name: 'Uttarakhand', isUnionTerritory: false, useUtgst: false },
  { code: '06', name: 'Haryana', isUnionTerritory: false, useUtgst: false },
  { code: '07', name: 'Delhi', isUnionTerritory: true, useUtgst: false },
  { code: '08', name: 'Rajasthan', isUnionTerritory: false, useUtgst: false },
  { code: '09', name: 'Uttar Pradesh', isUnionTerritory: false, useUtgst: false },
  { code: '10', name: 'Bihar', isUnionTerritory: false, useUtgst: false },
  { code: '11', name: 'Sikkim', isUnionTerritory: false, useUtgst: false },
  { code: '12', name: 'Arunachal Pradesh', isUnionTerritory: false, useUtgst: false },
  { code: '13', name: 'Nagaland', isUnionTerritory: false, useUtgst: false },
  { code: '14', name: 'Manipur', isUnionTerritory: false, useUtgst: false },
  { code: '15', name: 'Mizoram', isUnionTerritory: false, useUtgst: false },
  { code: '16', name: 'Tripura', isUnionTerritory: false, useUtgst: false },
  { code: '17', name: 'Meghalaya', isUnionTerritory: false, useUtgst: false },
  { code: '18', name: 'Assam', isUnionTerritory: false, useUtgst: false },
  { code: '19', name: 'West Bengal', isUnionTerritory: false, useUtgst: false },
  { code: '20', name: 'Jharkhand', isUnionTerritory: false, useUtgst: false },
  { code: '21', name: 'Odisha', isUnionTerritory: false, useUtgst: false },
  { code: '22', name: 'Chhattisgarh', isUnionTerritory: false, useUtgst: false },
  { code: '23', name: 'Madhya Pradesh', isUnionTerritory: false, useUtgst: false },
  { code: '24', name: 'Gujarat', isUnionTerritory: false, useUtgst: false },
  { code: '26', name: 'Dadra and Nagar Haveli and Daman and Diu', isUnionTerritory: true, useUtgst: true },
  { code: '27', name: 'Maharashtra', isUnionTerritory: false, useUtgst: false },
  { code: '29', name: 'Karnataka', isUnionTerritory: false, useUtgst: false },
  { code: '30', name: 'Goa', isUnionTerritory: false, useUtgst: false },
  { code: '31', name: 'Lakshadweep', isUnionTerritory: true, useUtgst: true },
  { code: '32', name: 'Kerala', isUnionTerritory: false, useUtgst: false },
  { code: '33', name: 'Tamil Nadu', isUnionTerritory: false, useUtgst: false },
  { code: '34', name: 'Puducherry', isUnionTerritory: true, useUtgst: false },
  { code: '35', name: 'Andaman and Nicobar Islands', isUnionTerritory: true, useUtgst: true },
  { code: '36', name: 'Telangana', isUnionTerritory: false, useUtgst: false },
  { code: '37', name: 'Andhra Pradesh', isUnionTerritory: false, useUtgst: false },
  { code: '38', name: 'Ladakh', isUnionTerritory: true, useUtgst: true },
  { code: '97', name: 'Other Territory', isUnionTerritory: true, useUtgst: false },
];

const STATE_BY_CODE = new Map(INDIAN_STATES_AND_UTS.map((s) => [s.code, s]));
STATE_BY_CODE.set('25', { code: '25', name: 'Daman and Diu (Legacy)', isUnionTerritory: true, useUtgst: true });
STATE_BY_CODE.set('28', { code: '28', name: 'Andhra Pradesh (Legacy)', isUnionTerritory: false, useUtgst: false });
STATE_BY_CODE.set('99', { code: '99', name: 'Centre Jurisdiction', isUnionTerritory: false, useUtgst: false });

const STATE_BY_NAME = new Map(INDIAN_STATES_AND_UTS.map((s) => [s.name.toLowerCase(), s]));
STATE_BY_NAME.set('new delhi', STATE_BY_CODE.get('07'));
STATE_BY_NAME.set('orissa', STATE_BY_CODE.get('21'));
STATE_BY_NAME.set('uttaranchal', STATE_BY_CODE.get('05'));
STATE_BY_NAME.set('pondicherry', STATE_BY_CODE.get('34'));

export function resolveIndianState(stateInput) {
  if (!stateInput) return null;
  const raw = String(stateInput).trim();
  if (!raw) return null;
  if (/^\d{2}$/.test(raw)) return STATE_BY_CODE.get(raw) || null;
  return STATE_BY_NAME.get(raw.toLowerCase().replace(/\s+/g, ' ')) || null;
}

export function computeGstinCheckDigit(prefix14) {
  const upper = String(prefix14 || '').trim().toUpperCase();
  if (upper.length !== 14) return null;
  let total = 0;
  for (let i = 0; i < 14; i += 1) {
    const codePoint = GSTIN_CHARSET.indexOf(upper[i]);
    if (codePoint === -1) return null;
    const factor = i % 2 === 0 ? 1 : 2;
    const product = codePoint * factor;
    total += Math.floor(product / 36) + (product % 36);
  }
  return GSTIN_CHARSET[(36 - (total % 36)) % 36];
}

export function validateGSTIN(rawGstin, { billingState = '', required = false } = {}) {
  const gstin = String(rawGstin || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!gstin) {
    return required
      ? { valid: false, normalized: '', error: 'GSTIN is required for GST-registered customers.' }
      : { valid: true, normalized: '', stateInfo: null };
  }
  if (gstin.length !== 15) {
    return { valid: false, normalized: gstin, error: 'GSTIN must contain exactly 15 characters.' };
  }
  if (!GSTIN_FORMAT_REGEX.test(gstin)) {
    return { valid: false, normalized: gstin, error: 'Enter a valid GSTIN format.' };
  }
  const stateCode = gstin.slice(0, 2);
  const stateInfo = STATE_BY_CODE.get(stateCode);
  if (!stateInfo) {
    return { valid: false, normalized: gstin, error: 'GSTIN state code is not recognized.' };
  }
  const expected = computeGstinCheckDigit(gstin.slice(0, 14));
  if (!expected || gstin[14] !== expected) {
    return { valid: false, normalized: gstin, error: 'GSTIN checksum is invalid. Please verify the number.' };
  }
  if (billingState && String(billingState).trim()) {
    const resolvedBill = resolveIndianState(billingState);
    if (resolvedBill && resolvedBill.code !== stateCode) {
      const legacyAp = (resolvedBill.code === '37' && stateCode === '28') || (resolvedBill.code === '28' && stateCode === '37');
      const legacyDd = (resolvedBill.code === '26' && stateCode === '25') || (resolvedBill.code === '25' && stateCode === '26');
      if (!legacyAp && !legacyDd) {
        return {
          valid: false,
          normalized: gstin,
          stateInfo,
          error: 'GSTIN state code does not match the registered billing state.',
        };
      }
    }
  }
  return { valid: true, normalized: gstin, stateInfo };
}

export function validateIndianMobile(rawPhone, { required = false } = {}) {
  const raw = String(rawPhone || '').trim();
  if (!raw) {
    return required
      ? { valid: false, normalized: '', error: 'Mobile number is required.' }
      : { valid: true, normalized: '' };
  }
  if (/[a-zA-Z]/.test(raw) || /[^0-9+\-\s()]/.test(raw)) {
    return { valid: false, normalized: raw, error: 'Enter a valid 10-digit Indian mobile number.' };
  }
  let digits = raw.replace(/[\s\-()]/g, '');
  if (digits.startsWith('+91')) digits = digits.slice(3);
  else if (digits.startsWith('91') && digits.length === 12) digits = digits.slice(2);
  else if (digits.startsWith('0') && digits.length === 11) digits = digits.slice(1);
  if (!/^[6-9]\d{9}$/.test(digits)) {
    return { valid: false, normalized: raw, error: 'Enter a valid 10-digit Indian mobile number.' };
  }
  return { valid: true, normalized: `+91 ${digits}` };
}

export function validateEmailAddress(rawEmail, { required = false } = {}) {
  const trimmed = String(rawEmail || '').trim().toLowerCase();
  if (!trimmed) {
    return required
      ? { valid: false, normalized: '', error: 'Email address is required.' }
      : { valid: true, normalized: '' };
  }
  if (trimmed.length > 160 || (trimmed.match(/@/g) || []).length !== 1 || trimmed.includes('..') || !EMAIL_REGEX.test(trimmed)) {
    return { valid: false, normalized: trimmed, error: 'Enter a valid email address.' };
  }
  return { valid: true, normalized: trimmed };
}

export function validateIndianPincode(rawPin, { required = false, country = 'India' } = {}) {
  const trimmed = String(rawPin || '').trim();
  if (!trimmed) {
    return required
      ? { valid: false, normalized: '', error: 'PIN code is required.' }
      : { valid: true, normalized: '' };
  }
  if (String(country || 'India').trim().toLowerCase() === 'india') {
    if (!PINCODE_REGEX.test(trimmed)) {
      return {
        valid: false,
        normalized: trimmed,
        error: 'Enter a valid 6-digit Indian PIN code (cannot start with 0).',
      };
    }
  } else if (trimmed.length < 2 || trimmed.length > 16) {
    return { valid: false, normalized: trimmed, error: 'Enter a valid postal code.' };
  }
  return { valid: true, normalized: trimmed };
}

export function validateCustomerForm(customer = {}, { requireShippingAddress = false } = {}) {
  const errors = {};
  const customerType = customer.customerType === 'INDIVIDUAL' ? 'INDIVIDUAL' : 'BUSINESS';
  const companyName = String(customer.companyName || '').trim().replace(/\s+/g, ' ');
  const contactName = String(customer.name || customer.contactName || '').trim().replace(/\s+/g, ' ');
  const displayName = companyName || contactName;

  if (!displayName) {
    errors['customer.name'] = customerType === 'BUSINESS'
      ? 'Customer or company name is required.'
      : 'Customer name is required.';
  } else if (displayName.length < 2 || displayName.length > 160) {
    errors['customer.name'] = 'Customer name must be between 2 and 160 characters.';
  }

  const addr = customer.address || {};
  const billCountry = String(addr.country || 'India').trim() || 'India';
  const billCity = String(addr.city || '').trim();
  const billState = String(addr.state || '').trim();
  if (billCity && /^\d+$/.test(billCity)) {
    errors['customer.address.city'] = 'Enter a valid city name.';
  }
  if (billCity && billCity.includes(',') && !billState) {
    errors['customer.address.city'] = 'Enter City and State in separate fields.';
  }
  if (billCountry.toLowerCase() === 'india' && billState && !resolveIndianState(billState)) {
    errors['customer.address.state'] = 'Select a valid Indian State or Union Territory.';
  }

  const pinCheck = validateIndianPincode(addr.pincode, { required: false, country: billCountry });
  if (!pinCheck.valid) errors['customer.address.pincode'] = pinCheck.error;

  const phoneCheck = validateIndianMobile(customer.phone, { required: false });
  if (!phoneCheck.valid) errors['customer.phone'] = phoneCheck.error;

  const emailCheck = validateEmailAddress(customer.email, { required: false });
  if (!emailCheck.valid) errors['customer.email'] = emailCheck.error;

  const gstCheck = validateGSTIN(customer.gstin, {
    billingState: billState || addr.stateCode,
    required: customer.gstRegistrationStatus === 'REGISTERED',
  });
  if (!gstCheck.valid) errors['customer.gstin'] = gstCheck.error;

  const sameAsBilling = customer.sameAsBilling !== false;
  if (requireShippingAddress) {
    const target = sameAsBilling ? addr : (customer.shippingAddress || {});
    const prefix = sameAsBilling ? 'customer.address' : 'customer.shippingAddress';
    if (!String(target.street || '').trim()) {
      errors[`${prefix}.street`] = 'Delivery address line is required for shipping.';
    }
    if (!String(target.city || '').trim()) {
      errors[`${prefix}.city`] = 'City is required for shipping.';
    }
    if (!String(target.state || '').trim()) {
      errors[`${prefix}.state`] = 'State / UT is required for shipping.';
    }
    const targetPin = validateIndianPincode(target.pincode, { required: true, country: target.country || 'India' });
    if (!targetPin.valid) {
      errors[`${prefix}.pincode`] = targetPin.error;
    }
  } else if (!sameAsBilling && customer.shippingAddress) {
    const ship = customer.shippingAddress;
    if (ship.city && /^\d+$/.test(String(ship.city).trim())) {
      errors['customer.shippingAddress.city'] = 'Enter a valid shipping city.';
    }
    const shipPin = validateIndianPincode(ship.pincode, { required: false, country: ship.country || 'India' });
    if (!shipPin.valid) errors['customer.shippingAddress.pincode'] = shipPin.error;
  }

  return errors;
}

export const isValidUpiId = (upiId) => UPI_ID_REGEX.test(String(upiId || '').trim());
export const isValidIfsc = (ifsc) => IFSC_REGEX.test(String(ifsc || '').trim().toUpperCase());
export const isValidPan = (pan) => PAN_REGEX.test(String(pan || '').trim().toUpperCase());

export const toPaise = (value) => {
  const num = Number(value);
  return Number.isFinite(num) ? Math.round(num * 100) : 0;
};

export const fromPaise = (paise) => Math.round(Number(paise) || 0) / 100;

export const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

export const formatINR = (amount, options = {}) => {
  const num = Number(amount) || 0;
  const formatted = num.toLocaleString('en-IN', {
    minimumFractionDigits: options.minimumFractionDigits ?? 2,
    maximumFractionDigits: options.maximumFractionDigits ?? 2,
  });
  return `₹${formatted}`;
};

export function computePlaceOfSupply({ company = {}, customer = {}, isInterState }) {
  const sellerState = resolveIndianState(company.state || company.gstin?.slice(0, 2));
  const buyerState = resolveIndianState(
    customer.shippingAddress?.state ||
    customer.shippingAddress?.stateCode ||
    customer.address?.state ||
    customer.address?.stateCode ||
    customer.gstin?.slice(0, 2)
  );
  let resolvedInterState = typeof isInterState === 'boolean' ? isInterState : null;
  if (resolvedInterState === null && sellerState && buyerState) {
    resolvedInterState = sellerState.code !== buyerState.code;
  }
  const finalInter = Boolean(resolvedInterState);
  const posState = buyerState || sellerState;
  return {
    isInterState: finalInter,
    useUtgst: !finalInter && Boolean(posState?.useUtgst),
    placeOfSupplyName: posState?.name || customer.address?.state || company.state || '',
    placeOfSupplyCode: posState?.code || '',
  };
}

export const calculateInvoiceLine = (item) => {
  const qty = Number(item?.quantity) || 0;
  const pricePaise = toPaise(item?.unitPrice || 0);
  const rate = Math.max(0, Number(item?.taxRate ?? 18));
  const disc = Math.max(0, Number(item?.discount) || 0);

  const basePaise = Math.round(qty * pricePaise);
  let discPaise = 0;
  if (disc > 0) {
    if (item?.discountType === 'FLAT') {
      discPaise = Math.min(basePaise, toPaise(disc));
    } else if (disc <= 100 && item?.discountType !== 'FLAT') {
      discPaise = Math.round((basePaise * disc) / 100);
    } else {
      discPaise = Math.min(basePaise, toPaise(disc));
    }
  }
  const taxablePaise = Math.max(0, basePaise - discPaise);
  const taxPaise = Math.round((taxablePaise * rate) / 100);
  const lineTotalPaise = taxablePaise + taxPaise;

  return {
    taxableAmount: fromPaise(taxablePaise),
    discountAmount: fromPaise(discPaise),
    taxAmount: fromPaise(taxPaise),
    lineTotal: fromPaise(lineTotalPaise),
  };
};

export const calculateInvoiceTotals = (
  items = [],
  isInterState = false,
  shippingCharge = 0,
  discountTotal = 0,
  options = {}
) => {
  const { otherCharges = 0, useUtgst = false, roundOff = 0, autoRoundOff = false } = options;
  let subtotalPaise = 0;
  let totalTaxPaise = 0;
  let cgstPaise = 0;
  let sgstPaise = 0;
  let utgstPaise = 0;
  let igstPaise = 0;
  const taxGroupMap = new Map();

  for (const item of items) {
    const qty = Number(item?.quantity) || 0;
    const pricePaise = toPaise(item?.unitPrice || 0);
    const rate = Math.max(0, Number(item?.taxRate ?? 18));
    const disc = Math.max(0, Number(item?.discount) || 0);
    const hsnCode = String(item?.hsnCode || '').trim().toUpperCase();

    const basePaise = Math.round(qty * pricePaise);
    let discPaise = 0;
    if (disc > 0) {
      if (item?.discountType === 'FLAT') discPaise = Math.min(basePaise, toPaise(disc));
      else if (disc <= 100 && item?.discountType !== 'FLAT') discPaise = Math.round((basePaise * disc) / 100);
      else discPaise = Math.min(basePaise, toPaise(disc));
    }

    const taxablePaise = Math.max(0, basePaise - discPaise);
    const lineTaxPaise = Math.round((taxablePaise * rate) / 100);
    subtotalPaise += taxablePaise;
    totalTaxPaise += lineTaxPaise;

    let lc = 0;
    let ls = 0;
    let lu = 0;
    let li = 0;
    if (isInterState) {
      li = lineTaxPaise;
    } else {
      lc = Math.floor(lineTaxPaise / 2);
      const rest = lineTaxPaise - lc;
      if (useUtgst) lu = rest;
      else ls = rest;
    }
    cgstPaise += lc;
    sgstPaise += ls;
    utgstPaise += lu;
    igstPaise += li;

    const key = `${hsnCode || 'UNSPECIFIED'}::${rate}`;
    if (!taxGroupMap.has(key)) {
      taxGroupMap.set(key, {
        hsnCode,
        taxRate: rate,
        taxablePaise: 0,
        cgstPaise: 0,
        sgstPaise: 0,
        utgstPaise: 0,
        igstPaise: 0,
        totalTaxPaise: 0,
      });
    }
    const grp = taxGroupMap.get(key);
    grp.taxablePaise += taxablePaise;
    grp.cgstPaise += lc;
    grp.sgstPaise += ls;
    grp.utgstPaise += lu;
    grp.igstPaise += li;
    grp.totalTaxPaise += lineTaxPaise;
  }

  const shippingPaise = Math.max(0, toPaise(shippingCharge));
  const otherPaise = Math.max(0, toPaise(otherCharges));
  const extraDiscountPaise = Math.max(0, toPaise(discountTotal));

  const beforeRoundPaise = Math.max(
    0,
    subtotalPaise + totalTaxPaise + shippingPaise + otherPaise - extraDiscountPaise
  );
  let roundOffPaise = toPaise(roundOff);
  if (autoRoundOff) {
    roundOffPaise = Math.round(beforeRoundPaise / 100) * 100 - beforeRoundPaise;
  }

  const grandTotalPaise = Math.max(0, beforeRoundPaise + roundOffPaise);

  return {
    subtotal: fromPaise(subtotalPaise),
    totalTax: fromPaise(totalTaxPaise),
    cgst: fromPaise(cgstPaise),
    sgst: fromPaise(sgstPaise),
    utgst: fromPaise(utgstPaise),
    igst: fromPaise(igstPaise),
    shippingCharge: fromPaise(shippingPaise),
    otherCharges: fromPaise(otherPaise),
    discountTotal: fromPaise(extraDiscountPaise),
    roundOff: fromPaise(roundOffPaise),
    grandTotal: fromPaise(grandTotalPaise),
    taxSummary: Array.from(taxGroupMap.values()).map((g) => ({
      hsnCode: g.hsnCode,
      taxRate: g.taxRate,
      taxableAmount: fromPaise(g.taxablePaise),
      cgstRate: isInterState ? 0 : g.taxRate / 2,
      cgstAmount: fromPaise(g.cgstPaise),
      sgstRate: isInterState || useUtgst ? 0 : g.taxRate / 2,
      sgstAmount: fromPaise(g.sgstPaise),
      utgstRate: !isInterState && useUtgst ? g.taxRate / 2 : 0,
      utgstAmount: fromPaise(g.utgstPaise),
      igstRate: isInterState ? g.taxRate : 0,
      igstAmount: fromPaise(g.igstPaise),
      totalTax: fromPaise(g.totalTaxPaise),
    })),
  };
};

export function numberToIndianWords(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0) return 'Zero Rupees Only';

  const paiseTotal = Math.round(num * 100);
  const rupees = Math.floor(paiseTotal / 100);
  const paise = paiseTotal % 100;

  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  function inWords(val) {
    if (val === 0) return '';
    if (val < 20) return ones[val];
    if (val < 100) return `${tens[Math.floor(val / 10)]}${val % 10 ? ` ${ones[val % 10]}` : ''}`;
    if (val < 1000) return `${ones[Math.floor(val / 100)]} Hundred${val % 100 ? ` and ${inWords(val % 100)}` : ''}`;
    if (val < 100000) return `${inWords(Math.floor(val / 1000))} Thousand${val % 1000 ? ` ${inWords(val % 1000)}` : ''}`;
    if (val < 10000000) return `${inWords(Math.floor(val / 100000))} Lakh${val % 100000 ? ` ${inWords(val % 100000)}` : ''}`;
    return `${inWords(Math.floor(val / 10000000))} Crore${val % 10000000 ? ` ${inWords(val % 10000000)}` : ''}`;
  }

  const parts = [];
  if (rupees > 0) parts.push(`${rupees === 1 ? 'Rupee' : 'Rupees'} ${inWords(rupees)}`);
  if (paise > 0) parts.push(`${inWords(paise)} Paise`);
  return `${parts.join(' and ').replace(/\s+/g, ' ').trim()} Only`;
}

export const INVOICE_STATUSES = {
  DRAFT: 'DRAFT',
  SENT: 'SENT',
  PARTIALLY_PAID: 'PARTIALLY_PAID',
  PAID: 'PAID',
  OVERDUE: 'OVERDUE',
  CANCELLED: 'CANCELLED',
};

export function getInvoiceFinancialSummary(invoice = {}) {
  const originalPaise = Math.max(0, toPaise(invoice?.totalAmount || 0));
  const creditPaise = Math.max(0, toPaise(invoice?.creditAdjustments || 0));
  const effectivePaise = Math.max(0, originalPaise - creditPaise);

  const payments = Array.isArray(invoice?.payments) ? invoice.payments : [];
  const settledPaidPaise =
    payments.length > 0
      ? payments
          .filter((p) => p && (p.status === 'SUCCESS' || !p.status))
          .reduce((sum, p) => sum + toPaise(p.amount || 0), 0)
      : Math.max(0, toPaise(invoice?.paidAmount || 0));

  const pendingClearancePaise = payments
    .filter((p) => p && p.status === 'PENDING_CLEARANCE')
    .reduce((sum, p) => sum + toPaise(p.amount || 0), 0);

  const status = String(invoice?.status || 'SENT').toUpperCase();
  const isDraft = status === INVOICE_STATUSES.DRAFT;
  const isCancelled = status === INVOICE_STATUSES.CANCELLED;
  const isExplicitPaid = status === INVOICE_STATUSES.PAID;

  const backendSummary = invoice?.financialSummary;
  const settledPaise =
    backendSummary && typeof backendSummary.settledPaidAmount === 'number'
      ? Math.min(effectivePaise, toPaise(backendSummary.settledPaidAmount))
      : Math.min(effectivePaise, settledPaidPaise);
  const pendingPaise =
    backendSummary && typeof backendSummary.pendingClearanceAmount === 'number'
      ? toPaise(backendSummary.pendingClearanceAmount)
      : pendingClearancePaise;
  const outstandingPaise =
    backendSummary && typeof backendSummary.outstandingAmount === 'number'
      ? toPaise(backendSummary.outstandingAmount)
      : isDraft || isCancelled || isExplicitPaid
        ? 0
        : Math.max(0, effectivePaise - settledPaise);
  const collectiblePaise =
    backendSummary && typeof backendSummary.collectibleAmount === 'number'
      ? toPaise(backendSummary.collectibleAmount)
      : isDraft || isCancelled || isExplicitPaid
        ? 0
        : Math.max(0, outstandingPaise - pendingPaise);

  const isOverdue =
    typeof backendSummary?.isOverdue === 'boolean'
      ? backendSummary.isOverdue
      : !isDraft &&
        !isCancelled &&
        !isExplicitPaid &&
        outstandingPaise > 0 &&
        Boolean(status === INVOICE_STATUSES.OVERDUE || (invoice?.dueDate && new Date(invoice.dueDate) < new Date()));
  const isFullyPaid =
    typeof backendSummary?.isFullyPaid === 'boolean'
      ? backendSummary.isFullyPaid
      : !isDraft && !isCancelled && (isExplicitPaid || outstandingPaise === 0);
  const isPartiallyPaid =
    typeof backendSummary?.isPartiallyPaid === 'boolean'
      ? backendSummary.isPartiallyPaid
      : !isDraft && !isCancelled && !isFullyPaid && (settledPaise > 0 || status === INVOICE_STATUSES.PARTIALLY_PAID);
  const canCollectPayment =
    typeof backendSummary?.canCollectPayment === 'boolean'
      ? backendSummary.canCollectPayment
      : !isDraft && !isCancelled && !isExplicitPaid && collectiblePaise > 0;

  return {
    originalInvoiceTotal: fromPaise(originalPaise),
    creditAdjustments: fromPaise(creditPaise),
    effectiveInvoiceTotal: fromPaise(effectivePaise),
    settledPaidAmount: fromPaise(settledPaise),
    pendingClearanceAmount: fromPaise(pendingPaise),
    outstandingAmount: fromPaise(outstandingPaise),
    collectibleAmount: fromPaise(collectiblePaise),
    outstandingPaise,
    collectiblePaise,
    effectiveTotalPaise: effectivePaise,
    settledPaidPaise: settledPaise,
    pendingClearancePaise: pendingPaise,
    paymentStatus: backendSummary?.paymentStatus || status,
    isDraft,
    isCancelled,
    isFullyPaid,
    isPartiallyPaid,
    isOverdue,
    canCollectPayment,
  };
}

export function buildUpiPaymentUri({ upiId, payeeName, amount, invoiceNumber }) {
  const cleanUpi = String(upiId || '').trim();
  const cleanAmount = Number(amount || 0);
  if (!isValidUpiId(cleanUpi) || cleanAmount <= 0) return null;
  const pn = encodeURIComponent(String(payeeName || 'Payee').trim().slice(0, 60));
  const tn = encodeURIComponent(`Invoice ${invoiceNumber || ''}`.trim().slice(0, 50));
  return `upi://pay?pa=${encodeURIComponent(cleanUpi)}&pn=${pn}&am=${cleanAmount.toFixed(2)}&cu=INR&tn=${tn}`;
}
