import React, { useState, useEffect } from 'react';
import {
  X, Printer, CreditCard, Copy, Check, Edit3, Download, Plus, CheckCircle2, XCircle
} from 'lucide-react';
import toast from 'react-hot-toast';
import api, { parseApiError } from '../lib/api';
import { usePermissions } from '../hooks/usePermissions';
import { formatINR, toPaise, fromPaise } from '../lib/invoiceUtils';
import InvoicePrintDocument from './sales/InvoicePrintDocument';
import RecordPaymentPanel from './sales/RecordPaymentPanel';
import PaymentReceiptModal from './PaymentReceiptModal';
import EditInvoiceModal from './EditInvoiceModal';

const InvoiceDetailModal = ({ isOpen, onClose, invoice: initialInvoice, onPaymentSuccess, openRecordPaymentOnOpen = false }) => {
  const { can } = usePermissions();
  const canEditInvoice = can('invoices.update');
  const canViewPayments = can('payments.view');
  const canCreatePayment = can('payments.create');
  const canUpdateClearance = can('payments.updateClearance');
  const [invoice, setInvoice] = useState(initialInvoice);
  const [showEditModal, setShowEditModal] = useState(false);
  const [copyType, setCopyType] = useState('ORIGINAL');
  const [recordingPayment, setRecordingPayment] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [selectedReceipt, setSelectedReceipt] = useState(null);
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [updatingClearanceId, setUpdatingClearanceId] = useState(null);

  useEffect(() => {
    setInvoice(initialInvoice);
    if (isOpen && initialInvoice?._id) {
      api
        .get(`/invoices/${initialInvoice._id}`)
        .then((res) => setInvoice(res.data))
        .catch(() => {});
    }
    setRecordingPayment(Boolean(openRecordPaymentOnOpen && canCreatePayment));
  }, [initialInvoice?._id, isOpen, openRecordPaymentOnOpen, canCreatePayment]);

  if (!isOpen || !invoice) return null;

  const effectivePaise = Math.max(0, toPaise(invoice.totalAmount || 0) - toPaise(invoice.creditAdjustments || 0));
  const settledPaidPaise =
    (invoice.payments || []).length > 0
      ? (invoice.payments || [])
          .filter((p) => p && (p.status === 'SUCCESS' || !p.status))
          .reduce((s, p) => s + toPaise(p.amount || 0), 0)
      : toPaise(invoice.paidAmount || 0);
  const remainingDue = fromPaise(Math.max(0, effectivePaise - settledPaidPaise));
  const isPaid = invoice.status === 'PAID' || remainingDue <= 0;
  const isCancelled = invoice.status === 'CANCELLED';
  const isDraft = invoice.status === 'DRAFT';
  const canCollectPayment = canCreatePayment && !isPaid && !isCancelled && !isDraft;

  const handlePrint = () => {
    const prevTitle = document.title;
    const safeTitle = String(invoice.invoiceNumber || 'Invoice').replace(/[\\/]/g, '-');
    document.title = safeTitle;
    window.print();
    setTimeout(() => {
      document.title = prevTitle;
    }, 500);
  };

  const handleDownloadPdf = async () => {
    try {
      setDownloadingPdf(true);
      const res = await api.get(`/invoices/${invoice._id}/pdf`, { responseType: 'blob' });
      const blob = new Blob([res.data], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${String(invoice.invoiceNumber || 'Invoice').replace(/[\\/]/g, '-')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('Invoice PDF downloaded.');
    } catch (err) {
      toast.error(parseApiError(err, { fallback: 'Failed to download invoice PDF.' }).message);
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleClearanceChange = async (paymentId, nextStatus) => {
    try {
      setUpdatingClearanceId(paymentId);
      const res = await api.patch(`/invoices/${invoice._id}/payments/${paymentId}/clearance`, {
        status: nextStatus,
      });
      setInvoice(res.data.invoice);
      onPaymentSuccess?.(res.data.invoice);
      toast.success(`Payment status updated to ${nextStatus.replace('_', ' ')}.`);
    } catch (err) {
      toast.error(parseApiError(err, { fallback: 'Could not update payment clearance.' }).message);
    } finally {
      setUpdatingClearanceId(null);
    }
  };

  const handleCopyInvoiceNumber = () => {
    navigator.clipboard.writeText(invoice.invoiceNumber);
    setCopiedLink(true);
    toast.success(`Copied ${invoice.invoiceNumber}`);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const paymentList = invoice.payments || [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-espresso-950/80 backdrop-blur-md overflow-y-auto print:static print:p-0 print:bg-white">
      <div className="bg-[#FFFDF9] rounded-3xl shadow-editorial-lg border border-espresso-200 w-full max-w-5xl max-h-[96vh] flex flex-col overflow-hidden my-auto print:shadow-none print:border-none print:m-0 print:max-h-none print:w-full print:rounded-none print:overflow-visible">
        {/* Top Action Bar (Hidden in Print) */}
        <div className="px-5 py-3.5 bg-[#17212B] text-white flex flex-wrap items-center justify-between gap-3 border-b border-white/10 print:hidden">
          <div className="flex items-center gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-black font-mono tracking-wider">{invoice.invoiceNumber}</h2>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/10 font-bold uppercase">
                  {invoice.status.replace(/_/g, ' ')}
                </span>
              </div>
              <p className="text-xs text-slate-300">
                {invoice.customer?.companyName || invoice.customer?.name} • Balance:{' '}
                <strong className="font-mono">{formatINR(remainingDue)}</strong>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center p-0.5 bg-slate-800 rounded-lg border border-white/10 text-[11px] font-bold">
              {['ORIGINAL', 'DUPLICATE', 'TRIPLICATE'].map((ct) => (
                <button
                  key={ct}
                  type="button"
                  onClick={() => setCopyType(ct)}
                  className={`px-2 py-1 rounded ${
                    copyType === ct ? 'bg-[#173B47] text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {ct.charAt(0) + ct.slice(1).toLowerCase()}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleCopyInvoiceNumber}
              className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold inline-flex items-center gap-1"
            >
              {copiedLink ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
              {copiedLink ? 'Copied' : 'Copy #'}
            </button>

            {canEditInvoice && (
              <button
                type="button"
                onClick={() => setShowEditModal(true)}
                className="bg-slate-800 hover:bg-slate-700 text-white px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1"
              >
                <Edit3 size={13} className="text-amber-400" /> Edit Bill
              </button>
            )}

            {canCollectPayment && !recordingPayment && (
              <button
                type="button"
                onClick={() => setRecordingPayment(true)}
                className="bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
              >
                <CreditCard size={14} /> Record Payment
              </button>
            )}

            <button
              type="button"
              disabled={downloadingPdf}
              onClick={handleDownloadPdf}
              className="bg-[#173B47] hover:bg-[#1f4d5c] text-white px-3.5 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60"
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
              className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800"
              aria-label="Close invoice view"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Record Payment Drawer */}
        {recordingPayment && canCollectPayment && (
          <RecordPaymentPanel
            invoice={invoice}
            onCancel={() => setRecordingPayment(false)}
            onSuccess={(updatedInv) => {
              setInvoice(updatedInv);
              onPaymentSuccess?.(updatedInv);
            }}
          />
        )}

        {/* Scrollable Invoice Document + Payment Ledger */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-8 bg-slate-100/70 space-y-6 print:p-0 print:bg-white print:overflow-visible">
          <InvoicePrintDocument invoice={invoice} copyType={copyType} />

          {/* Payment History Ledger (Hidden on Invoice Print — use Print Voucher per receipt) */}
          {canViewPayments && (
          <div className="max-w-[210mm] mx-auto bg-white border border-[#AAB6BF] rounded-lg p-4 print:hidden">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <CreditCard size={15} className="text-[#173B47]" />
                <span className="font-black uppercase text-[11px] tracking-wider text-[#17212B]">
                  Payment Receipts & Settlement History ({paymentList.length})
                </span>
              </div>
              {canCollectPayment && (
                <button
                  type="button"
                  onClick={() => setRecordingPayment(true)}
                  className="text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1 rounded-lg border border-emerald-200 inline-flex items-center gap-1"
                >
                  <Plus size={12} /> Record Payment
                </button>
              )}
            </div>

            {paymentList.length > 0 ? (
              <div className="border border-[#EAF0F3] rounded-lg overflow-x-auto">
                <table className="w-full text-left text-[11px] divide-y divide-[#EAF0F3]">
                  <thead className="bg-[#EDF4F5] text-[#17212B] font-bold uppercase text-[10px]">
                    <tr>
                      <th className="py-2 px-3">Receipt No</th>
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Method</th>
                      <th className="py-2 px-3">Reference</th>
                      <th className="py-2 px-3">Status</th>
                      <th className="py-2 px-3 text-right">Amount</th>
                      <th className="py-2 px-3 text-right">Voucher</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAF0F3] font-mono">
                    {paymentList.map((p) => (
                      <tr key={p._id || p.receiptNumber} className="hover:bg-slate-50">
                        <td className="py-2 px-3 font-bold text-[#173B47]">{p.receiptNumber}</td>
                        <td className="py-2 px-3 text-slate-600">
                          {new Date(p.paymentDate).toLocaleDateString('en-IN')}
                        </td>
                        <td className="py-2 px-3 font-sans font-semibold text-slate-800">
                          {String(p.paymentMethod || '').replace(/_/g, ' ')}
                        </td>
                        <td className="py-2 px-3 text-slate-600">
                          {p.transactionReference || p.chequeNumber || '—'}
                        </td>
                        <td className="py-2 px-3 font-sans">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              p.status === 'PENDING_CLEARANCE'
                                ? 'bg-amber-100 text-amber-800'
                                : p.status === 'BOUNCED'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {p.status === 'PENDING_CLEARANCE' ? 'Pending Clearance' : p.status || 'SUCCESS'}
                          </span>
                          {p.status === 'PENDING_CLEARANCE' && canUpdateClearance && (
                            <span className="ml-2 inline-flex gap-1">
                              <button
                                type="button"
                                disabled={updatingClearanceId === p._id}
                                onClick={() => handleClearanceChange(p._id, 'SUCCESS')}
                                title="Mark Cleared"
                                className="text-emerald-700 hover:underline font-bold text-[10px] inline-flex items-center gap-0.5"
                              >
                                <CheckCircle2 size={11} /> Clear
                              </button>
                              <button
                                type="button"
                                disabled={updatingClearanceId === p._id}
                                onClick={() => handleClearanceChange(p._id, 'BOUNCED')}
                                title="Mark Bounced"
                                className="text-rose-700 hover:underline font-bold text-[10px] inline-flex items-center gap-0.5"
                              >
                                <XCircle size={11} /> Bounce
                              </button>
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right font-black text-emerald-700">
                          {formatINR(p.amount)}
                        </td>
                        <td className="py-2 px-3 text-right font-sans">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedReceipt(p);
                              setShowReceiptModal(true);
                            }}
                            className="px-2.5 py-1 bg-slate-100 hover:bg-[#EDF4F5] text-[#173B47] border border-[#AAB6BF] rounded font-bold text-[10px]"
                          >
                            View Voucher
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-4 text-center text-slate-400 text-xs border border-dashed border-[#EAF0F3] rounded-lg">
                No payment receipts recorded yet for this invoice.
              </div>
            )}
          </div>
          )}
        </div>
      </div>

      <PaymentReceiptModal
        isOpen={showReceiptModal}
        onClose={() => setShowReceiptModal(false)}
        payment={selectedReceipt}
        invoice={invoice}
      />

      <EditInvoiceModal
        isOpen={showEditModal}
        onClose={() => setShowEditModal(false)}
        invoice={invoice}
        onSuccess={(updated) => {
          setInvoice(updated);
          onPaymentSuccess?.(updated);
        }}
      />
    </div>
  );
};

export default InvoiceDetailModal;
