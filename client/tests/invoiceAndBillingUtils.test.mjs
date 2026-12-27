import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeGstinCheckDigit,
  validateGSTIN,
  validateIndianMobile,
  validateEmailAddress,
  validateIndianPincode,
  validateCustomerForm,
  calculateInvoiceLine,
  calculateInvoiceTotals,
  numberToIndianWords,
  buildUpiPaymentUri,
  isValidIfsc,
  isValidPan,
  isValidUpiId,
} from '../src/lib/invoiceUtils.js';
import { generateQrMatrix, qrMatrixToSvgPath } from '../src/lib/qrCodeSvg.js';

const validGstin = (prefix14) => `${prefix14}${computeGstinCheckDigit(prefix14)}`;

test('validateGSTIN validates length, format, checksum, and billing state alignment', () => {
  const delhiGstin = validGstin('07AAACM1234F1Z');
  const mhGstin = validGstin('27AABCA1234F1Z');
  const wrongChecksum = `${delhiGstin.slice(0, 14)}${delhiGstin[14] === 'A' ? 'B' : 'A'}`;

  assert.equal(validateGSTIN(delhiGstin, { billingState: 'Delhi' }).valid, true);
  assert.equal(validateGSTIN(mhGstin, { billingState: 'Maharashtra' }).valid, true);

  assert.match(validateGSTIN('07AAAC').error, /15 characters/i);
  assert.match(validateGSTIN('BADGSTIN1234567').error, /format/i);
  assert.match(validateGSTIN(wrongChecksum).error, /checksum/i);
  assert.match(validateGSTIN(delhiGstin, { billingState: 'Maharashtra' }).error, /state code/i);
});

test('validateIndianMobile, email, PIN code, PAN, IFSC, UPI enforce strict Indian formats', () => {
  assert.equal(validateIndianMobile('9876543210').normalized, '+91 9876543210');
  assert.equal(validateIndianMobile('+91 98765-43210').valid, true);
  assert.equal(validateIndianMobile('5876543210').valid, false);
  assert.equal(validateIndianMobile('98765abc10').valid, false);

  assert.equal(validateEmailAddress('accounts@apexpapercup.in').valid, true);
  assert.equal(validateEmailAddress('invalid@@domain.com').valid, false);
  assert.equal(validateEmailAddress('').valid, true);

  assert.equal(validateIndianPincode('121004').valid, true);
  assert.equal(validateIndianPincode('011001').valid, false);
  assert.equal(validateIndianPincode('12345').valid, false);

  assert.equal(isValidPan('AABCA1234F'), true);
  assert.equal(isValidIfsc('HDFC0001234'), true);
  assert.equal(isValidIfsc('HDFC1001234'), false);
  assert.equal(isValidUpiId('apexpapercup@hdfcbank'), true);
  assert.equal(isValidUpiId('not-a-upi'), false);
});

test('validateCustomerForm requires shipping fields only when delivery is shipping', () => {
  const baseCustomer = {
    customerType: 'BUSINESS',
    gstRegistrationStatus: 'UNREGISTERED',
    companyName: 'Shree Ganesh Trading & Sons (P) Ltd.',
    phone: '9876543210',
    sameAsBilling: true,
    address: { street: '', city: '', state: '', pincode: '', country: 'India' },
  };
  assert.deepEqual(validateCustomerForm(baseCustomer, { requireShippingAddress: false }), {});
  const shippingErrors = validateCustomerForm(baseCustomer, { requireShippingAddress: true });
  assert.ok(shippingErrors['customer.address.street']);
  assert.ok(shippingErrors['customer.address.pincode']);
});

test('paise-safe invoice totals handle mixed slabs, UTGST, and HSN grouping cleanly', () => {
  const line = calculateInvoiceLine({ quantity: 3, unitPrice: 33.5, taxRate: 12, discount: 0 });
  assert.equal(line.taxableAmount, 100.5);
  assert.equal(line.taxAmount, 12.06);
  assert.equal(line.lineTotal, 112.56);

  const intraSummary = calculateInvoiceTotals(
    [
      { product: 'p1', hsnCode: '4823', quantity: 2, unitPrice: 500, taxRate: 12, discount: 0 },
      { product: 'p2', hsnCode: '8471', quantity: 1, unitPrice: 1000, taxRate: 18, discount: 10 },
    ],
    false,
    50,
    0,
    { useUtgst: true }
  );
  assert.equal(intraSummary.subtotal, 1900);
  assert.equal(intraSummary.cgst, 141);
  assert.equal(intraSummary.utgst, 141);
  assert.equal(intraSummary.sgst, 0);
  assert.equal(intraSummary.igst, 0);
  assert.equal(intraSummary.grandTotal, 2232);
  assert.equal(intraSummary.taxSummary.length, 2);
});

test('numberToIndianWords renders Rupees and Paise accurately', () => {
  assert.equal(numberToIndianWords(100.5), 'Rupees One Hundred and Fifty Paise Only');
  assert.equal(numberToIndianWords(125000), 'Rupees One Lakh Twenty Five Thousand Only');
  assert.equal(numberToIndianWords(0), 'Zero Rupees Only');
});

test('UPI QR URI builder and local SVG QR encoder work offline without external URLs', () => {
  assert.equal(buildUpiPaymentUri({ upiId: 'invalid', payeeName: 'Test', amount: 100 }), null);
  const uri = buildUpiPaymentUri({
    upiId: 'apexpapercup@hdfcbank',
    payeeName: 'Apex Paper Cup Industries',
    amount: 1250.5,
    invoiceNumber: 'KF/26-27/0001',
  });
  assert.match(uri, /^upi:\/\/pay\?pa=apexpapercup%40hdfcbank/);
  const matrix = generateQrMatrix(uri);
  assert.ok(matrix && matrix.size >= 21);
  const path = qrMatrixToSvgPath(matrix);
  assert.ok(path.startsWith('M') && path.length > 100);
});
