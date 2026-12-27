import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateSupplierForm,
  formatSupplierAddress,
  formatPaymentTermsLabel,
  resolveTermOptionKey,
  parseTermOptionKey,
  suggestExpectedDeliveryDate,
} from '../src/lib/supplierUtils.js';

const baseForm = (overrides = {}) => ({
  name: 'ABC Paper Industries',
  code: '',
  contactPerson: 'Rahul Sharma',
  dialCode: '+91',
  phoneBody: '9876543210',
  email: 'orders@abcpaper.in',
  gstin: '27AABCU9603R1ZM',
  addressDetails: {
    country: 'India',
    state: 'Maharashtra',
    city: 'Pune',
    postalCode: '411001',
    addressLine1: 'Plot 18, Chakan MIDC',
    addressLine2: '',
  },
  legacyAddress: '',
  termOptionKey: 'NET_30',
  customDays: 30,
  leadTimeDays: '5',
  preferredPaymentMethod: 'BANK_TRANSFER',
  status: 'ACTIVE',
  notes: '',
  ...overrides,
});

test('validateSupplierForm succeeds for name-only quick creation and full payload', () => {
  const quick = validateSupplierForm({
    name: 'Quick Paper Traders',
    code: '',
    email: '',
    phoneBody: '',
    gstin: '',
    addressDetails: { country: 'India', postalCode: '' },
    termOptionKey: 'NET_30',
    leadTimeDays: '',
    notes: '',
  });
  assert.deepEqual(quick.errors, {});

  const full = validateSupplierForm(baseForm());
  assert.deepEqual(full.errors, {});
});

test('validateSupplierForm detects errors across sections and flags collapsible sections to expand', () => {
  const res = validateSupplierForm(
    baseForm({
      email: 'not-an-email',
      gstin: 'INVALID123',
      addressDetails: { country: 'India', postalCode: '12' },
      termOptionKey: 'CUSTOM',
      customDays: '',
      leadTimeDays: '-2',
    })
  );
  assert.ok(res.errors.email);
  assert.ok(res.errors.gstin);
  assert.ok(res.errors['addressDetails.postalCode']);
  assert.ok(res.errors.paymentTermsDays);
  assert.ok(res.errors.leadTimeDays);
  assert.equal(res.sections.basic, true);
  assert.equal(res.sections.address, true);
  assert.equal(res.sections.payment, true);
});

test('payment terms mapping preserves Advance vs On Delivery vs Net vs Custom and zero values', () => {
  assert.equal(resolveTermOptionKey('ADVANCE', 0), 'ADVANCE');
  assert.equal(resolveTermOptionKey('ON_DELIVERY', 0), 'ON_DELIVERY');
  assert.equal(resolveTermOptionKey('CUSTOM', 21), 'CUSTOM');
  assert.deepEqual(parseTermOptionKey('ADVANCE'), { paymentTermsType: 'ADVANCE', paymentTermsDays: 0 });
  assert.deepEqual(parseTermOptionKey('ON_DELIVERY'), { paymentTermsType: 'ON_DELIVERY', paymentTermsDays: 0 });
  assert.equal(formatPaymentTermsLabel({ paymentTermsType: 'ADVANCE', paymentTermsDays: 0 }), 'Advance Payment');
  assert.equal(formatPaymentTermsLabel({ paymentTermsType: 'ON_DELIVERY', paymentTermsDays: 0 }), 'Payment on Delivery');
  assert.equal(formatPaymentTermsLabel({ paymentTermsType: 'NET', paymentTermsDays: 30 }), 'Net 30 Days');
});

test('address formatting and expected delivery date suggestion helpers behave cleanly', () => {
  assert.equal(
    formatSupplierAddress({ addressDetails: { city: 'Pune', state: 'Maharashtra', country: 'India' } }),
    'Pune, Maharashtra'
  );
  assert.equal(formatSupplierAddress({ address: 'Old MIDC Shed' }), 'Old MIDC Shed');
  const d0 = suggestExpectedDeliveryDate(0);
  const d5 = suggestExpectedDeliveryDate(5);
  assert.match(d0, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(d5 >= d0);
  assert.equal(suggestExpectedDeliveryDate(null), '');
});
