import React, { useState, useEffect, useMemo } from 'react';
import { CreditCard, CheckCircle2, RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { parseApiError } from '../../lib/api';
import { formatRateLimitMessage } from '../../lib/rateLimitHelper';
import useRateLimitCooldown from '../../hooks/useRateLimitCooldown';
import { formatINR, toPaise, fromPaise, getInvoiceFinancialSummary } from '../../lib/invoiceUtils';

const PAYMENT_CHANNELS = [
  { value: 'UPI', label: 'UPI / QR Transfer' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { value: 'NEFT', label: 'NEFT' },
  { value: 'RTGS', label: 'RTGS' },
  { value: 'IMPS', label: 'IMPS / Net Banking' },
  { value: 'CASH', label: 'Cash' },
  { value: 'CREDIT_CARD', label: 'Credit / Debit Card' },
  { value: 'CHEQUE', label: 'Cheque' },
  { value: 'DEMAND_DRAFT', label: 'Demand Draft (DD)' },
  { value: 'OTHER', label: 'Other' },
];

const RecordPaymentPanel = ({ invoice, onCancel, onSuccess }) => {
  const summary = getInvoiceFinancialSummary(invoice);
  const outstandingPaise = summary.collectiblePaise;
  const outstandingRupees = summary.collectibleAmount;

  const [amount, setAmount] = useState(outstandingRupees.toFixed(2));
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [transactionReference, setTransactionReference] = useState('');
  const [bankName, setBankName] = useState('');
  const [payerDetails, setPayerDetails] = useState('');
  const [chequeNumber, setChequeNumber] = useState('');
  const [chequeDate, setChequeDate] = useState('');
  const [clearanceStatus, setClearanceStatus] = useState('SUCCESS');
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [timedOut, setTimedOut] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const { remainingSeconds: cooldownSeconds, isCoolingDown, startCooldown } = useRateLimitCooldown();

  useEffect(() => {
    setAmount(outstandingRupees.toFixed(2));
    setErrorMsg(null);
    setTimedOut(false);
    setIdempotencyKey(`kf-pay-${invoice?._id || 'inv'}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
  }, [invoice?._id, outstandingRupees]);

  const payingPaise = useMemo(() => {
    const n = Number(amount);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return toPaise(n);
  }, [amount]);

  const remainingAfterPaise = Math.max(0, outstandingPaise - payingPaise);
  const isChequeOrDd = paymentMethod === 'CHEQUE' || paymentMethod === 'DEMAND_DRAFT';

  const checkPaymentStatus = async () => {
    if (!invoice?._id) return;
    setCheckingStatus(true);
    try {
      const res = await api.get(`/invoices/${invoice._id}`);
      const refreshed = res.data;
      const recorded = (refreshed.payments || []).find((p) => p.idempotencyKey === idempotencyKey);
      if (recorded) {
        toast.success(`Payment ${recorded.receiptNumber} is already recorded.`);
        onSuccess?.(refreshed);
        onCancel?.();
        return;
      }
      setTimedOut(false);
      setErrorMsg('No matching payment was saved yet. You can safely review and submit again.');
    } catch (err) {
      setErrorMsg(parseApiError(err, { fallback: 'Could not verify payment status right now.' }).message);
    } finally {
      setCheckingStatus(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (timedOut) {
      setErrorMsg('Previous submission timed out. Check payment status before submitting again.');
      return;
    }

    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setErrorMsg('Payment amount must be greater than zero.');
      return;
    }
    if (Math.abs(numericAmount * 100 - Math.round(numericAmount * 100)) > 1e-6) {
      setErrorMsg('Enter an amount with at most 2 decimal places (paise precision).');
      return;
    }
    if (toPaise(numericAmount) > outstandingPaise) {
      setErrorMsg(`Payment amount exceeds remaining balance of ${formatINR(outstandingRupees)}.`);
      return;
    }

    try {
      setSubmitting(true);
      setErrorMsg(null);
      const res = await api.post(`/invoices/${invoice._id}/payment`, {
        amount: numericAmount,
        paymentMethod,
        transactionReference: transactionReference.trim(),
        bankName: bankName.trim(),
        payerDetails: payerDetails.trim(),
        chequeNumber: isChequeOrDd ? chequeNumber.trim() : '',
        chequeDate: isChequeOrDd && chequeDate ? chequeDate : null,
        status: isChequeOrDd ? clearanceStatus : 'SUCCESS',
        paymentDate,
        notes: notes.trim(),
        idempotencyKey,
      }, {
        suppressRateLimitToast: true,
      });

      toast.success(`Payment receipt ${res.data?.receiptNumber || ''} recorded!`);
      onSuccess?.(res.data?.invoice || res.data);
      onCancel?.();
    } catch (err) {
      const parsed = parseApiError(err, { fallback: 'Failed to record payment.' });
      if (parsed.isRateLimited && parsed.retryAfter) {
        startCooldown(parsed.retryAfter);
      }
      setErrorMsg(parsed.message);
      if (parsed.isTimeout) setTimedOut(true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-emerald-50/90 border-b border-emerald-200 p-4 sm:p-6 print:hidden space-y-4">
      {(errorMsg || isCoolingDown) && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex flex-wrap items-center justify-between gap-2" role="alert">
          <span>{isCoolingDown ? formatRateLimitMessage(cooldownSeconds, errorMsg) : errorMsg}</span>
          {timedOut && (
            <button
              type="button"
              disabled={checkingStatus}
              onClick={checkPaymentStatus}
              className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-white border border-rose-300 text-rose-700 font-bold"
            >
              <RefreshCw size={12} className={checkingStatus ? 'animate-spin' : ''} />
              {checkingStatus ? 'Checking...' : 'Check Payment Status'}
            </button>
          )}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-emerald-700 text-white">
              <CreditCard size={15} />
            </div>
            <div>
              <h3 className="text-xs font-black text-emerald-950 uppercase tracking-wide">
                Record Customer Payment
              </h3>
              <p className="text-[11px] text-emerald-800">
                Issues a sequential Payment Receipt Voucher & updates invoice balance atomically.
              </p>
            </div>
          </div>

          {/* Live Calculation Summary */}
          <div className="flex flex-wrap items-center gap-4 bg-white px-4 py-2 rounded-xl border border-emerald-200 text-xs font-mono">
            <div>
              <span className="text-[10px] font-sans text-espresso-500 block">Invoice Total</span>
              <strong className="text-espresso-900">{formatINR(summary.effectiveInvoiceTotal)}</strong>
            </div>
            <div>
              <span className="text-[10px] font-sans text-espresso-500 block">Prev. Paid</span>
              <strong className="text-emerald-700">{formatINR(summary.settledPaidAmount)}</strong>
            </div>
            {summary.pendingClearanceAmount > 0 && (
              <div>
                <span className="text-[10px] font-sans text-amber-600 block">Pending Clearance</span>
                <strong className="text-amber-700">{formatINR(summary.pendingClearanceAmount)}</strong>
              </div>
            )}
            <div>
              <span className="text-[10px] font-sans text-espresso-500 block">Paying Now</span>
              <strong className="text-brand-700">{formatINR(fromPaise(payingPaise))}</strong>
            </div>
            <div>
              <span className="text-[10px] font-sans text-espresso-500 block">Remaining After</span>
              <strong className={remainingAfterPaise === 0 ? 'text-emerald-700' : 'text-amber-700'}>
                {formatINR(fromPaise(remainingAfterPaise))}
              </strong>
            </div>
          </div>
        </div>

        {/* Quick Actions */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[11px] font-bold text-espresso-600">Quick Fill:</span>
          <button
            type="button"
            onClick={() => setAmount(outstandingRupees.toFixed(2))}
            className="px-2.5 py-1 rounded-lg bg-white border border-emerald-300 text-emerald-800 font-mono text-[11px] font-bold hover:bg-emerald-100"
          >
            Full Balance ({formatINR(outstandingRupees)})
          </button>
          {outstandingRupees > 1 && (
            <button
              type="button"
              onClick={() => setAmount((Math.round((outstandingPaise / 2)) / 100).toFixed(2))}
              className="px-2.5 py-1 rounded-lg bg-white border border-espresso-200 text-espresso-700 font-mono text-[11px] font-bold hover:bg-espresso-100"
            >
              50% ({formatINR(Math.round(outstandingPaise / 2) / 100)})
            </button>
          )}
          <button
            type="button"
            onClick={() => setAmount('')}
            className="px-2.5 py-1 rounded-lg bg-white border border-espresso-200 text-espresso-600 text-[11px] font-semibold hover:bg-espresso-100"
          >
            Custom Amount
          </button>
        </div>

        {/* Form Inputs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block text-[11px] font-bold text-espresso-800 mb-1">Amount (INR ₹) *</label>
            <input
              type="number"
              min="0.01"
              max={outstandingRupees}
              step="0.01"
              required
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              className="w-full px-3 py-2 border border-emerald-300 rounded-xl bg-white font-mono font-extrabold text-espresso-900 focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-espresso-800 mb-1">Payment Method *</label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className="w-full px-3 py-2 border border-espresso-200 rounded-xl bg-white font-bold text-espresso-900"
            >
              {PAYMENT_CHANNELS.map((ch) => (
                <option key={ch.value} value={ch.value}>
                  {ch.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-espresso-800 mb-1">
              {isChequeOrDd ? 'Instrument / DD Ref' : 'UTR / Transaction Reference'}
            </label>
            <input
              type="text"
              placeholder={paymentMethod === 'UPI' ? 'e.g. 432109876543' : 'UTR / Auth Ref #'}
              value={transactionReference}
              onChange={(e) => setTransactionReference(e.target.value)}
              className="w-full px-3 py-2 border border-espresso-200 rounded-xl bg-white font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-espresso-800 mb-1">Payment Date *</label>
            <input
              type="date"
              required
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              className="w-full px-3 py-2 border border-espresso-200 rounded-xl bg-white font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-espresso-800 mb-1">Bank / Institution</label>
            <input
              type="text"
              placeholder="e.g. HDFC Bank, SBI"
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              className="w-full px-3 py-2 border border-espresso-200 rounded-xl bg-white"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-espresso-800 mb-1">Payer Details / VPA</label>
            <input
              type="text"
              placeholder="e.g. accounts@okhdfc"
              value={payerDetails}
              onChange={(e) => setPayerDetails(e.target.value)}
              className="w-full px-3 py-2 border border-espresso-200 rounded-xl bg-white"
            />
          </div>

          {isChequeOrDd && (
            <>
              <div>
                <label className="block text-[11px] font-bold text-espresso-800 mb-1">Cheque / DD Number</label>
                <input
                  type="text"
                  placeholder="6-digit number"
                  value={chequeNumber}
                  onChange={(e) => setChequeNumber(e.target.value)}
                  className="w-full px-3 py-2 border border-espresso-200 rounded-xl bg-white font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-espresso-800 mb-1">Clearance Status</label>
                <select
                  value={clearanceStatus}
                  onChange={(e) => setClearanceStatus(e.target.value)}
                  className="w-full px-3 py-2 border border-espresso-200 rounded-xl bg-white font-semibold"
                >
                  <option value="SUCCESS">Cleared / Realized</option>
                  <option value="PENDING_CLEARANCE">Pending Clearance</option>
                </select>
              </div>
            </>
          )}

          <div className={isChequeOrDd ? 'sm:col-span-2 lg:col-span-4' : 'sm:col-span-2'}>
            <label className="block text-[11px] font-bold text-espresso-800 mb-1">Remarks / Ledger Notes</label>
            <input
              type="text"
              placeholder="e.g. Advance or final settlement against delivery"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 border border-espresso-200 rounded-xl bg-white"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-emerald-200">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-1.5 text-xs font-semibold text-espresso-700 hover:bg-white rounded-xl"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || isCoolingDown || outstandingPaise <= 0}
            className="bg-emerald-700 hover:bg-emerald-800 text-white px-5 py-2 text-xs font-bold rounded-xl shadow-sm disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            <CheckCircle2 size={14} />
            {submitting ? 'Recording Payment...' : isCoolingDown ? `Wait ${cooldownSeconds}s` : 'Confirm & Issue Receipt'}
          </button>
        </div>
      </form>
    </div>
  );
};

export default RecordPaymentPanel;
