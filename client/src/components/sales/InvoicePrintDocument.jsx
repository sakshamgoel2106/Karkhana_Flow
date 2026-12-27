import React, { useMemo } from 'react';
import {
  formatINR,
  numberToIndianWords,
  calculateInvoiceTotals,
  computePlaceOfSupply,
  isValidUpiId,
  buildUpiPaymentUri,
  toPaise,
  fromPaise,
} from '../../lib/invoiceUtils';
import { generateQrMatrix, qrMatrixToSvgPath } from '../../lib/qrCodeSvg';
import { resolveAssetUrl } from '../../lib/api';

const UpiQrSvg = ({ uri, size = 86 }) => {
  const qr = useMemo(() => (uri ? generateQrMatrix(uri) : null), [uri]);
  const path = useMemo(() => (qr ? qrMatrixToSvgPath(qr) : ''), [qr]);
  if (!qr || !path) return null;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`-2 -2 ${qr.size + 4} ${qr.size + 4}`}
      className="bg-white border border-[#EAF0F3] rounded p-0.5 shrink-0"
      role="img"
      aria-label="UPI Payment QR Code"
    >
      <rect x="-2" y="-2" width={qr.size + 4} height={qr.size + 4} fill="#FFFFFF" />
      <path d={path} fill="#17212B" />
    </svg>
  );
};

const formatAddressLines = (addr = {}) => {
  if (!addr) return [];
  if (typeof addr === 'string') return [addr];
  const line1 = [addr.street, addr.line2, addr.landmark].filter(Boolean).join(', ');
  const line2 = [addr.city, addr.district, addr.state, addr.pincode ? `- ${addr.pincode}` : '']
    .filter(Boolean)
    .join(', ')
    .replace(', - ', ' - ');
  return [line1, line2].filter(Boolean);
};

