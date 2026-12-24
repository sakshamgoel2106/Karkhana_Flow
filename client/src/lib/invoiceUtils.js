/**
 * Shared Invoice Calculation, Formatting & Tax Utilities
 * Mirrors authoritative math in server/controllers/invoice.controller.js
 */

export const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

export const formatINR = (amount, options = {}) => {
  const num = Number(amount) || 0;
  return `₹${num.toLocaleString('en-IN', options)}`;
};

export const calculateInvoiceLine = (item) => {
  const qty = Number(item?.quantity) || 0;
  const price = Number(item?.unitPrice) || 0;
  const rate = Number(item?.taxRate ?? 18);
  const disc = Number(item?.discount) || 0;

  const baseAmount = qty * price;
  const discountAmount = disc > 0 ? (disc <= 100 ? (baseAmount * disc) / 100 : disc) : 0;
  const taxableAmount = Math.max(0, baseAmount - discountAmount);
  const tax = (taxableAmount * rate) / 100;
  const lineTotal = taxableAmount + tax;

  return {
    taxableAmount: round2(taxableAmount),
    taxAmount: round2(tax),
    lineTotal: round2(lineTotal),
  };
};

export const calculateInvoiceTotals = (
  items = [],
  isInterState = false,
  shippingCharge = 0,
  discountTotal = 0
) => {
  let subtotal = 0;
  let totalTax = 0;

  for (const item of items) {
    const qty = Number(item?.quantity) || 0;
    const price = Number(item?.unitPrice) || 0;
    const rate = Number(item?.taxRate ?? 18);
    const disc = Number(item?.discount) || 0;

    const baseAmount = qty * price;
    const discountAmount = disc > 0 ? (disc <= 100 ? (baseAmount * disc) / 100 : disc) : 0;
    const taxableAmount = Math.max(0, baseAmount - discountAmount);
    const tax = (taxableAmount * rate) / 100;

    subtotal += taxableAmount;
    totalTax += tax;
  }

  const roundedSubtotal = round2(subtotal);
  const roundedTotalTax = round2(totalTax);
  const shipping = Number(shippingCharge) || 0;
  const extraDiscount = Number(discountTotal) || 0;
  const grandTotal = Math.max(0, round2(roundedSubtotal + roundedTotalTax + shipping - extraDiscount));

  return {
    subtotal: roundedSubtotal,
    totalTax: roundedTotalTax,
    cgst: isInterState ? 0 : round2(roundedTotalTax / 2),
    sgst: isInterState ? 0 : round2(roundedTotalTax / 2),
    igst: isInterState ? roundedTotalTax : 0,
    grandTotal,
  };
};

export function numberToIndianWords(num) {
  if (!num || isNaN(num)) return 'Zero Rupees Only';
  const a = [
    '', 'One ', 'Two ', 'Three ', 'Four ', 'Five ', 'Six ', 'Seven ', 'Eight ', 'Nine ',
    'Ten ', 'Eleven ', 'Twelve ', 'Thirteen ', 'Fourteen ', 'Fifteen ', 'Sixteen ',
    'Seventeen ', 'Eighteen ', 'Nineteen '
  ];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const n = Math.floor(num);
  if (n === 0) return 'Zero Rupees Only';

  function inWords(val) {
    if (val < 20) return a[val];
    if (val < 100) return b[Math.floor(val / 10)] + (val % 10 !== 0 ? ' ' + a[val % 10] : ' ');
    if (val < 1000) return a[Math.floor(val / 100)] + 'Hundred ' + (val % 100 !== 0 ? 'and ' + inWords(val % 100) : '');
    if (val < 100000) return inWords(Math.floor(val / 1000)) + 'Thousand ' + (val % 1000 !== 0 ? inWords(val % 1000) : '');
    if (val < 10000000) return inWords(Math.floor(val / 100000)) + 'Lakh ' + (val % 100000 !== 0 ? inWords(val % 100000) : '');
    return inWords(Math.floor(val / 10000000)) + 'Crore ' + (val % 10000000 !== 0 ? inWords(val % 10000000) : '');
  }

  return (inWords(n).trim() + ' Rupees Only').replace(/\s+/g, ' ');
}

export function getProductHSN(name) {
  const lower = (name || '').toLowerCase();
  if (lower.includes('cable') || lower.includes('wire') || lower.includes('tie')) return '8544.49.90';
  if (lower.includes('bolt') || lower.includes('nut') || lower.includes('screw') || lower.includes('fastener')) return '7318.15.00';
  if (lower.includes('electronic') || lower.includes('sensor') || lower.includes('pcb')) return '8542.31.00';
  if (lower.includes('box') || lower.includes('tape') || lower.includes('pack')) return '4819.10.10';
  if (lower.includes('plastic') || lower.includes('strap')) return '3926.90.99';
  if (lower.includes('steel') || lower.includes('rod') || lower.includes('metal')) return '7214.20.90';
  return '8471.30.10';
}
