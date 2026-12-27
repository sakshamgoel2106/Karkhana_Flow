/**
 * Authoritative Indian GST, Customer Validation, Integer-Paise Money Math & Formatting Utilities.
 * Shared pattern with client/src/lib/invoiceUtils.js — backend remains the authoritative source.
 */

const GSTIN_CHARSET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const GSTIN_FORMAT_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const UPI_ID_REGEX = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z0-9.-]{2,64}$/;
const PINCODE_REGEX = /^[1-9][0-9]{5}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@.]+\.[a-zA-Z]{2,}$/;

const INDIAN_STATES_AND_UTS = [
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

const STATE_ALIAS_MAP = new Map([
  ['orissa', '21'],
  ['uttaranchal', '05'],
  ['chattisgarh', '22'],
  ['new delhi', '07'],
  ['nct of delhi', '07'],
  ['pondicherry', '34'],
  ['daman and diu', '26'],
  ['dadra and nagar haveli', '26'],
  ['daman & diu', '26'],
  ['dadra & nagar haveli', '26'],
  ['jammu & kashmir', '01'],
  ['andaman & nicobar islands', '35'],
  ['andaman & nicobar', '35'],
]);

const STATE_BY_CODE = new Map(INDIAN_STATES_AND_UTS.map((s) => [s.code, s]));
STATE_BY_CODE.set('25', { code: '25', name: 'Daman and Diu (Legacy)', isUnionTerritory: true, useUtgst: true });
STATE_BY_CODE.set('28', { code: '28', name: 'Andhra Pradesh (Legacy)', isUnionTerritory: false, useUtgst: false });
STATE_BY_CODE.set('99', { code: '99', name: 'Centre Jurisdiction', isUnionTerritory: false, useUtgst: false });

const STATE_BY_NAME = new Map();
for (const s of INDIAN_STATES_AND_UTS) {
  STATE_BY_NAME.set(s.name.toLowerCase(), s);
}
for (const [alias, code] of STATE_ALIAS_MAP.entries()) {
  const entry = STATE_BY_CODE.get(code);
  if (entry) STATE_BY_NAME.set(alias, entry);
}

function resolveIndianState(stateInput) {
  if (!stateInput) return null;
  const raw = String(stateInput).trim();
  if (!raw) return null;
  if (/^\d{2}$/.test(raw)) {
    return STATE_BY_CODE.get(raw) || null;
  }
  const normalized = raw.toLowerCase().replace(/\s+/g, ' ');
  return STATE_BY_NAME.get(normalized) || null;
}

function computeGstinCheckDigit(gstinPrefix14) {
  const upper = String(gstinPrefix14 || '').trim().toUpperCase();
  if (upper.length !== 14) return null;
  let total = 0;
  for (let i = 0; i < 14; i += 1) {
    const codePoint = GSTIN_CHARSET.indexOf(upper[i]);
    if (codePoint === -1) return null;
    const factor = i % 2 === 0 ? 1 : 2;
    const product = codePoint * factor;
    total += Math.floor(product / 36) + (product % 36);
  }
  const checkIndex = (36 - (total % 36)) % 36;
  return GSTIN_CHARSET[checkIndex];
}

function validateGSTIN(rawGstin, { billingState = '', required = false } = {}) {
  const gstin = String(rawGstin || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!gstin) {
    if (required) {
      return { valid: false, normalized: '', error: 'GSTIN is required for GST-registered buyers.' };
    }
    return { valid: true, normalized: '', stateInfo: null };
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

  const expectedCheck = computeGstinCheckDigit(gstin.slice(0, 14));
  if (!expectedCheck || gstin[14] !== expectedCheck) {
    return { valid: false, normalized: gstin, error: 'GSTIN checksum is invalid. Please verify the number.' };
  }

  if (billingState && String(billingState).trim()) {
    const billingResolved = resolveIndianState(billingState);
    if (billingResolved && billingResolved.code !== stateCode) {
      // Allow legacy 28 <-> 37 AP transition if needed, otherwise enforce match
      const legacyApMatch =
        (billingResolved.code === '37' && stateCode === '28') ||
        (billingResolved.code === '28' && stateCode === '37');
      const legacyDdMatch =
        (billingResolved.code === '26' && stateCode === '25') ||
        (billingResolved.code === '25' && stateCode === '26');
      if (!legacyApMatch && !legacyDdMatch) {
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

function validateIndianMobile(rawPhone, { required = false } = {}) {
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
  if (digits.startsWith('+91')) {
    digits = digits.slice(3);
  } else if (digits.startsWith('91') && digits.length === 12) {
    digits = digits.slice(2);
  } else if (digits.startsWith('0') && digits.length === 11) {
    digits = digits.slice(1);
  }

  if (!/^[6-9]\d{9}$/.test(digits)) {
    return { valid: false, normalized: raw, error: 'Enter a valid 10-digit Indian mobile number.' };
  }

  return { valid: true, normalized: `+91 ${digits}` };
}

function validateEmailAddress(rawEmail, { required = false } = {}) {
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

function validateIndianPincode(rawPin, { required = false, country = 'India' } = {}) {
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

function normalizeCustomerPayload(rawCustomer = {}, options = {}) {
  const { requireShipping = false, requireCustomerName = true } = options;
  const errors = {};

  const customerType = rawCustomer.customerType === 'INDIVIDUAL' ? 'INDIVIDUAL' : 'BUSINESS';
  const gstRegistrationStatus =
    rawCustomer.gstRegistrationStatus === 'REGISTERED' || (rawCustomer.gstin && String(rawCustomer.gstin).trim())
      ? 'REGISTERED'
      : 'UNREGISTERED';

  const cleanCompanyName = String(rawCustomer.companyName || '').trim().replace(/\s+/g, ' ');
  const cleanContactName = String(rawCustomer.name || rawCustomer.contactName || '').trim().replace(/\s+/g, ' ');
  const effectiveDisplayName = cleanCompanyName || cleanContactName;

  if (requireCustomerName && !effectiveDisplayName) {
    errors['customer.name'] = customerType === 'BUSINESS'
      ? 'Customer or company name is required.'
      : 'Customer name is required.';
  } else if (effectiveDisplayName && (effectiveDisplayName.length < 2 || effectiveDisplayName.length > 160)) {
    errors['customer.name'] = 'Customer name must be between 2 and 160 characters.';
  }

  const rawBill = typeof rawCustomer.address === 'string'
    ? { street: rawCustomer.address }
    : (rawCustomer.address || {});

  const billCountry = String(rawBill.country || 'India').trim() || 'India';
  const billCity = String(rawBill.city || '').trim().replace(/\s+/g, ' ');
  const billStateRaw = String(rawBill.state || '').trim().replace(/\s+/g, ' ');
  const resolvedBillState = billCountry.toLowerCase() === 'india' ? resolveIndianState(billStateRaw || rawBill.stateCode) : null;
  const billState = resolvedBillState ? resolvedBillState.name : billStateRaw;
  const billStateCode = resolvedBillState ? resolvedBillState.code : String(rawBill.stateCode || '').trim();

  if (billCity && /^\d+$/.test(billCity)) {
    errors['customer.address.city'] = 'Enter a valid city name.';
  }
  if (billCity && billCity.includes(',') && !billState) {
    errors['customer.address.city'] = 'Enter City and State in their separate fields.';
  }
  if (billCountry.toLowerCase() === 'india' && billStateRaw && !resolvedBillState) {
    errors['customer.address.state'] = 'Select a valid Indian State or Union Territory.';
  }

  const pinCheck = validateIndianPincode(rawBill.pincode, { required: false, country: billCountry });
  if (!pinCheck.valid) errors['customer.address.pincode'] = pinCheck.error;

  const phoneCheck = validateIndianMobile(rawCustomer.phone, { required: false });
  if (!phoneCheck.valid) errors['customer.phone'] = phoneCheck.error;

  const emailCheck = validateEmailAddress(rawCustomer.email, { required: false });
  if (!emailCheck.valid) errors['customer.email'] = emailCheck.error;

  const gstCheck = validateGSTIN(rawCustomer.gstin, {
    billingState: billState || billStateCode,
    required: rawCustomer.gstRegistrationStatus === 'REGISTERED',
  });
  if (!gstCheck.valid) errors['customer.gstin'] = gstCheck.error;

  const sameAsBilling = rawCustomer.sameAsBilling !== false;
  const rawShip = sameAsBilling
    ? rawBill
    : (typeof rawCustomer.shippingAddress === 'string'
        ? { street: rawCustomer.shippingAddress }
        : (rawCustomer.shippingAddress || {}));

  const shipCountry = String(rawShip.country || billCountry || 'India').trim() || 'India';
  const shipCity = String(rawShip.city || '').trim().replace(/\s+/g, ' ');
  const shipStateRaw = String(rawShip.state || '').trim().replace(/\s+/g, ' ');
  const resolvedShipState = shipCountry.toLowerCase() === 'india' ? resolveIndianState(shipStateRaw || rawShip.stateCode) : null;
  const shipState = resolvedShipState ? resolvedShipState.name : shipStateRaw;
  const shipStateCode = resolvedShipState ? resolvedShipState.code : String(rawShip.stateCode || '').trim();

  if (!sameAsBilling) {
    if (shipCity && /^\d+$/.test(shipCity)) {
      errors['customer.shippingAddress.city'] = 'Enter a valid shipping city.';
    }
    if (shipCountry.toLowerCase() === 'india' && shipStateRaw && !resolvedShipState) {
      errors['customer.shippingAddress.state'] = 'Select a valid Indian State or Union Territory.';
    }
    const shipPinCheck = validateIndianPincode(rawShip.pincode, { required: requireShipping, country: shipCountry });
    if (!shipPinCheck.valid) errors['customer.shippingAddress.pincode'] = shipPinCheck.error;
  }

  if (requireShipping) {
    const targetStreet = String(rawShip.street || '').trim();
    const targetCity = shipCity;
    const targetState = shipState;
    const targetPin = String(rawShip.pincode || '').trim();
    const prefix = sameAsBilling ? 'customer.address' : 'customer.shippingAddress';
    if (!targetStreet) errors[`${prefix}.street`] = 'Delivery address line is required when shipping goods.';
    if (!targetCity) errors[`${prefix}.city`] = 'City is required for shipping.';
    if (!targetState) errors[`${prefix}.state`] = 'State / UT is required for shipping.';
    if (!targetPin) errors[`${prefix}.pincode`] = 'PIN code is required for shipping.';
  }

  const billingAddress = {
    street: String(rawBill.street || '').trim(),
    line2: String(rawBill.line2 || '').trim(),
    landmark: String(rawBill.landmark || '').trim(),
    city: billCity,
    district: String(rawBill.district || '').trim(),
    state: billState,
    stateCode: billStateCode,
    pincode: pinCheck.normalized,
    country: billCountry,
  };

  const shippingAddress = sameAsBilling
    ? { ...billingAddress }
    : {
        street: String(rawShip.street || '').trim(),
        line2: String(rawShip.line2 || '').trim(),
        landmark: String(rawShip.landmark || '').trim(),
        city: shipCity,
        district: String(rawShip.district || '').trim(),
        state: shipState,
        stateCode: shipStateCode,
        pincode: String(rawShip.pincode || '').trim(),
        country: shipCountry,
      };

  const normalized = {
    customerType,
    gstRegistrationStatus: gstCheck.normalized ? 'REGISTERED' : gstRegistrationStatus,
    name: effectiveDisplayName,
    contactName: cleanContactName,
    companyName: cleanCompanyName,
    phone: phoneCheck.normalized,
    email: emailCheck.normalized,
    gstin: gstCheck.normalized,
    sameAsBilling,
    address: billingAddress,
    shippingAddress,
  };

  return { valid: Object.keys(errors).length === 0, errors, normalized };
}

/* ──────────────────────────────────────────────────────────
   Integer-Paise Arithmetic & Authoritative GST Totals
   ────────────────────────────────────────────────────────── */

function toPaise(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

function fromPaise(paise) {
  return Math.round(Number(paise) || 0) / 100;
}

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function hasMoreThanTwoDecimals(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num)) return true;
  return Math.abs(num * 100 - Math.round(num * 100)) > 1e-6;
}

function computePlaceOfSupply({ company = {}, customer = {}, isInterState }) {
  const sellerState = resolveIndianState(company.state || company.gstin?.slice(0, 2));
  const buyerState = resolveIndianState(
    customer.shippingAddress?.state ||
    customer.shippingAddress?.stateCode ||
    customer.address?.state ||
    customer.address?.stateCode ||
    customer.gstin?.slice(0, 2)
  );

  let derivedInterState = typeof isInterState === 'boolean' ? isInterState : null;
  if (derivedInterState === null && sellerState && buyerState) {
    derivedInterState = sellerState.code !== buyerState.code;
  }
  const finalInterState = Boolean(derivedInterState);
  const posState = buyerState || sellerState;
  const useUtgst = !finalInterState && Boolean(posState?.useUtgst);

  return {
    isInterState: finalInterState,
    useUtgst,
    sellerStateCode: sellerState?.code || '',
    placeOfSupplyName: posState?.name || customer.address?.state || company.state || '',
    placeOfSupplyCode: posState?.code || '',
  };
}

function calculateAuthoritativeInvoice(rawItems = [], options = {}) {
  const {
    isInterState = false,
    useUtgst = false,
    shippingCharge = 0,
    otherCharges = 0,
    discountTotal = 0,
    roundOff = 0,
    autoRoundOff = false,
  } = options;

  let subtotalPaise = 0;
  let totalTaxPaise = 0;
  let lineDiscountPaiseTotal = 0;
  const processedItems = [];
  const taxGroupMap = new Map();

  for (const item of rawItems) {
    const qty = Number(item.quantity) || 0;
    const unitPricePaise = toPaise(item.unitPrice ?? 0);
    const rate = Math.max(0, Number(item.taxRate ?? 18));
    const discInput = Math.max(0, Number(item.discount) || 0);
    const hsnCode = String(item.hsnCode || '').trim().toUpperCase();

    const basePaise = Math.round(qty * unitPricePaise);
    let lineDiscPaise = 0;
    if (discInput > 0) {
      if (item.discountType === 'FLAT') {
        lineDiscPaise = Math.min(basePaise, toPaise(discInput));
      } else if (discInput <= 100 && item.discountType !== 'FLAT') {
        lineDiscPaise = Math.round((basePaise * discInput) / 100);
      } else {
        lineDiscPaise = Math.min(basePaise, toPaise(discInput));
      }
    }

    const taxablePaise = Math.max(0, basePaise - lineDiscPaise);
    const lineTaxPaise = Math.round((taxablePaise * rate) / 100);
    const lineTotalPaise = taxablePaise + lineTaxPaise;

    let cgstPaise = 0;
    let sgstPaise = 0;
    let utgstPaise = 0;
    let igstPaise = 0;

    if (isInterState) {
      igstPaise = lineTaxPaise;
    } else {
      cgstPaise = Math.floor(lineTaxPaise / 2);
      const secondHalf = lineTaxPaise - cgstPaise;
      if (useUtgst) {
        utgstPaise = secondHalf;
      } else {
        sgstPaise = secondHalf;
      }
    }

    subtotalPaise += taxablePaise;
    totalTaxPaise += lineTaxPaise;
    lineDiscountPaiseTotal += lineDiscPaise;

    const groupKey = `${hsnCode || 'UNSPECIFIED'}::${rate}`;
    if (!taxGroupMap.has(groupKey)) {
      taxGroupMap.set(groupKey, {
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
    const grp = taxGroupMap.get(groupKey);
    grp.taxablePaise += taxablePaise;
    grp.cgstPaise += cgstPaise;
    grp.sgstPaise += sgstPaise;
    grp.utgstPaise += utgstPaise;
    grp.igstPaise += igstPaise;
    grp.totalTaxPaise += lineTaxPaise;

    processedItems.push({
      product: item.product,
      name: String(item.name || 'Product').trim(),
      sku: String(item.sku || '').trim(),
      hsnCode,
      unitOfMeasure: String(item.unitOfMeasure || 'Units').trim(),
      quantity: qty,
      unitPrice: fromPaise(unitPricePaise),
      taxRate: rate,
      discount: discInput,
      taxableAmount: fromPaise(taxablePaise),
      taxAmount: fromPaise(lineTaxPaise),
      cgstAmount: fromPaise(cgstPaise),
      sgstAmount: fromPaise(sgstPaise),
      utgstAmount: fromPaise(utgstPaise),
      igstAmount: fromPaise(igstPaise),
      lineTotal: fromPaise(lineTotalPaise),
    });
  }

  const shippingPaise = Math.max(0, toPaise(shippingCharge));
  const otherChargesPaise = Math.max(0, toPaise(otherCharges));
  const extraDiscountPaise = Math.max(0, toPaise(discountTotal));

  let cgstTotalPaise = 0;
  let sgstTotalPaise = 0;
  let utgstTotalPaise = 0;
  let igstTotalPaise = 0;
  const taxSummary = Array.from(taxGroupMap.values()).map((g) => {
    cgstTotalPaise += g.cgstPaise;
    sgstTotalPaise += g.sgstPaise;
    utgstTotalPaise += g.utgstPaise;
    igstTotalPaise += g.igstPaise;
    return {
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
    };
  });

  const beforeRoundPaise = Math.max(
    0,
    subtotalPaise + totalTaxPaise + shippingPaise + otherChargesPaise - extraDiscountPaise
  );

  let roundOffPaise = toPaise(roundOff);
  if (autoRoundOff) {
    const nearestRupeePaise = Math.round(beforeRoundPaise / 100) * 100;
    roundOffPaise = nearestRupeePaise - beforeRoundPaise;
  }

  const grandTotalPaise = Math.max(0, beforeRoundPaise + roundOffPaise);

  return {
    processedItems,
    subtotal: fromPaise(subtotalPaise),
    lineDiscountTotal: fromPaise(lineDiscountPaiseTotal),
    totalTax: fromPaise(totalTaxPaise),
    taxBreakdown: {
      totalTax: fromPaise(totalTaxPaise),
      cgst: fromPaise(cgstTotalPaise),
      sgst: fromPaise(sgstTotalPaise + utgstTotalPaise),
      utgst: fromPaise(utgstTotalPaise),
      igst: fromPaise(igstTotalPaise),
    },
    taxSummary,
    shippingCharge: fromPaise(shippingPaise),
    otherCharges: fromPaise(otherChargesPaise),
    discountTotal: fromPaise(extraDiscountPaise),
    roundOff: fromPaise(roundOffPaise),
    totalAmount: fromPaise(grandTotalPaise),
  };
}

const INVOICE_STATUSES = {
  DRAFT: 'DRAFT',
  SENT: 'SENT',
  PARTIALLY_PAID: 'PARTIALLY_PAID',
  PAID: 'PAID',
  OVERDUE: 'OVERDUE',
  CANCELLED: 'CANCELLED',
};

function calculatePaymentBalanceState(invoice = {}) {
  const totalPaise = Math.max(0, toPaise(invoice.totalAmount || 0));
  const creditPaise = Math.max(0, toPaise(invoice.creditAdjustments || 0));
  const effectivePaise = Math.max(0, totalPaise - creditPaise);

  const payments = Array.isArray(invoice.payments) ? invoice.payments : [];
  const settledPaidPaise =
    payments.length > 0
      ? payments
          .filter((p) => p && (p.status === 'SUCCESS' || !p.status))
          .reduce((sum, p) => sum + toPaise(p.amount || 0), 0)
      : Math.max(0, toPaise(invoice.paidAmount || 0));

  const pendingClearancePaise = payments
    .filter((p) => p && p.status === 'PENDING_CLEARANCE')
    .reduce((sum, p) => sum + toPaise(p.amount || 0), 0);

  const status = String(invoice.status || 'SENT').toUpperCase();
  const isDraft = status === INVOICE_STATUSES.DRAFT;
  const isCancelled = status === INVOICE_STATUSES.CANCELLED;
  const isExplicitPaid = status === INVOICE_STATUSES.PAID;

  const cappedPaidPaise = Math.min(effectivePaise, settledPaidPaise);
  const rawOutstandingPaise =
    isDraft || isCancelled || isExplicitPaid
      ? 0
      : Math.max(0, effectivePaise - cappedPaidPaise);

  const collectiblePaise =
    isDraft || isCancelled || isExplicitPaid
      ? 0
      : Math.max(0, rawOutstandingPaise - pendingClearancePaise);

  const isOverdue =
    !isDraft &&
    !isCancelled &&
    !isExplicitPaid &&
    rawOutstandingPaise > 0 &&
    Boolean(
      status === INVOICE_STATUSES.OVERDUE ||
        (invoice.dueDate && new Date(invoice.dueDate) < new Date())
    );

  const isFullyPaid =
    !isDraft &&
    !isCancelled &&
    (isExplicitPaid || rawOutstandingPaise === 0);

  const isPartiallyPaid =
    !isDraft &&
    !isCancelled &&
    !isFullyPaid &&
    (cappedPaidPaise > 0 || status === INVOICE_STATUSES.PARTIALLY_PAID);

  let paymentStatus = status;
  if (isCancelled) paymentStatus = INVOICE_STATUSES.CANCELLED;
  else if (isDraft) paymentStatus = INVOICE_STATUSES.DRAFT;
  else if (isFullyPaid) paymentStatus = INVOICE_STATUSES.PAID;
  else if (isOverdue) paymentStatus = INVOICE_STATUSES.OVERDUE;
  else if (isPartiallyPaid) paymentStatus = INVOICE_STATUSES.PARTIALLY_PAID;
  else paymentStatus = INVOICE_STATUSES.SENT;

  const canCollectPayment = !isDraft && !isCancelled && !isExplicitPaid && collectiblePaise > 0;

  return {
    originalInvoiceTotal: fromPaise(totalPaise),
    creditAdjustments: fromPaise(creditPaise),
    effectiveInvoiceTotal: fromPaise(effectivePaise),
    settledPaidAmount: fromPaise(cappedPaidPaise),
    pendingClearanceAmount: fromPaise(pendingClearancePaise),
    outstandingAmount: fromPaise(rawOutstandingPaise),
    collectibleAmount: fromPaise(collectiblePaise),
    paymentStatus,
    isFullyPaid,
    isPartiallyPaid,
    isOverdue,
    canCollectPayment,
    // Backward-compatible aliases used by existing controllers & callers
    effectiveTotal: fromPaise(effectivePaise),
    settledPaidTotal: fromPaise(settledPaidPaise),
    paidAmount: fromPaise(cappedPaidPaise),
    outstandingBalance: fromPaise(rawOutstandingPaise),
    outstandingPaise: rawOutstandingPaise,
    collectiblePaise,
    effectivePaise,
    settledPaidPaise,
    pendingClearancePaise,
  };
}

function computeInvoiceFinancialSummary(invoice = {}) {
  const s = calculatePaymentBalanceState(invoice);
  return {
    originalInvoiceTotal: s.originalInvoiceTotal,
    creditAdjustments: s.creditAdjustments,
    effectiveInvoiceTotal: s.effectiveInvoiceTotal,
    settledPaidAmount: s.settledPaidAmount,
    pendingClearanceAmount: s.pendingClearanceAmount,
    outstandingAmount: s.outstandingAmount,
    collectibleAmount: s.collectibleAmount,
    paymentStatus: s.paymentStatus,
    isFullyPaid: s.isFullyPaid,
    isPartiallyPaid: s.isPartiallyPaid,
    isOverdue: s.isOverdue,
    canCollectPayment: s.canCollectPayment,
  };
}

function numberToIndianWords(amount) {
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

  function convertChunk(n) {
    if (n === 0) return '';
    if (n < 20) return ones[n];
    if (n < 100) return `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ''}`;
    if (n < 1000) return `${ones[Math.floor(n / 100)]} Hundred${n % 100 ? ` and ${convertChunk(n % 100)}` : ''}`;
    if (n < 100000) return `${convertChunk(Math.floor(n / 1000))} Thousand${n % 1000 ? ` ${convertChunk(n % 1000)}` : ''}`;
    if (n < 10000000) return `${convertChunk(Math.floor(n / 100000))} Lakh${n % 100000 ? ` ${convertChunk(n % 100000)}` : ''}`;
    return `${convertChunk(Math.floor(n / 10000000))} Crore${n % 10000000 ? ` ${convertChunk(n % 10000000)}` : ''}`;
  }

  const parts = [];
  if (rupees > 0) {
    parts.push(`${rupees === 1 ? 'Rupee' : 'Rupees'} ${convertChunk(rupees)}`);
  }
  if (paise > 0) {
    parts.push(`${convertChunk(paise)} Paise`);
  }
  return `${parts.join(' and ').replace(/\s+/g, ' ').trim()} Only`;
}

module.exports = {
  GSTIN_FORMAT_REGEX,
  PAN_REGEX,
  IFSC_REGEX,
  UPI_ID_REGEX,
  PINCODE_REGEX,
  EMAIL_REGEX,
  INDIAN_STATES_AND_UTS,
  resolveIndianState,
  computeGstinCheckDigit,
  validateGSTIN,
  validateIndianMobile,
  validateEmailAddress,
  validateIndianPincode,
  normalizeCustomerPayload,
  toPaise,
  fromPaise,
  round2,
  hasMoreThanTwoDecimals,
  computePlaceOfSupply,
  INVOICE_STATUSES,
  calculateAuthoritativeInvoice,
  calculatePaymentBalanceState,
  computeInvoiceFinancialSummary,
  numberToIndianWords,
};