const InvoicePrintDocument = ({ invoice, copyType = 'ORIGINAL' }) => {
  const seller = invoice?.sellerSnapshot || invoice?.company || {};
  const buyer = invoice?.buyerSnapshot || invoice?.customer || {};
  const bank = seller.bankDetails || {};
  const billingAddressLines = formatAddressLines(buyer.address);
  const shippingAddr = buyer.shippingAddress || invoice?.shippingAddress;
  const shippingAddressLines =
    buyer.sameAsBilling === false && shippingAddr ? formatAddressLines(shippingAddr) : [];

  const pos = computePlaceOfSupply({
    company: seller,
    customer: buyer,
    isInterState: invoice?.isInterState,
  });

  const taxSummary = useMemo(() => {
    if (!invoice) return [];
    if (Array.isArray(invoice.taxSummary) && invoice.taxSummary.length > 0) {
      return invoice.taxSummary;
    }
    return calculateInvoiceTotals(invoice.items || [], pos.isInterState, invoice.shippingCharge || 0, invoice.discountTotal || 0, {
      otherCharges: invoice.otherCharges || 0,
      useUtgst: pos.useUtgst,
    }).taxSummary;
  }, [invoice, pos.isInterState, pos.useUtgst]);

  if (!invoice) return null;

  const effectivePaise = Math.max(0, toPaise(invoice.totalAmount || 0) - toPaise(invoice.creditAdjustments || 0));
  const settledPaidPaise =
    (invoice.payments || []).length > 0
      ? (invoice.payments || [])
          .filter((p) => p && (p.status === 'SUCCESS' || !p.status))
          .reduce((s, p) => s + toPaise(p.amount || 0), 0)
      : toPaise(invoice.paidAmount || 0);
  const remainingDue = fromPaise(Math.max(0, effectivePaise - settledPaidPaise));
  const isDraft = invoice.status === 'DRAFT';

  const docTitle =
    invoice.documentType === 'BILL_OF_SUPPLY'
      ? 'BILL OF SUPPLY'
      : invoice.documentType === 'COMMERCIAL_INVOICE'
      ? 'COMMERCIAL INVOICE'
      : invoice.documentType === 'PROFORMA'
      ? 'PROFORMA INVOICE'
      : seller.gstin
      ? 'TAX INVOICE'
      : 'INVOICE';

  const copyLabel =
    copyType === 'DUPLICATE'
      ? 'DUPLICATE FOR TRANSPORTER'
      : copyType === 'TRIPLICATE'
      ? 'TRIPLICATE FOR SUPPLIER'
      : 'ORIGINAL FOR RECIPIENT';

  const accentColor = seller.accentColor || '#173B47';
  const legalName = seller.legalName || seller.name || 'Company';
  const logoSrc = seller.showLogoOnInvoice !== false ? resolveAssetUrl(seller.logoUrl) : '';
  const sigSrc = seller.showSignature !== false ? resolveAssetUrl(seller.signatureUrl) : '';
  const stampSrc = resolveAssetUrl(seller.stampUrl);
  const payPrefs = seller.paymentSettings || {};
  const showBankBlock = payPrefs.showBankDetailsOnInvoice !== false;
  const showUpiText = payPrefs.showUpiOnInvoice !== false;
  const showQrBlock = payPrefs.showPaymentQrOnInvoice !== false;

  const sellerAddressLines = [
    seller.address,
    seller.addressLine2,
    [seller.city, seller.state, seller.pincode ? `- ${seller.pincode}` : ''].filter(Boolean).join(', ').replace(', - ', ' - '),
  ].filter(Boolean);

  const upiUri =
    remainingDue > 0 && showQrBlock && showUpiText && isValidUpiId(bank.upiId)
      ? buildUpiPaymentUri({
          upiId: bank.upiId,
          payeeName: legalName,
          amount: remainingDue,
          invoiceNumber: invoice.invoiceNumber,
        })
      : null;

  const hasBankSection =
    showBankBlock &&
    Boolean(bank.bankName || bank.accountNumber || bank.ifsc || bank.accountHolder || (showUpiText && bank.upiId) || upiUri);

  const dispatch = invoice.dispatchDetails || {};
  const hasDispatchMeta = Boolean(
    dispatch.deliveryNumber ||
      dispatch.customerReference ||
      dispatch.transporterName ||
      dispatch.vehicleNumber ||
      dispatch.lrNumber ||
      dispatch.ewayBillNumber ||
      invoice.sourceWarehouse?.name
  );

  const amountInWords = numberToIndianWords(invoice.totalAmount || 0);

  return (
    <div className="kf-print-sheet relative bg-white text-[#17212B] w-full max-w-[210mm] mx-auto border border-[#AAB6BF] text-[11px] leading-[1.4] print:max-w-none print:border-[#AAB6BF]">
      {isDraft && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none select-none opacity-[0.06] z-10">
          <span className="text-8xl font-black tracking-widest -rotate-24 text-[#17212B]">DRAFT</span>
        </div>
      )}

      {/* Top Accent Strip */}
      <div className="h-1.5 w-full" style={{ backgroundColor: accentColor }} />

      {/* 1. Header Grid */}
      <div className="p-5 sm:p-6 border-b border-[#EAF0F3] grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
        <div className="sm:col-span-7 space-y-1">
          <div className="flex items-center gap-3">
            {logoSrc ? (
              <div className="h-11 max-w-[130px] flex items-center justify-center shrink-0">
                <img src={logoSrc} alt={`${legalName} logo`} className="max-h-11 max-w-[130px] object-contain" />
              </div>
            ) : (
              <div
                className="w-9 h-9 rounded-lg text-white font-black text-sm flex items-center justify-center shrink-0"
                style={{ backgroundColor: accentColor }}
              >
                {legalName.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div>
              <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-[#17212B] uppercase">
                {legalName}
              </h1>
              {seller.tradeName && seller.tradeName !== legalName && (
                <div className="text-[10px] font-semibold text-slate-500">Trade Name: {seller.tradeName}</div>
              )}
            </div>
          </div>

          <div className="pt-1 text-[10.5px] text-slate-700 space-y-0.5">
            {sellerAddressLines.map((ln, idx) => (
              <div key={idx}>{ln}</div>
            ))}
          </div>

          <div className="pt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[10px] font-mono text-slate-800">
            {seller.gstin && (
              <span>
                GSTIN: <strong>{seller.gstin}</strong>
              </span>
            )}
            {seller.pan && (
              <span>
                PAN: <strong>{seller.pan}</strong>
              </span>
            )}
            {seller.cin && (
              <span>
                CIN: <strong>{seller.cin}</strong>
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[10px] text-slate-600">
            {seller.phone && <span>Tel: {seller.phone}</span>}
            {seller.email && <span>Email: {seller.email}</span>}
            {seller.website && <span>Web: {seller.website}</span>}
          </div>
        </div>

        <div className="sm:col-span-5 text-left sm:text-right space-y-1.5">
          <div className="text-xl font-black tracking-wide uppercase" style={{ color: accentColor }}>
            {docTitle}
          </div>
          <div className="text-[9.5px] font-bold uppercase tracking-widest text-slate-500">
            ({copyLabel})
          </div>

          <div className="mt-2 bg-[#EDF4F5] border border-[#EAF0F3] rounded-lg p-2.5 text-[10.5px] space-y-1 inline-block w-full sm:w-auto min-w-[210px] text-left">
            <div className="flex justify-between gap-4">
              <span className="text-slate-600">Invoice No:</span>
              <strong className="font-mono text-[#17212B]">{invoice.invoiceNumber}</strong>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-600">Invoice Date:</span>
              <strong className="font-mono">
                {new Date(invoice.invoiceDate).toLocaleDateString('en-IN', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                })}
              </strong>
            </div>
            {invoice.dueDate && (
              <div className="flex justify-between gap-4">
                <span className="text-slate-600">Due Date:</span>
                <strong className="font-mono">
                  {new Date(invoice.dueDate).toLocaleDateString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  })}
                </strong>
              </div>
            )}
            <div className="flex justify-between gap-4">
              <span className="text-slate-600">Place of Supply:</span>
              <strong className="font-semibold">
                {dispatch.placeOfSupply || (pos.isInterState ? 'Inter-State' : 'Intra-State')}
                {dispatch.placeOfSupplyCode ? ` (${dispatch.placeOfSupplyCode})` : ''}
              </strong>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Bill To, Ship To & Conditional Dispatch */}
      <div className="grid grid-cols-1 sm:grid-cols-2 border-b border-[#EAF0F3] divide-y sm:divide-y-0 sm:divide-x divide-[#EAF0F3]">
        <div className="p-4 sm:px-6 space-y-1">
          <div className="text-[9.5px] font-black uppercase tracking-wider text-slate-500">
            Billed To (Recipient)
          </div>
          <div className="text-xs font-extrabold text-[#17212B]">
            {buyer.companyName || buyer.name || 'Customer'}
          </div>
          {buyer.companyName && buyer.contactName && buyer.contactName !== buyer.companyName && (
            <div className="text-[10.5px] text-slate-600">Attn: {buyer.contactName}</div>
          )}
          {billingAddressLines.length > 0 && (
            <div className="text-[10.5px] text-slate-700 space-y-0.5 pt-0.5">
              {billingAddressLines.map((ln, idx) => (
                <div key={idx}>{ln}</div>
              ))}
            </div>
          )}
          <div className="pt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[10px]">
            <span>
              GSTIN: <strong className="font-mono">{buyer.gstin || 'Unregistered'}</strong>
            </span>
            {buyer.phone && <span>Ph: {buyer.phone}</span>}
            {buyer.email && <span>Email: {buyer.email}</span>}
          </div>
        </div>

        <div className="p-4 sm:px-6 space-y-2 bg-slate-50/40">
          {shippingAddressLines.length > 0 && (
            <div className="space-y-0.5">
              <div className="text-[9.5px] font-black uppercase tracking-wider text-slate-500">
                Shipped To (Consignee)
              </div>
              <div className="text-[10.5px] text-slate-700 space-y-0.5">
                {shippingAddressLines.map((ln, idx) => (
                  <div key={idx}>{ln}</div>
                ))}
              </div>
            </div>
          )}

          {hasDispatchMeta && (
            <div className="space-y-1">
              <div className="text-[9.5px] font-black uppercase tracking-wider text-slate-500">
                Dispatch & Supply Details
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px]">
                {dispatch.deliveryNumber && (
                  <div>
                    <span className="text-slate-500">Delivery Ref: </span>
                    <strong className="font-mono">{dispatch.deliveryNumber}</strong>
                  </div>
                )}
                {invoice.sourceWarehouse?.name && (
                  <div>
                    <span className="text-slate-500">Dispatched From: </span>
                    <strong>{invoice.sourceWarehouse.name}</strong>
                  </div>
                )}
                {dispatch.deliveryMode && (
                  <div>
                    <span className="text-slate-500">Mode: </span>
                    <strong>{String(dispatch.deliveryMode).replace(/_/g, ' ')}</strong>
                  </div>
                )}
                {dispatch.customerReference && (
                  <div>
                    <span className="text-slate-500">Buyer Ref: </span>
                    <strong className="font-mono">{dispatch.customerReference}</strong>
                  </div>
                )}
                {dispatch.transporterName && (
                  <div>
                    <span className="text-slate-500">Carrier: </span>
                    <strong>{dispatch.transporterName}</strong>
                  </div>
                )}
                {dispatch.vehicleNumber && (
                  <div>
                    <span className="text-slate-500">Vehicle No: </span>
                    <strong className="font-mono">{dispatch.vehicleNumber}</strong>
                  </div>
                )}
                {dispatch.lrNumber && (
                  <div>
                    <span className="text-slate-500">LR / GR No: </span>
                    <strong className="font-mono">{dispatch.lrNumber}</strong>
                  </div>
                )}
                {dispatch.ewayBillNumber && (
                  <div>
                    <span className="text-slate-500">E-Way Bill: </span>
                    <strong className="font-mono">{dispatch.ewayBillNumber}</strong>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 3. Line Items Table (Repeats header on multi-page print) */}
      <div className="border-b border-[#EAF0F3] overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead className="bg-[#17212B] text-white text-[9.5px] uppercase tracking-wider font-bold">
            <tr>
              <th className="py-2 px-3 w-8 text-center">#</th>
              <th className="py-2 px-3">Item Description</th>
              <th className="py-2 px-2.5 text-center w-20">HSN/SAC</th>
              <th className="py-2 px-2.5 text-right w-18">Qty</th>
              <th className="py-2 px-2.5 text-right w-22">Rate (₹)</th>
              <th className="py-2 px-2 text-right w-16">Disc</th>
              <th className="py-2 px-2.5 text-right w-24">Taxable</th>
              <th className="py-2 px-2 text-center w-14">GST %</th>
              <th className="py-2 px-3 text-right w-26">Total (₹)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EAF0F3] tabular-nums">
            {(invoice.items || []).map((item, idx) => {
              const hsn = item.hsnCode || item.product?.hsnCode || '—';
              const uom = item.unitOfMeasure || item.product?.unitOfMeasure || '';
              const taxable =
                item.taxableAmount !== undefined
                  ? item.taxableAmount
                  : Math.max(
                      0,
                      item.quantity * item.unitPrice -
                        ((item.discount || 0) <= 100
                          ? (item.quantity * item.unitPrice * (item.discount || 0)) / 100
                          : item.discount || 0)
                    );
              return (
                <tr key={idx} className={idx % 2 === 1 ? 'bg-slate-50/40' : ''}>
                  <td className="py-2 px-3 text-center font-mono text-slate-600">{idx + 1}</td>
                  <td className="py-2 px-3">
                    <div className="font-bold text-[#17212B]">{item.name}</div>
                    {item.sku && <div className="text-[9.5px] font-mono text-slate-500">SKU: {item.sku}</div>}
                  </td>
                  <td className="py-2 px-2.5 text-center font-mono text-[10px] text-slate-700">{hsn}</td>
                  <td className="py-2 px-2.5 text-right font-mono font-semibold">
                    {item.quantity} {uom}
                  </td>
                  <td className="py-2 px-2.5 text-right font-mono">{Number(item.unitPrice || 0).toFixed(2)}</td>
                  <td className="py-2 px-2 text-right font-mono text-slate-600">
                    {item.discount > 0 ? `${item.discount}%` : '—'}
                  </td>
                  <td className="py-2 px-2.5 text-right font-mono">{Number(taxable || 0).toFixed(2)}</td>
                  <td className="py-2 px-2 text-center font-mono">{item.taxRate ?? 18}%</td>
                  <td className="py-2 px-3 text-right font-mono font-bold text-[#17212B]">
                    {Number(item.lineTotal || 0).toFixed(2)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* 4. HSN Tax Summary Table */}
      {taxSummary.length > 0 && (
        <div className="border-b border-[#EAF0F3] px-5 py-3 bg-slate-50/30 invoice-keep-together">
          <div className="text-[9px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
            Tax Summary by HSN/SAC & Rate
          </div>
          <table className="w-full text-[10px] border-collapse tabular-nums">
            <thead>
              <tr className="border-b border-[#AAB6BF] text-slate-600 font-bold">
                <th className="py-1 text-left">HSN/SAC</th>
                <th className="py-1 text-right">Taxable Value</th>
                {pos.isInterState ? (
                  <th className="py-1 text-right">IGST</th>
                ) : (
                  <>
                    <th className="py-1 text-right">CGST</th>
                    <th className="py-1 text-right">{pos.useUtgst ? 'UTGST' : 'SGST'}</th>
                  </>
                )}
                <th className="py-1 text-right">Total Tax</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAF0F3] font-mono">
              {taxSummary.map((row, idx) => (
                <tr key={idx}>
                  <td className="py-1">{row.hsnCode || 'Unspecified'} ({row.taxRate}%)</td>
                  <td className="py-1 text-right">{formatINR(row.taxableAmount)}</td>
                  {pos.isInterState ? (
                    <td className="py-1 text-right">
                      {formatINR(row.igstAmount)} ({row.igstRate}%)
                    </td>
                  ) : (
                    <>
                      <td className="py-1 text-right">
                        {formatINR(row.cgstAmount)} ({row.cgstRate}%)
                      </td>
                      <td className="py-1 text-right">
                        {formatINR(pos.useUtgst ? row.utgstAmount : row.sgstAmount)} (
                        {pos.useUtgst ? row.utgstRate : row.sgstRate}%)
                      </td>
                    </>
                  )}
                  <td className="py-1 text-right font-bold">{formatINR(row.totalTax)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 5. Financial Summary, Amount in Words & Bank / Local UPI QR */}
      <div className="grid grid-cols-1 sm:grid-cols-12 border-b border-[#EAF0F3] divide-y sm:divide-y-0 sm:divide-x divide-[#EAF0F3] invoice-keep-together">
        <div className="sm:col-span-7 p-4 sm:px-6 space-y-3">
          <div>
            <div className="text-[9.5px] font-black uppercase tracking-wider text-slate-500">
              Invoice Amount in Words
            </div>
            <div className="text-xs font-bold text-[#17212B] mt-0.5">{amountInWords}</div>
          </div>

          {hasBankSection && (
            <div className="p-3 rounded-lg bg-[#EDF4F5] border border-[#EAF0F3] flex items-start justify-between gap-3">
              <div className="text-[10px] space-y-0.5">
                <div className="font-black uppercase tracking-wider text-[#173B47] text-[9.5px]">
                  Bank & Payment Details
                </div>
                {bank.accountHolder && <div>Account Name: <strong>{bank.accountHolder}</strong></div>}
                {bank.bankName && (
                  <div>
                    Bank: <strong>{bank.bankName}</strong>
                    {bank.branch ? ` (${bank.branch})` : ''}
                  </div>
                )}
                {bank.accountNumber && (
                  <div>
                    A/C No: <strong className="font-mono">{bank.accountNumber}</strong>
                    {bank.ifsc ? ` • IFSC: ${bank.ifsc}` : ''}
                  </div>
                )}
                {showUpiText && bank.upiId && (
                  <div>
                    UPI ID: <strong className="font-mono">{bank.upiId}</strong>
                  </div>
                )}
                {bank.instructions && <div className="text-slate-600 pt-0.5">{bank.instructions}</div>}
              </div>

              {upiUri && (
                <div className="text-center shrink-0">
                  <UpiQrSvg uri={upiUri} size={78} />
                  <div className="text-[8.5px] font-bold text-[#173B47] mt-0.5">UPI Payment QR</div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="sm:col-span-5 p-4 sm:px-6 bg-slate-50/40 space-y-1.5 font-mono text-[10.5px] tabular-nums">
          <div className="flex justify-between">
            <span className="font-sans text-slate-600">Taxable Subtotal</span>
            <span>{formatINR(invoice.subtotal)}</span>
          </div>
          {pos.isInterState ? (
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">IGST</span>
              <span>{formatINR(invoice.taxBreakdown?.igst || 0)}</span>
            </div>
          ) : (
            <>
              <div className="flex justify-between">
                <span className="font-sans text-slate-600">CGST</span>
                <span>{formatINR(invoice.taxBreakdown?.cgst || 0)}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-slate-600">{pos.useUtgst ? 'UTGST' : 'SGST'}</span>
                <span>{formatINR(invoice.taxBreakdown?.sgst || 0)}</span>
              </div>
            </>
          )}
          {Number(invoice.shippingCharge) > 0 && (
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">Shipping & Freight</span>
              <span>{formatINR(invoice.shippingCharge)}</span>
            </div>
          )}
          {Number(invoice.otherCharges) > 0 && (
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">Other Charges</span>
              <span>{formatINR(invoice.otherCharges)}</span>
            </div>
          )}
          {Number(invoice.discountTotal) > 0 && (
            <div className="flex justify-between text-emerald-700">
              <span className="font-sans">Additional Discount</span>
              <span>- {formatINR(invoice.discountTotal)}</span>
            </div>
          )}
          {Number(invoice.roundOff) !== 0 && (
            <div className="flex justify-between text-slate-500">
              <span className="font-sans">Round Off</span>
              <span>{Number(invoice.roundOff) > 0 ? '+' : ''}{formatINR(invoice.roundOff)}</span>
            </div>
          )}

          <div className="border-t-2 border-[#17212B] pt-2 mt-1 flex justify-between items-baseline text-xs font-black text-[#17212B]">
            <span className="font-sans uppercase">Grand Total</span>
            <span className="text-sm">{formatINR(invoice.totalAmount)}</span>
          </div>

          {Number(invoice.creditAdjustments) > 0 && (
            <div className="flex justify-between text-slate-600">
              <span className="font-sans">Less: Credit Note Adj.</span>
              <span>- {formatINR(invoice.creditAdjustments)}</span>
            </div>
          )}

          <div className="flex justify-between text-emerald-700 font-bold pt-1 border-t border-dashed border-[#AAB6BF]">
            <span className="font-sans">Total Paid</span>
            <span>{formatINR(fromPaise(settledPaidPaise))}</span>
          </div>

          <div className={`flex justify-between font-black ${remainingDue > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
            <span className="font-sans">{remainingDue > 0 ? 'Balance Due' : 'Status'}</span>
            <span>{remainingDue > 0 ? formatINR(remainingDue) : 'PAID IN FULL'}</span>
          </div>
        </div>
      </div>

      {/* 6. Terms, Notes & Authorized Signatory */}
      <div className="grid grid-cols-1 sm:grid-cols-12 p-4 sm:px-6 gap-4 text-[10px] invoice-keep-together">
        <div className="sm:col-span-8 space-y-2">
          {invoice.notes && (
            <div>
              <span className="font-bold uppercase text-slate-500 text-[9px] block">Notes:</span>
              <span className="text-slate-700">{invoice.notes}</span>
            </div>
          )}
          {invoice.terms && (
            <div>
              <span className="font-bold uppercase text-slate-500 text-[9px] block">Terms & Conditions:</span>
              <span className="text-slate-600 whitespace-pre-line">{invoice.terms}</span>
            </div>
          )}
          {seller.returnPolicy && (
            <div>
              <span className="font-bold uppercase text-slate-500 text-[9px] block">Return Policy:</span>
              <span className="text-slate-600 whitespace-pre-line">{seller.returnPolicy}</span>
            </div>
          )}
          {seller.additionalInstructions && (
            <div>
              <span className="font-bold uppercase text-slate-500 text-[9px] block">Additional Instructions:</span>
              <span className="text-slate-600 whitespace-pre-line">{seller.additionalInstructions}</span>
            </div>
          )}
          {seller.footerMessage && <div className="text-[9px] text-slate-400 pt-1">{seller.footerMessage}</div>}
        </div>

        {seller.showSignature !== false && (
          <div className="sm:col-span-4 flex flex-col justify-between items-end text-right min-h-[82px]">
            <div className="font-bold text-[#17212B]">For {legalName}</div>
            {(sigSrc || stampSrc) && (
              <div className="flex items-center justify-end gap-2 my-1">
                {stampSrc && (
                  <img src={stampSrc} alt="Company Stamp" className="max-h-12 max-w-[70px] object-contain opacity-90" />
                )}
                {sigSrc && (
                  <img src={sigSrc} alt="Authorized Signature" className="max-h-12 max-w-[110px] object-contain" />
                )}
              </div>
            )}
            <div className={`${sigSrc || stampSrc ? 'pt-1.5' : 'pt-6'} border-t border-[#AAB6BF] w-44 text-center ml-auto`}>
              {seller.signatureName && <div className="font-bold text-[#17212B]">{seller.signatureName}</div>}
              <div className="text-[9.5px] text-slate-600">
                {seller.signatureDesignation || 'Authorized Signatory'}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default InvoicePrintDocument;
