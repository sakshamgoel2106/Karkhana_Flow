import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateWarehouseForm,
  formatWarehouseAddress,
  splitPhoneInput,
  combinePhoneInput,
  getWarehouseTypeLabel,
} from '../src/lib/warehouseUtils.js';

const baseValidForm = (overrides = {}) => ({
  name: 'Main Manufacturing Warehouse',
  code: '',
  warehouseType: 'MANUFACTURING',
  manager: '',
  dialCode: '+91',
  phoneBody: '9876543210',
  address: {
    country: 'India',
    state: 'Haryana',
    city: 'Gurugram',
    postalCode: '122001',
    addressLine1: 'Plot 42, Sector 18',
    addressLine2: '',
  },
  transitLeadTimeDays: 0,
  transferCostPerUnit: 0,
  isActive: true,
  ...overrides,
});

test('validateWarehouseForm allows auto-generated code with zero transit defaults', () => {
  const errors = validateWarehouseForm(baseValidForm(), { isEdit: false, autoGenerateCode: true });
  assert.deepEqual(errors, {});
});

test('validateWarehouseForm requires custom code when auto-generate is disabled or editing', () => {
  const errorsCreate = validateWarehouseForm(baseValidForm({ code: '' }), {
    isEdit: false,
    autoGenerateCode: false,
  });
  assert.match(errorsCreate.code, /required/i);

  const errorsEdit = validateWarehouseForm(baseValidForm({ code: 'bad code!' }), {
    isEdit: true,
    autoGenerateCode: false,
  });
  assert.ok(errorsEdit.code);
});

test('validateWarehouseForm enforces country postal code and Indian mobile rules', () => {
  const badPin = validateWarehouseForm(
    baseValidForm({
      address: { country: 'India', postalCode: '1234', state: 'Haryana', city: 'Gurugram', addressLine1: '', addressLine2: '' },
    }),
    { autoGenerateCode: true }
  );
  assert.match(badPin['address.postalCode'], /6-digit/i);

  const badPhone = validateWarehouseForm(baseValidForm({ phoneBody: '12345' }), {
    autoGenerateCode: true,
  });
  assert.match(badPhone.contactNumber, /10-digit/i);
});

test('formatWarehouseAddress prefers structured address and falls back to legacy location', () => {
  assert.equal(
    formatWarehouseAddress({
      address: { city: 'Pune', state: 'Maharashtra', postalCode: '410501', country: 'India' },
      location: 'Old Text',
    }),
    'Pune, Maharashtra, 410501'
  );
  assert.equal(formatWarehouseAddress({ location: 'Chakan Shed' }), 'Chakan Shed');
});

test('phone helpers split and combine dial codes cleanly', () => {
  assert.deepEqual(splitPhoneInput('+91 9876543210'), { dialCode: '+91', phoneBody: '9876543210' });
  assert.equal(combinePhoneInput('+91', '9876543210'), '+91 9876543210');
  assert.equal(getWarehouseTypeLabel('RAW_MATERIAL'), 'Raw Material Store');
});
