import React, { useState, useEffect } from 'react';
import {
  Receipt, Plus, Search, Printer, CreditCard, CheckCircle2, Clock,
  AlertTriangle, Eye, Truck, RefreshCw, Download, Calendar, Edit3, ShieldAlert, RotateCcw
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import * as XLSX from 'xlsx';
import api, { parseApiError } from '../lib/api';
import { usePermissions } from '../hooks/usePermissions';
import { formatINR, getInvoiceFinancialSummary } from '../lib/invoiceUtils';
import InvoiceDetailModal from '../components/InvoiceDetailModal';
import CreateInvoiceModal from '../components/CreateInvoiceModal';
import EditInvoiceModal from '../components/EditInvoiceModal';
import PaymentReceiptModal from '../components/PaymentReceiptModal';

const Invoices = ({ defaultView = 'invoices' }) => {
  const { can } = usePermissions();
  const canCreateInvoice = can('invoices.create');
  const canEditInvoice = can('invoices.update');
  const canExportInvoices = can('invoices.export');
  const canViewPayments = can('payments.view');
  const canCreatePayment = can('payments.create');
  const canExportPayments = can('payments.export');
  const canReconcilePayments = can('payments.reconcile');
  const canViewReturns = can('returns.view');
  const [searchParams, setSearchParams] = useSearchParams();

  const resolveView = (tabParam) => {
    if (tabParam === 'payments' && canViewPayments) return 'payments';
    if (tabParam === 'returns' && canViewReturns) return 'returns';
    return defaultView === 'payments' && !canViewPayments ? 'invoices' : (defaultView || 'invoices');
  };

  const [activeView, setActiveView] = useState(resolveView(searchParams.get('tab')));

  useEffect(() => {
    setActiveView(resolveView(searchParams.get('tab')));
  }, [searchParams, defaultView]);

  const switchTab = (nextView) => {
    setActiveView(nextView);
    const next = new URLSearchParams(searchParams);
    if (nextView === 'invoices') next.delete('tab');
    else next.set('tab', nextView);
    setSearchParams(next, { replace: true });
  };

  // Invoices State
  const [invoices, setInvoices] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [stats, setStats] = useState({
    totalBilled: 0,
    totalPaid: 0,
    totalOutstanding: 0,
    totalInvoices: 0,
    totalPaymentTransactions: 0,
    paidCount: 0,
    pendingCount: 0,
    overdueCount: 0,
  });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [warehouseFilter, setWarehouseFilter] = useState('ALL');

  // Payments State
  const [payments, setPayments] = useState([]);
  const [loadingPayments, setLoadingPayments] = useState(false);
  const [paymentSearch, setPaymentSearch] = useState('');
  const [paymentMethodFilter, setPaymentMethodFilter] = useState('ALL');

  // Customer Returns View (read from existing inventory returns)
  const [returnsList, setReturnsList] = useState([]);
  const [loadingReturns, setLoadingReturns] = useState(false);

  // Reconciliation Check (Read-Only)
  const [reconciliation, setReconciliation] = useState(null);
  const [checkingReconcile, setCheckingReconcile] = useState(false);

  // Modals state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [invoiceToEdit, setInvoiceToEdit] = useState(null);
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [openPaymentOnModal, setOpenPaymentOnModal] = useState(false);
  const [selectedReceipt, setSelectedReceipt] = useState(null);
  const [showReceiptModal, setShowReceiptModal] = useState(false);

  useEffect(() => {
    fetchInvoices();
    fetchStats();
    fetchWarehouses();
  }, [statusFilter, warehouseFilter]);

  useEffect(() => {
    if (activeView === 'payments' && canViewPayments) fetchPayments();
    if (activeView === 'returns' && canViewReturns) fetchReturns();
  }, [activeView, paymentMethodFilter, canViewPayments, canViewReturns]);

  const fetchWarehouses = async () => {
    try {
      const res = await api.get('/warehouses');
      setWarehouses(res.data || []);
    } catch {
      // silent
    }
  };

  const fetchInvoices = async () => {
    try {
      setLoading(true);
      const params = {};
      if (statusFilter !== 'ALL') params.status = statusFilter;
      if (warehouseFilter !== 'ALL') params.warehouse = warehouseFilter;
      if (search.trim()) params.search = search.trim();
      const res = await api.get('/invoices', { params });
      setInvoices(res.data || []);
    } catch (err) {
      toast.error(parseApiError(err, { fallback: 'Failed to load invoices.' }).message);
    } finally {
      setLoading(false);
    }
  };

  const fetchPayments = async () => {
    try {
      setLoadingPayments(true);
      const params = {};
      if (paymentMethodFilter !== 'ALL') params.paymentMethod = paymentMethodFilter;
      if (paymentSearch.trim()) params.search = paymentSearch.trim();
      const res = await api.get('/invoices/payments/all', { params });
      setPayments(res.data || []);
    } catch (err) {
      toast.error(parseApiError(err, { fallback: 'Failed to load payment transactions.' }).message);
    } finally {
      setLoadingPayments(false);
    }
  };

  const fetchReturns = async () => {
    try {
      setLoadingReturns(true);
      const res = await api.get('/inventory/operations?type=RETURN');
      setReturnsList(res.data || []);
    } catch (err) {
      toast.error(parseApiError(err, { fallback: 'Failed to load customer returns.' }).message);
    } finally {
      setLoadingReturns(false);
    }
  };

  const fetchStats = async () => {
    try {
      const res = await api.get('/invoices/stats');
      setStats(res.data || {});
    } catch {
      // silent
    }
  };

  const handleRunReconciliationCheck = async () => {
    try {
      setCheckingReconcile(true);
      const res = await api.get('/invoices/reconciliation');
      setReconciliation(res.data);
      if (res.data.anomalyCount === 0) {
        toast.success(`Checked ${res.data.scannedInvoices} invoices: All payment ledgers match.`);
      } else {
        toast.error(`Found ${res.data.anomalyCount} historical invoice discrepancy record(s) for review.`);
      }
    } catch (err) {
      toast.error(parseApiError(err, { fallback: 'Could not run reconciliation check.' }).message);
    } finally {
      setCheckingReconcile(false);
    }
  };

  const handleOpenDetail = (inv, startPayment = false) => {
    setSelectedInvoice(inv);
    setOpenPaymentOnModal(startPayment);
    setShowDetailModal(true);
  };

  const handleDownloadInvoicePdf = async (inv) => {
    try {
      const res = await api.get(`/invoices/${inv._id}/pdf`, { responseType: 'blob' });
      const blob = new Blob([res.data], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${String(inv.invoiceNumber || 'Invoice').replace(/[\\/]/g, '-')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('Invoice PDF downloaded.');
    } catch (err) {
      toast.error(parseApiError(err, { fallback: 'Failed to download PDF.' }).message);
    }
  };

  const handlePaymentSuccess = (updatedInv) => {
    if (updatedInv?._id) {
      setSelectedInvoice(updatedInv);
    }
    fetchInvoices();
    fetchStats();
    if (activeView === 'payments') fetchPayments();
  };

  const handleExportInvoicesExcel = () => {
    if (!invoices.length) {
      toast.error('No invoices to export');
      return;
    }
    const exportRows = invoices.map((inv) => {
      const fin = getInvoiceFinancialSummary(inv);
      return {
        'Invoice Number': inv.invoiceNumber,
        'Invoice Date': new Date(inv.invoiceDate).toLocaleDateString('en-IN'),
        'Due Date': inv.dueDate ? new Date(inv.dueDate).toLocaleDateString('en-IN') : 'On Receipt',
        'Customer Name': inv.customer?.companyName || inv.customer?.name || '',
        'Customer Phone': inv.customer?.phone || '',
        'Customer GSTIN': inv.customer?.gstin || '',
        'Warehouse': inv.sourceWarehouse?.name || '',
        'Subtotal (INR)': inv.subtotal,
        'Total Tax (INR)': inv.taxBreakdown?.totalTax || 0,
        'Credit Adjustments (INR)': fin.creditAdjustments,
        'Grand Total (INR)': fin.originalInvoiceTotal,
        'Effective Total (INR)': fin.effectiveInvoiceTotal,
        'Paid Amount (INR)': fin.settledPaidAmount,
        'Outstanding (INR)': fin.outstandingAmount,
        Status: inv.status,
      };
    });
    const ws = XLSX.utils.json_to_sheet(exportRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Invoices');
    XLSX.writeFile(wb, `KarkhanaFlow_Invoices_${new Date().toISOString().slice(0, 10)}.xlsx`);
    toast.success('Invoices spreadsheet exported.');
  };

  const handleExportPaymentsExcel = () => {
    if (!payments.length) {
      toast.error('No payment records to export');
      return;
    }
    const exportRows = payments.map((p) => ({
      'Receipt Number': p.receiptNumber,
      'Payment Date': new Date(p.paymentDate).toLocaleDateString('en-IN'),
      'Invoice Number': p.invoiceNumber,
      Customer: p.customerName,
      'Payment Method': p.paymentMethod,
      'Reference / UTR': p.transactionReference || '',
      Bank: p.bankName || '',
      'Amount Received (INR)': p.amount,
      Status: p.status,
    }));
    const ws = XLSX.utils.json_to_sheet(exportRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Payment Receipts');
    XLSX.writeFile(wb, `KarkhanaFlow_Payment_Receipts_${new Date().toISOString().slice(0, 10)}.xlsx`);
    toast.success('Payment receipts spreadsheet exported.');
  };

  const collectionRatio =
    stats.totalBilled > 0 ? Math.min(100, Math.round((stats.totalPaid / stats.totalBilled) * 100)) : 0;

  const totalPaymentsAmount = payments.reduce((acc, p) => acc + (p.status === 'SUCCESS' || !p.status ? (p.amount || 0) : 0), 0);
  const upiPaymentsAmount = payments.filter((p) => p.paymentMethod === 'UPI' && (p.status === 'SUCCESS' || !p.status)).reduce((acc, p) => acc + (p.amount || 0), 0);
  const bankPaymentsAmount = payments.filter((p) => ['BANK_TRANSFER', 'NEFT', 'RTGS', 'IMPS', 'NET_BANKING'].includes(p.paymentMethod) && (p.status === 'SUCCESS' || !p.status)).reduce((acc, p) => acc + (p.amount || 0), 0);

  return (
    <div className="space-y-6 pb-10">
      {/* Header Banner */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-espresso-950 via-espresso-900 to-[#3D1D14] p-6 sm:p-8 text-cream shadow-editorial-lg border border-white/10">
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-cream">
              Invoices &amp; Bills
            </h1>
            <p className="text-xs sm:text-sm text-cream/75 leading-relaxed">
              Manage tax invoices, collect payments with sequential receipt vouchers, and track outstanding customer balances.
            </p>
            <div className="pt-1 flex flex-wrap items-center gap-4 text-xs">
              <div className="flex items-center gap-2">
                <span className="text-cream/65">Collected:</span>
                <span className="font-bold text-brand-300 font-mono">{collectionRatio}%</span>
              </div>
              <div className="w-36 h-2 rounded-full bg-espresso-800 overflow-hidden border border-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-brand-500 to-brand-400"
                  style={{ width: `${collectionRatio}%` }}
                />
              </div>
              <span className="text-cream/70 font-mono">
                ₹{(stats.totalPaid || 0).toLocaleString('en-IN')} / ₹{(stats.totalBilled || 0).toLocaleString('en-IN')}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {canReconcilePayments && (
              <button
                type="button"
                disabled={checkingReconcile}
                onClick={handleRunReconciliationCheck}
                className="px-3.5 py-2.5 rounded-2xl bg-white/10 hover:bg-white/15 text-cream text-xs font-bold border border-white/15 inline-flex items-center gap-1.5"
              >
                <ShieldAlert size={14} /> {checkingReconcile ? 'Checking...' : 'Ledger Check'}
              </button>
            )}
            {((activeView === 'invoices' && canExportInvoices) || (activeView === 'payments' && canExportPayments)) && (
              <button
                type="button"
                onClick={activeView === 'invoices' ? handleExportInvoicesExcel : handleExportPaymentsExcel}
                className="px-3.5 py-2.5 rounded-2xl bg-white/10 hover:bg-white/15 text-cream text-xs font-bold border border-white/15 inline-flex items-center gap-2"
              >
                <Download size={15} /> Export {activeView === 'invoices' ? 'Invoices' : 'Receipts'}
              </button>
            )}
            {canCreateInvoice && (
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="px-5 py-2.5 rounded-2xl bg-brand-600 hover:bg-brand-700 text-cream text-xs sm:text-sm font-extrabold shadow-terracotta inline-flex items-center gap-2 border border-brand-400/30"
              >
                <Plus size={17} /> New Invoice
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Read-only Reconciliation Findings Banner */}
      {reconciliation && reconciliation.anomalyCount > 0 && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-xs text-amber-950 space-y-2">
          <div className="flex items-center justify-between">
            <strong className="font-extrabold">
              Read-Only Reconciliation Alert: {reconciliation.anomalyCount} invoice(s) have ledger mismatches
            </strong>
            <button type="button" onClick={() => setReconciliation(null)} className="text-amber-700 font-bold underline">
              Dismiss
            </button>
          </div>
          <div className="space-y-1 font-mono text-[11px]">
            {reconciliation.anomalies.map((a) => (
              <div key={a.invoiceId}>
                {a.invoiceNumber} ({a.customerName}) — {a.flags.join(', ')} | Total: {formatINR(a.totalAmount)} | Stored Paid: {formatINR(a.storedPaidAmount)} | Receipt Sum: {formatINR(a.ledgerPaidAmount)}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Primary Page Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-espresso-200 pb-3">
        <button
          type="button"
          onClick={() => switchTab('invoices')}
          className={`flex items-center gap-2 px-4 py-2 rounded-2xl text-xs sm:text-sm font-extrabold transition-all ${
            activeView === 'invoices'
              ? 'bg-espresso-900 text-cream shadow-sm'
              : 'bg-[#FFFDF9] hover:bg-espresso-100 text-espresso-700 border border-espresso-200'
          }`}
        >
          <Receipt size={15} />
          <span>Invoices</span>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-white/15">
            {stats.totalInvoices || 0}
          </span>
        </button>

        {canViewPayments && (
          <button
            type="button"
            onClick={() => switchTab('payments')}
            className={`flex items-center gap-2 px-4 py-2 rounded-2xl text-xs sm:text-sm font-extrabold transition-all ${
              activeView === 'payments'
                ? 'bg-brand-600 text-cream shadow-terracotta'
                : 'bg-[#FFFDF9] hover:bg-espresso-100 text-espresso-700 border border-espresso-200'
            }`}
          >
            <CreditCard size={15} />
            <span>Payments &amp; Receipts</span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-white/15">
              {stats.totalPaymentTransactions || payments.length || 0}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() => switchTab('returns')}
          className={`flex items-center gap-2 px-4 py-2 rounded-2xl text-xs sm:text-sm font-extrabold transition-all ${
            activeView === 'returns'
              ? 'bg-espresso-900 text-cream shadow-sm'
              : 'bg-[#FFFDF9] hover:bg-espresso-100 text-espresso-700 border border-espresso-200'
          }`}
        >
          <RotateCcw size={15} />
          <span>Customer Returns</span>
        </button>
      </div>

      {/* TAB 1: INVOICES */}
      {activeView === 'invoices' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#FFFDF9] rounded-3xl p-5 border border-espresso-200 shadow-editorial">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-black uppercase tracking-wider text-espresso-500">Total Invoiced</span>
                <Receipt size={17} className="text-brand-600" />
              </div>
              <div className="text-2xl font-black text-espresso-900 font-mono tabular-nums">
                {formatINR(stats.totalBilled || 0)}
              </div>
              <div className="mt-1 text-xs text-espresso-500">
                {stats.totalInvoices || 0} issued{stats.draftCount > 0 ? ` • ${stats.draftCount} draft` : ''}
              </div>
            </div>

            <div className="bg-[#FFFDF9] rounded-3xl p-5 border border-emerald-200/80 shadow-editorial">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-black uppercase tracking-wider text-emerald-700">Total Received</span>
                <CheckCircle2 size={17} className="text-emerald-600" />
              </div>
              <div className="text-2xl font-black text-emerald-700 font-mono tabular-nums">
                {formatINR(stats.totalPaid || 0)}
              </div>
              <div className="mt-1 text-xs text-emerald-700">{stats.paidCount || 0} paid in full</div>
            </div>

            <div className="bg-[#FFFDF9] rounded-3xl p-5 border border-amber-200/80 shadow-editorial">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-black uppercase tracking-wider text-amber-700">Outstanding Balance</span>
                <Clock size={17} className="text-amber-600" />
              </div>
              <div className="text-2xl font-black text-amber-700 font-mono tabular-nums">
                {formatINR(stats.totalOutstanding || 0)}
              </div>
              <div className="mt-1 text-xs text-amber-800">{stats.pendingCount || 0} pending invoices</div>
            </div>

            <div className="bg-[#FFFDF9] rounded-3xl p-5 border border-rose-200/80 shadow-editorial">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-black uppercase tracking-wider text-rose-700">Overdue Invoices</span>
                <AlertTriangle size={17} className="text-rose-600" />
              </div>
              <div className="text-2xl font-black text-rose-700 font-mono tabular-nums">
                {stats.overdueCount || 0}
              </div>
              <div className="mt-1 text-xs text-rose-700">Past due date</div>
            </div>
          </div>

          <div className="bg-[#FFFDF9] p-4 rounded-3xl border border-espresso-200 shadow-editorial flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-center gap-1 p-1 bg-espresso-100/80 rounded-2xl overflow-x-auto border border-espresso-200/70">
              {[
                { id: 'ALL', label: 'All' },
                { id: 'SENT', label: 'Unpaid' },
                { id: 'PARTIALLY_PAID', label: 'Partial' },
                { id: 'OVERDUE', label: 'Overdue' },
                { id: 'PAID', label: 'Paid' },
                { id: 'DRAFT', label: 'Drafts' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                    statusFilter === tab.id
                      ? 'bg-white text-brand-700 shadow-xs border border-espresso-200'
                      : 'text-espresso-600 hover:text-espresso-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <select
                value={warehouseFilter}
                onChange={(e) => setWarehouseFilter(e.target.value)}
                className="px-3 py-2 text-xs border border-espresso-200 rounded-2xl bg-espresso-50 font-semibold text-espresso-900"
              >
                <option value="ALL">All Warehouses</option>
                {warehouses.map((w) => (
                  <option key={w._id} value={w._id}>
                    {w.name} ({w.code})
                  </option>
                ))}
              </select>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  fetchInvoices();
                }}
                className="flex items-center gap-2"
              >
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-espresso-400" />
                  <input
                    type="text"
                    placeholder="Invoice #, Buyer, GSTIN..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="pl-9 pr-3 py-2 text-xs border border-espresso-200 rounded-2xl bg-espresso-50 focus:bg-white w-52 sm:w-64"
                  />
                </div>
                <button
                  type="submit"
                  className="px-3.5 py-2 bg-espresso-900 hover:bg-espresso-800 text-cream rounded-2xl text-xs font-bold"
                >
                  Search
                </button>
              </form>
            </div>
          </div>

          {loading ? (
            <div className="bg-[#FFFDF9] rounded-3xl border border-espresso-200 p-16 text-center text-espresso-500 text-xs">
              <RefreshCw size={24} className="animate-spin mx-auto mb-2 text-brand-600" />
              Loading invoices...
            </div>
          ) : invoices.length === 0 ? (
            <div className="bg-[#FFFDF9] rounded-3xl border border-espresso-200 p-14 text-center space-y-2">
              <Receipt size={36} className="mx-auto text-espresso-300" />
              <p className="text-sm font-bold text-espresso-900">No invoices match this filter</p>
              <p className="text-xs text-espresso-500">Create a new invoice or dispatch a delivery order.</p>
            </div>
          ) : (
            <div className="bg-[#FFFDF9] rounded-3xl shadow-editorial border border-espresso-200 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-espresso-100 text-xs">
                  <thead className="bg-espresso-50/70 text-espresso-500 font-black uppercase tracking-wider">
                    <tr>
                      <th className="py-3.5 px-5 text-left">Invoice No / Date</th>
                      <th className="py-3.5 px-5 text-left">Customer</th>
                      <th className="py-3.5 px-5 text-left">Warehouse / Delivery</th>
                      <th className="py-3.5 px-5 text-right">Total / Due</th>
                      <th className="py-3.5 px-5 text-center">Status</th>
                      <th className="py-3.5 px-5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-espresso-100 bg-[#FFFDF9]">
                    {invoices.map((inv) => {
                      const fin = getInvoiceFinancialSummary(inv);
                      const isPaid = fin.isFullyPaid;
                      const isPartiallyPaid = fin.isPartiallyPaid;
                      const isCancelled = fin.isCancelled;
                      const isDraft = fin.isDraft;
                      const isOverdue = fin.isOverdue;
                      const balance = fin.outstandingAmount;

                      return (
                        <tr key={inv._id} className="hover:bg-brand-50/30 transition-colors">
                          <td className="py-3.5 px-5">
                            <button
                              type="button"
                              onClick={() => handleOpenDetail(inv, false)}
                              className="font-black text-brand-700 hover:text-brand-900 font-mono text-xs flex items-center gap-1.5"
                            >
                              <Receipt size={13} /> {inv.invoiceNumber}
                            </button>
                            <div className="text-[11px] text-espresso-400 mt-0.5 flex items-center gap-1">
                              <Calendar size={11} />
                              {new Date(inv.invoiceDate).toLocaleDateString('en-IN')}
                            </div>
                          </td>

                          <td className="py-3.5 px-5">
                            <div className="font-bold text-espresso-900">
                              {inv.customer?.companyName || inv.customer?.name}
                            </div>
                            <div className="text-[11px] text-espresso-500">
                              {inv.customer?.phone || ''}
                              {inv.customer?.gstin && (
                                <span className="ml-2 font-mono text-espresso-700 font-semibold">
                                  GST: {inv.customer.gstin}
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="py-3.5 px-5">
                            <div className="font-semibold text-espresso-800">{inv.sourceWarehouse?.name || 'Direct'}</div>
                            {inv.operation && (
                              <div className="text-[10px] font-mono text-emerald-700 flex items-center gap-1 mt-0.5">
                                <Truck size={11} />
                                {inv.operation.deliveryNumber || `#${inv.operation._id?.slice(-6)?.toUpperCase()}`}
                              </div>
                            )}
                          </td>

                          <td className="py-3.5 px-5 text-right font-mono">
                            <div className="font-black text-espresso-900 text-sm">
                              {formatINR(inv.totalAmount)}
                            </div>
                            {!isPaid && !isCancelled && (
                              <div className="text-[10.5px] text-rose-700 font-bold">
                                Due: {formatINR(balance)}
                              </div>
                            )}
                            {inv.paidAmount > 0 && !isPaid && (
                              <div className="text-[10px] text-emerald-700">Paid: {formatINR(inv.paidAmount)}</div>
                            )}
                          </td>

                          <td className="py-3.5 px-5 text-center">
                            {isPaid ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-100 text-emerald-800 border border-emerald-300">
                                Paid
                              </span>
                            ) : isCancelled ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-slate-100 text-slate-600 border border-slate-300">
                                Cancelled
                              </span>
                            ) : isDraft ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-50 text-amber-800 border border-amber-200">
                                Draft
                              </span>
                            ) : isPartiallyPaid ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-100 text-amber-800 border border-amber-300">
                                Partial
                              </span>
                            ) : isOverdue ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-rose-100 text-rose-800 border border-rose-300">
                                Overdue
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-slate-100 text-slate-800 border border-slate-300">
                                Payment Due
                              </span>
                            )}
                          </td>

                          <td className="py-3.5 px-5 text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1.5">
                              {!isPaid && !isCancelled && !isDraft && canCreatePayment && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenDetail(inv, true)}
                                  className="px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold text-xs inline-flex items-center gap-1"
                                >
                                  <CreditCard size={12} /> Pay
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleOpenDetail(inv, false)}
                                className="px-2.5 py-1.5 rounded-xl bg-espresso-100 hover:bg-espresso-200 text-espresso-800 font-bold text-xs inline-flex items-center gap-1"
                              >
                                <Eye size={12} /> View
                              </button>
                              {canEditInvoice && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setInvoiceToEdit(inv);
                                    setShowEditModal(true);
                                  }}
                                  className="p-1.5 rounded-xl text-espresso-600 hover:bg-amber-50 hover:text-amber-800"
                                  title="Edit Invoice"
                                >
                                  <Edit3 size={14} />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDownloadInvoicePdf(inv)}
                                className="p-1.5 rounded-xl text-espresso-600 hover:bg-slate-100 hover:text-[#173B47]"
                                title="Download PDF"
                              >
                                <Download size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: PAYMENTS & RECEIPTS */}
      {activeView === 'payments' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#FFFDF9] rounded-3xl p-5 border border-emerald-200/80 shadow-editorial">
              <span className="text-[11px] font-black uppercase tracking-wider text-emerald-700 block">Settled Collections</span>
              <div className="text-2xl font-black text-emerald-700 font-mono mt-1">{formatINR(totalPaymentsAmount)}</div>
            </div>
            <div className="bg-[#FFFDF9] rounded-3xl p-5 border border-brand-200/80 shadow-editorial">
              <span className="text-[11px] font-black uppercase tracking-wider text-brand-700 block">Payment Receipts</span>
              <div className="text-2xl font-black text-espresso-900 font-mono mt-1">{payments.length}</div>
            </div>
            <div className="bg-[#FFFDF9] rounded-3xl p-5 border border-amber-200/80 shadow-editorial">
              <span className="text-[11px] font-black uppercase tracking-wider text-amber-700 block">UPI Collections</span>
              <div className="text-2xl font-black text-amber-700 font-mono mt-1">{formatINR(upiPaymentsAmount)}</div>
            </div>
            <div className="bg-[#FFFDF9] rounded-3xl p-5 border border-espresso-200 shadow-editorial">
              <span className="text-[11px] font-black uppercase tracking-wider text-espresso-600 block">Bank Transfers</span>
              <div className="text-2xl font-black text-espresso-900 font-mono mt-1">{formatINR(bankPaymentsAmount)}</div>
            </div>
          </div>

          <div className="bg-[#FFFDF9] p-4 rounded-3xl border border-espresso-200 shadow-editorial flex flex-col md:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-espresso-100/70 rounded-2xl overflow-x-auto w-full md:w-auto">
              {['ALL', 'UPI', 'BANK_TRANSFER', 'NEFT', 'RTGS', 'IMPS', 'CREDIT_CARD', 'CHEQUE', 'CASH'].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPaymentMethodFilter(m)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap ${
                    paymentMethodFilter === m ? 'bg-emerald-700 text-white' : 'text-espresso-600 hover:bg-espresso-200/60'
                  }`}
                >
                  {m === 'ALL' ? 'All Methods' : m.replace('_', ' ')}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                fetchPayments();
              }}
              className="flex items-center gap-2 w-full md:w-auto"
            >
              <div className="relative flex-1 md:w-64">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-espresso-400" />
                <input
                  type="text"
                  placeholder="Receipt #, UTR, Customer..."
                  value={paymentSearch}
                  onChange={(e) => setPaymentSearch(e.target.value)}
                  className="pl-9 pr-3 py-2 text-xs border border-espresso-200 rounded-2xl bg-espresso-50 focus:bg-white w-full"
                />
              </div>
              <button type="submit" className="px-3.5 py-2 bg-espresso-900 text-cream rounded-2xl text-xs font-bold">
                Search
              </button>
            </form>
          </div>

          {loadingPayments ? (
            <div className="bg-[#FFFDF9] rounded-3xl border border-espresso-200 p-16 text-center text-xs text-espresso-500">
              Loading payment receipts...
            </div>
          ) : payments.length === 0 ? (
            <div className="bg-[#FFFDF9] rounded-3xl border border-espresso-200 p-14 text-center text-xs text-espresso-500">
              No payment receipts recorded yet.
            </div>
          ) : (
            <div className="bg-[#FFFDF9] rounded-3xl shadow-editorial border border-espresso-200 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-espresso-100 text-xs">
                  <thead className="bg-espresso-50/70 text-espresso-500 font-black uppercase tracking-wider">
                    <tr>
                      <th className="py-3.5 px-5 text-left">Receipt No / Date</th>
                      <th className="py-3.5 px-5 text-left">Customer</th>
                      <th className="py-3.5 px-5 text-left">Invoice</th>
                      <th className="py-3.5 px-5 text-left">Method &amp; Ref</th>
                      <th className="py-3.5 px-5 text-right">Amount</th>
                      <th className="py-3.5 px-5 text-center">Status</th>
                      <th className="py-3.5 px-5 text-right">Voucher</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-espresso-100 bg-[#FFFDF9]">
                    {payments.map((p) => (
                      <tr key={p._id} className="hover:bg-emerald-50/20">
                        <td className="py-3.5 px-5 font-mono">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedReceipt(p);
                              setShowReceiptModal(true);
                            }}
                            className="font-black text-emerald-700 hover:underline"
                          >
                            {p.receiptNumber}
                          </button>
                          <div className="text-[11px] text-espresso-400">
                            {new Date(p.paymentDate).toLocaleDateString('en-IN')}
                          </div>
                        </td>
                        <td className="py-3.5 px-5 font-bold text-espresso-900">{p.customerName}</td>
                        <td className="py-3.5 px-5">
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const res = await api.get(`/invoices/${p.invoiceId}`);
                                handleOpenDetail(res.data, false);
                              } catch {
                                toast.error('Could not load linked invoice.');
                              }
                            }}
                            className="font-mono font-bold text-brand-700 hover:underline"
                          >
                            {p.invoiceNumber}
                          </button>
                        </td>
                        <td className="py-3.5 px-5">
                          <div className="font-bold text-espresso-800">{p.paymentMethod?.replace(/_/g, ' ')}</div>
                          <div className="text-[11px] font-mono text-espresso-500">
                            {p.transactionReference || p.chequeNumber || 'Counter'}
                          </div>
                        </td>
                        <td className="py-3.5 px-5 text-right font-mono font-black text-emerald-700">
                          {formatINR(p.amount)}
                        </td>
                        <td className="py-3.5 px-5 text-center">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              p.status === 'PENDING_CLEARANCE'
                                ? 'bg-amber-100 text-amber-800'
                                : p.status === 'BOUNCED'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {p.status === 'PENDING_CLEARANCE' ? 'Pending Clearance' : p.status || 'Credited'}
                          </span>
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedReceipt(p);
                              setShowReceiptModal(true);
                            }}
                            className="px-3 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold text-xs inline-flex items-center gap-1"
                          >
                            <Printer size={12} /> Voucher
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: CUSTOMER RETURNS (Reuses existing returns data & links to Deliveries workflow) */}
      {activeView === 'returns' && (
        <div className="space-y-4">
          <div className="bg-[#FFFDF9] p-5 rounded-3xl border border-espresso-200 shadow-editorial flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-extrabold text-espresso-900">Customer Returns Linked to Deliveries</h2>
              <p className="text-xs text-espresso-500 mt-0.5">
                To record a new return against a completed delivery, open Completed Deliveries and select <b>Record Return</b>.
              </p>
            </div>
            <Link
              to="/deliveries?tab=completed"
              className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-cream text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Truck size={14} /> Open Completed Deliveries
            </Link>
          </div>

          <div className="bg-[#FFFDF9] rounded-3xl border border-espresso-200 shadow-editorial overflow-hidden">
            {loadingReturns ? (
              <div className="p-12 text-center text-xs text-espresso-500">Loading customer returns...</div>
            ) : returnsList.length === 0 ? (
              <div className="p-12 text-center text-xs text-espresso-400">
                No customer returns recorded yet.
              </div>
            ) : (
              <div className="divide-y divide-espresso-100">
                {returnsList.map((ret) => (
                  <div key={ret._id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-mono font-extrabold text-espresso-900">
                        Return #{ret._id.slice(-6).toUpperCase()}
                        {ret.originalOperation && (
                          <span className="ml-2 text-brand-700 font-semibold">
                            (from {ret.originalOperation.deliveryNumber || `Delivery #${String(ret.originalOperation._id || ret.originalOperation).slice(-6).toUpperCase()}`})
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-espresso-500 mt-0.5">
                        Warehouse: <b>{ret.destinationWarehouse?.name || '—'}</b> • {new Date(ret.createdAt).toLocaleString()}
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {(ret.items || []).map((it, idx) => (
                          <span key={idx} className="bg-espresso-100 px-2 py-0.5 rounded font-semibold text-espresso-800">
                            {it.product?.name || 'Item'} × {it.quantity}
                          </span>
                        ))}
                      </div>
                    </div>
                    <span
                      className={`px-3 py-1 rounded-full font-bold text-[11px] border ${
                        ret.returnDisposition === 'INSPECTION'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}
                    >
                      {ret.returnDisposition === 'INSPECTION' ? 'Held for Inspection' : 'Sellable Restock'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <InvoiceDetailModal
        isOpen={showDetailModal}
        onClose={() => {
          setShowDetailModal(false);
          setOpenPaymentOnModal(false);
        }}
        invoice={selectedInvoice}
        openRecordPaymentOnOpen={openPaymentOnModal}
        onPaymentSuccess={handlePaymentSuccess}
      />

      <CreateInvoiceModal
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onSuccess={() => {
          fetchInvoices();
          fetchStats();
        }}
      />

      <PaymentReceiptModal
        isOpen={showReceiptModal}
        onClose={() => setShowReceiptModal(false)}
        payment={selectedReceipt}
      />

      <EditInvoiceModal
        isOpen={showEditModal}
        onClose={() => {
          setShowEditModal(false);
          setInvoiceToEdit(null);
        }}
        invoice={invoiceToEdit}
        onSuccess={handlePaymentSuccess}
      />
    </div>
  );
};

export default Invoices;
