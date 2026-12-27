import React, { useState } from 'react';
import { X, Printer, CheckCircle2, Copy, Download } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { parseApiError, resolveAssetUrl } from '../lib/api';
import { numberToIndianWords, formatINR } from '../lib/invoiceUtils';

const PaymentReceiptModal = ({ isOpen, onClose, payment, invoice, company }) => {
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  if (!isOpen || !payment) return null;

  const handlePrint = () => {
    const prev = document.title;
    document.title = String(payment.receiptNumber || 'Receipt').replace(/[\\/]/g, '-');
    window.print();
    setTimeout(() => {
      document.title = prev;
    }, 500);
  };

  const handleDownloadPdf = async () => {
    const invId = payment.invoiceId || invoice?._id;
    if (!invId || !payment._id) {
      handlePrint();
      return;
    }
    try {
      setDownloadingPdf(true);
      const res = await api.get(`/invoices/${invId}/payments/${payment._id}/pdf`, { responseType: 'blob' });
      const blob = new Blob([res.data], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${String(payment.receiptNumber || 'Receipt').replace(/[\\/]/g, '-')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('Payment Receipt PDF downloaded.');
    } catch (err) {
      toast.error(parseApiError(err, { fallback: 'Could not download receipt PDF.' }).message);
    } finally {
      setDownloadingPdf(false);
    }
  };

  const copyReceiptNo = () => {
    navigator.clipboard.writeText(payment.receiptNumber);
    toast.success(`Copied ${payment.receiptNumber}`);
  };

  const seller = invoice?.sellerSnapshot || payment.sellerSnapshot || company || invoice?.company || {};
  const legalName = seller.legalName || seller.name || 'Company';
  const logoSrc = seller.showLogoOnInvoice !== false ? resolveAssetUrl(seller.logoUrl || company?.billingSettings?.branding?.logoUrl) : '';
  const sigSrc = seller.showSignature !== false ? resolveAssetUrl(seller.signatureUrl) : '';
  const stampSrc = resolveAssetUrl(seller.stampUrl);
  const companyAddress = [
    seller.address,
    seller.city,
    seller.state,
    seller.pincode,
  ]
    .filter(Boolean)
    .join(', ');

  const customerName = payment.customerName || invoice?.customer?.companyName || invoice?.customer?.name || 'Customer';
  const customerGstin = payment.customerGstin || invoice?.customer?.gstin || '';
  const invoiceNo = payment.invoiceNumber || invoice?.invoiceNumber || '—';
  const invoiceTotal = Number(payment.invoiceTotalAmount ?? invoice?.totalAmount ?? 0);
  const outstanding = Number(
    payment.invoiceOutstandingBalance ??
      Math.max(0, (invoice?.totalAmount || 0) - (invoice?.paidAmount || 0))
  );
  const amountInWords = numberToIndianWords(payment.amount);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-espresso-950/80 backdrop-blur-md overflow-y-auto print:static print:p-0 print:bg-white">
      <div className="bg-white rounded-2xl shadow-editorial-lg border border-espresso-200 w-full max-w-2xl max-h-[95vh] flex flex-col overflow-hidden my-auto print:shadow-none print:border-none print:m-0 print:max-h-none print:w-full print:rounded-none">
        {/* Top Control Header (Hidden when printed) */}
        <div className="px-5 py-3.5 bg-[#17212B] text-white flex flex-wrap items-center justify-between gap-2 border-b border-white/10 print:hidden">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 size={18} className="text-emerald-400" />
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-black font-mono tracking-wider">{payment.receiptNumber}</span>
                <span className="text-[10px] bg-white/10 px-2 py-0.5 rounded-full font-bold uppercase">
                  {payment.status === 'PENDING_CLEARANCE' ? 'Pending Clearance' : payment.status || 'Received'}
                </span>
              </div>
              <p className="text-[11px] text-slate-300">Issued against Invoice {invoiceNo}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={copyReceiptNo}
              className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold inline-flex items-center gap-1"
            >
              <Copy size={13} /> Copy #
            </button>
            <button
              type="button"
              disabled={downloadingPdf}
              onClick={handleDownloadPdf}
              className="bg-[#173B47] hover:bg-[#1f4d5c] text-white px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Download size={14} /> {downloadingPdf ? 'Preparing...' : 'Download PDF'}
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="bg-brand-600 hover:bg-brand-700 text-white px-3.5 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Printer size={14} /> Print
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-xl text-slate-300 hover:text-white hover:bg-white/10"
              aria-label="Close receipt modal"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Printable Receipt Voucher Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-7 bg-white text-[#17212B] print:p-0 print:overflow-visible">
          <div className="kf-print-sheet border border-[#AAB6BF] text-xs leading-relaxed">
            <div className="h-1.5 w-full bg-[#173B47]" />

            <div className="p-5 border-b border-[#EAF0F3] flex flex-col sm:flex-row justify-between items-start gap-4">
              <div className="flex items-start gap-3">
                {logoSrc && (
                  <div className="h-10 max-w-[110px] flex items-center justify-center shrink-0">
                    <img src={logoSrc} alt={`${legalName} logo`} className="max-h-10 max-w-[110px] object-contain" />
                  </div>
                )}
                <div>
                  <h2 className="text-base font-black uppercase tracking-tight text-[#17212B]">
                    {legalName}
                  </h2>
                  {companyAddress && <div className="text-[11px] text-slate-600 mt-0.5 max-w-sm">{companyAddress}</div>}
                  {seller.gstin && (
                    <div className="text-[11px] font-mono font-bold text-[#17212B] mt-1">
                      GSTIN: {seller.gstin}
                    </div>
                  )}
                </div>
              </div>

              <div className="text-left sm:text-right">
                <div className="text-sm font-black uppercase tracking-wider text-[#173B47]">
                  Payment Receipt Voucher
                </div>
                <div className="mt-1 font-mono font-bold text-xs">Receipt No: {payment.receiptNumber}</div>
                <div className="text-[11px] text-slate-600 font-mono">
                  Date:{' '}
                  {new Date(payment.paymentDate).toLocaleDateString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  })}
                </div>
              </div>
            </div>

            <div className="p-5 space-y-4">
              <div className="p-4 rounded-lg bg-[#EDF4F5] border border-[#EAF0F3] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div>
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                    Received From
                  </span>
                  <p className="text-sm font-extrabold text-[#17212B]">{customerName}</p>
                  {customerGstin && (
                    <p className="text-[10.5px] font-mono text-slate-700">GSTIN: {customerGstin}</p>
                  )}
                  <p className="text-[11px] text-slate-600 mt-1">
                    Against Invoice: <strong className="font-mono text-[#173B47]">{invoiceNo}</strong>
                    {invoiceTotal > 0 && ` (Total: ${formatINR(invoiceTotal)})`}
                  </p>
                </div>

                <div className="text-left sm:text-right">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                    Amount Received
                  </span>
                  <div className="text-2xl font-black text-[#173B47] font-mono tabular-nums">
                    {formatINR(payment.amount)}
                  </div>
                  <span className="inline-block mt-1 px-2 py-0.5 rounded bg-white border border-[#AAB6BF] text-[10px] font-bold">
                    {outstanding <= 0 ? 'Invoice Settled in Full' : `Remaining Due: ${formatINR(outstanding)}`}
                  </span>
                </div>
              </div>

              <div className="text-[11px]">
                <span className="text-slate-500 font-bold uppercase text-[10px] mr-2">Amount in Words:</span>
                <strong className="text-[#17212B]">{amountInWords}</strong>
              </div>

              <table className="w-full text-left text-[11px] border border-[#EAF0F3] border-collapse">
                <tbody className="divide-y divide-[#EAF0F3]">
                  <tr>
                    <td className="py-2 px-3 font-bold text-slate-600 bg-slate-50/70 w-1/3">Payment Mode</td>
                    <td className="py-2 px-3 font-bold text-[#17212B]">
                      {String(payment.paymentMethod || '').replace(/_/g, ' ')}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-bold text-slate-600 bg-slate-50/70">Transaction / UTR / Cheque Ref</td>
                    <td className="py-2 px-3 font-mono font-semibold">
                      {payment.transactionReference || payment.chequeNumber || 'Counter / Direct'}
                    </td>
                  </tr>
                  {payment.bankName && (
                    <tr>
                      <td className="py-2 px-3 font-bold text-slate-600 bg-slate-50/70">Bank / Institution</td>
                      <td className="py-2 px-3">{payment.bankName}</td>
                    </tr>
                  )}
                  {payment.payerDetails && (
                    <tr>
                      <td className="py-2 px-3 font-bold text-slate-600 bg-slate-50/70">Payer VPA / Account</td>
                      <td className="py-2 px-3 font-mono">{payment.payerDetails}</td>
                    </tr>
                  )}
                  <tr>
                    <td className="py-2 px-3 font-bold text-slate-600 bg-slate-50/70">Clearance Status</td>
                    <td className="py-2 px-3 font-bold">
                      {payment.status === 'PENDING_CLEARANCE'
                        ? 'Pending Bank Clearance'
                        : payment.status === 'BOUNCED'
                        ? 'Bounced / Dishonored'
                        : 'Recorded / Credited'}
                    </td>
                  </tr>
                  {payment.notes && (
                    <tr>
                      <td className="py-2 px-3 font-bold text-slate-600 bg-slate-50/70">Remarks</td>
                      <td className="py-2 px-3 text-slate-700">{payment.notes}</td>
                    </tr>
                  )}
                </tbody>
              </table>

              <div className="pt-4 border-t border-[#EAF0F3] flex justify-between items-end text-[10px]">
                <div className="text-slate-500">
                  {payment.recordedBy?.name && <div>Recorded By: {payment.recordedBy.name}</div>}
                  <div>Computer-generated payment receipt voucher.</div>
                </div>
                <div className="text-right">
                  <div className="font-bold text-[#17212B]">For {legalName}</div>
                  {(sigSrc || stampSrc) && (
                    <div className="flex items-center justify-end gap-2 my-1">
                      {stampSrc && (
                        <img src={stampSrc} alt="Company Stamp" className="max-h-10 max-w-[60px] object-contain opacity-90" />
                      )}
                      {sigSrc && (
                        <img src={sigSrc} alt="Authorized Signature" className="max-h-10 max-w-[100px] object-contain" />
                      )}
                    </div>
                  )}
                  <div className={`${sigSrc || stampSrc ? 'mt-1' : 'mt-5'} border-t border-[#AAB6BF] pt-1 w-36 text-center text-slate-600`}>
                    {seller.signatureDesignation || 'Authorized Signatory'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PaymentReceiptModal;
