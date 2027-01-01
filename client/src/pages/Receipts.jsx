import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowDownToLine,
  ClipboardList,
  Plus,
  Search,
  RefreshCw,
  CheckCircle2,
  Clock,
  Eye,
  Edit3,
  BookOpen,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api, { parseApiError } from '../lib/api';
import { usePermissions } from '../hooks/usePermissions';
import { useRevision } from '../hooks/useRevision';
import LoadErrorState from '../components/LoadErrorState';

export default function Receipts() {
  const navigate = useNavigate();
  const { company, can } = usePermissions();
  const revision = useRevision('operations');
  const prevCompanyRef = React.useRef(company?._id || '');
  const canCreateReceipt = can('receipts.create');
  const canEditDraft = can('receipts.update');
  const canViewLedger = can('ledger.view');
  const [receipts, setReceipts] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [validatingId, setValidatingId] = useState(null);
  const [detailReceipt, setDetailReceipt] = useState(null);

  const [filters, setFilters] = useState({
    search: '',
    receiptType: 'ALL', // ALL | PO | DIRECT
    status: 'ALL', // ALL | DRAFT | VALIDATED
    supplier: '',
    warehouse: '',
    startDate: '',
    endDate: '',
  });

  const loadReceiptsData = useCallback(async (signal, background = false) => {
    try {
      if (!background) setLoading(true);
      setLoadError(null);
      const [opRes, supRes, whRes] = await Promise.all([
        api.get('/inventory/operations?type=RECEIPT', { signal }),
        api.get('/suppliers?includeArchived=true', { signal }),
        api.get('/warehouses', { signal }),
      ]);
      if (signal?.aborted) return;
      setReceipts(Array.isArray(opRes.data) ? opRes.data : []);
      setSuppliers(Array.isArray(supRes.data) ? supRes.data : []);
      setWarehouses(Array.isArray(whRes.data) ? whRes.data : []);
    } catch (err) {
      if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError' || err?.name === 'AbortError' || signal?.aborted) {
        return;
      }
      setLoadError(parseApiError(err, { fallback: 'Could not load goods receipts.' }));
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const companyChanged = prevCompanyRef.current !== (company?._id || '');
    prevCompanyRef.current = company?._id || '';
    const controller = new AbortController();
    loadReceiptsData(controller.signal, !companyChanged && revision > 0);
    return () => controller.abort();
  }, [loadReceiptsData, company?._id, revision]);

  const handleValidateDraft = async (op) => {
    if (validatingId) return;
    try {
      setValidatingId(op._id);
      await api.post(`/inventory/operations/${op._id}/validate`);
      toast.success(
        `Receipt ${op.receiptNumber || `#${op._id.slice(-6).toUpperCase()}`} validated and added to stock.`
      );
      loadReceiptsData();
    } catch (err) {
      toast.error(parseApiError(err, { fallback: 'Failed to validate receipt.' }).message);
    } finally {
      setValidatingId(null);
    }
  };

  const summary = useMemo(() => {
    const total = receipts.length;
    let drafts = 0;
    let validated = 0;
    let poReceipts = 0;
    let directReceipts = 0;
    for (const r of receipts) {
      if (r.status === 'DRAFT') drafts += 1;
      if (r.status === 'VALIDATED') validated += 1;
      if (r.purchaseOrder) poReceipts += 1;
      else directReceipts += 1;
    }
    return { total, drafts, validated, poReceipts, directReceipts };
  }, [receipts]);

  const filtered = useMemo(() => {
    return receipts.filter((op) => {
      if (filters.status !== 'ALL' && op.status !== filters.status) return false;
      if (filters.receiptType === 'PO' && !op.purchaseOrder) return false;
      if (filters.receiptType === 'DIRECT' && op.purchaseOrder) return false;

      const supId = op.supplier?._id || op.purchaseOrder?.supplier?._id || '';
      if (filters.supplier && supId !== filters.supplier) return false;

      const whId = op.destinationWarehouse?._id || op.destinationWarehouse || '';
      if (filters.warehouse && whId !== filters.warehouse) return false;

      const d = new Date(op.receiptDate || op.createdAt);
      if (filters.startDate && d < new Date(filters.startDate)) return false;
      if (filters.endDate) {
        const end = new Date(filters.endDate);
        end.setHours(23, 59, 59, 999);
        if (d > end) return false;
      }

      const q = filters.search.trim().toLowerCase();
      if (!q) return true;
      const supName = op.supplier?.name || op.purchaseOrder?.supplier?.name || '';
      return (
        op.receiptNumber?.toLowerCase().includes(q) ||
        op._id.toLowerCase().includes(q) ||
        op.purchaseOrder?.poNumber?.toLowerCase().includes(q) ||
        op.supplierReference?.toLowerCase().includes(q) ||
        supName.toLowerCase().includes(q) ||
        op.destinationWarehouse?.name?.toLowerCase().includes(q) ||
        op.items?.some(
          (i) => i.product?.name?.toLowerCase().includes(q) || i.product?.sku?.toLowerCase().includes(q)
        )
      );
    });
  }, [receipts, filters]);

  const getReceiptValue = (op) =>
    (op.items || []).reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unitCost) || 0), 0);

  const clearFilters = () =>
    setFilters({
      search: '',
      receiptType: 'ALL',
      status: 'ALL',
      supplier: '',
      warehouse: '',
      startDate: '',
      endDate: '',
    });

  return (
    <div className="max-w-7xl mx-auto space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-2xl">
            <ArrowDownToLine size={24} />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-espresso-950 tracking-tight">
              Goods Receipts
            </h1>
            <p className="text-xs sm:text-sm text-espresso-500 mt-0.5">
              Record and verify incoming goods and update warehouse inventory.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => loadReceiptsData()}
            className="h-10 px-3.5 bg-[#FFFDF9] hover:bg-espresso-100 border border-espresso-200 text-espresso-700 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>
          <Link
            to="/receipts/new?mode=po"
            className="h-10 px-3.5 bg-[#FFFDF9] hover:bg-espresso-100 border border-espresso-200 text-espresso-800 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
          >
            <ClipboardList size={15} /> Receive Against PO
          </Link>
          <Link
            to="/receipts/new?mode=direct"
            className="h-10 px-4 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shadow-terracotta"
          >
            <Plus size={15} /> Direct Goods Receipt
          </Link>
        </div>
      </div>

      {/* 5 Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-espresso-200/80 shadow-editorial">
          <span className="text-[11px] font-bold uppercase tracking-wider text-espresso-500">
            Total Receipts
          </span>
          <div className="text-2xl font-extrabold text-espresso-950 mt-1">{summary.total}</div>
        </div>
        <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-espresso-200/80 shadow-editorial">
          <span className="text-[11px] font-bold uppercase tracking-wider text-espresso-500">
            Draft Receipts
          </span>
          <div className="text-2xl font-extrabold text-amber-700 mt-1">{summary.drafts}</div>
        </div>
        <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-espresso-200/80 shadow-editorial">
          <span className="text-[11px] font-bold uppercase tracking-wider text-espresso-500">
            Validated Receipts
          </span>
          <div className="text-2xl font-extrabold text-emerald-700 mt-1">{summary.validated}</div>
        </div>
        <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-espresso-200/80 shadow-editorial">
          <span className="text-[11px] font-bold uppercase tracking-wider text-espresso-500">
            Purchase Order Receipts
          </span>
          <div className="text-2xl font-extrabold text-indigo-700 mt-1">{summary.poReceipts}</div>
        </div>
        <div className="col-span-2 lg:col-span-1 bg-[#FFFDF9] p-4 rounded-2xl border border-espresso-200/80 shadow-editorial">
          <span className="text-[11px] font-bold uppercase tracking-wider text-espresso-500">
            Direct Receipts
          </span>
          <div className="text-2xl font-extrabold text-espresso-900 mt-1">
            {summary.directReceipts}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-espresso-200 shadow-editorial grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
        <div className="relative lg:col-span-2">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-espresso-400" />
          <input
            type="text"
            placeholder="Search Receipt#, PO#, reference, SKU..."
            value={filters.search}
            onChange={(e) => setFilters((p) => ({ ...p, search: e.target.value }))}
            className="w-full h-9 pl-8 pr-3 bg-white border border-espresso-200 rounded-xl"
          />
        </div>

        <select
          aria-label="Filter by receipt type"
          value={filters.receiptType}
          onChange={(e) => setFilters((p) => ({ ...p, receiptType: e.target.value }))}
          className="h-9 px-2.5 bg-white border border-espresso-200 rounded-xl"
        >
          <option value="ALL">All Types</option>
          <option value="PO">Purchase Order</option>
          <option value="DIRECT">Direct Receipt</option>
        </select>

        <select
          aria-label="Filter by supplier"
          value={filters.supplier}
          onChange={(e) => setFilters((p) => ({ ...p, supplier: e.target.value }))}
          className="h-9 px-2.5 bg-white border border-espresso-200 rounded-xl"
        >
          <option value="">All Suppliers</option>
          {suppliers.map((s) => (
            <option key={s._id} value={s._id}>
              {s.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by warehouse"
          value={filters.warehouse}
          onChange={(e) => setFilters((p) => ({ ...p, warehouse: e.target.value }))}
          className="h-9 px-2.5 bg-white border border-espresso-200 rounded-xl"
        >
          <option value="">All Warehouses</option>
          {warehouses.map((w) => (
            <option key={w._id} value={w._id}>
              {w.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by status"
          value={filters.status}
          onChange={(e) => setFilters((p) => ({ ...p, status: e.target.value }))}
          className="h-9 px-2.5 bg-white border border-espresso-200 rounded-xl"
        >
          <option value="ALL">All Statuses</option>
          <option value="DRAFT">Draft</option>
          <option value="VALIDATED">Validated</option>
        </select>

        <div className="lg:col-span-6 flex flex-wrap items-center gap-2 pt-1">
          <span className="text-[11px] font-bold text-espresso-500">Date Range:</span>
          <input
            type="date"
            aria-label="From date"
            value={filters.startDate}
            onChange={(e) => setFilters((p) => ({ ...p, startDate: e.target.value }))}
            className="h-8 px-2.5 bg-white border border-espresso-200 rounded-lg text-xs"
          />
          <span className="text-espresso-400">to</span>
          <input
            type="date"
            aria-label="To date"
            value={filters.endDate}
            onChange={(e) => setFilters((p) => ({ ...p, endDate: e.target.value }))}
            className="h-8 px-2.5 bg-white border border-espresso-200 rounded-lg text-xs"
          />
          {(filters.search ||
            filters.receiptType !== 'ALL' ||
            filters.status !== 'ALL' ||
            filters.supplier ||
            filters.warehouse ||
            filters.startDate ||
            filters.endDate) && (
            <button
              type="button"
              onClick={clearFilters}
              className="h-8 px-3 rounded-lg border border-espresso-200 text-xs font-bold text-espresso-600 hover:bg-espresso-50"
            >
              Clear Filters
            </button>
          )}
        </div>
      </div>

      {/* Table / Error */}
      {loadError ? (
        <LoadErrorState
          title="Could Not Load Goods Receipts"
          message={loadError.message}
          requestId={loadError.requestId}
          onRetry={() => loadReceiptsData()}
        />
      ) : loading ? (
        <div className="bg-white rounded-2xl border border-espresso-200 p-8 text-center text-xs text-espresso-400">
          Loading goods receipts...
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-[#FFFDF9] rounded-2xl border border-dashed border-espresso-300 p-12 text-center space-y-2">
          <ArrowDownToLine className="w-9 h-9 text-espresso-400 mx-auto" />
          <p className="text-sm font-bold text-espresso-900">No goods receipts found</p>
          <p className="text-xs text-espresso-500">
            Receive against a Purchase Order or record a Direct Goods Receipt to add stock.
          </p>
        </div>
      ) : (
        <div className="bg-[#FFFDF9] rounded-2xl border border-espresso-200 shadow-editorial overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-espresso-50/80 text-espresso-500 uppercase font-extrabold text-[11px] border-b border-espresso-100">
                <tr>
                  <th className="px-4 py-3.5">Receipt #</th>
                  <th className="px-4 py-3.5">Type</th>
                  <th className="px-4 py-3.5">PO Number</th>
                  <th className="px-4 py-3.5">Supplier</th>
                  <th className="px-4 py-3.5">Warehouse</th>
                  <th className="px-4 py-3.5">Receipt Date</th>
                  <th className="px-4 py-3.5 text-right">Received Value</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-4 py-3.5">Created By</th>
                  <th className="px-4 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-espresso-100">
                {filtered.map((op) => {
                  const recCode = op.receiptNumber || `GRN-${op._id.slice(-6).toUpperCase()}`;
                  const supName = op.supplier?.name || op.purchaseOrder?.supplier?.name || '—';
                  const recVal = getReceiptValue(op);
                  return (
                    <tr key={op._id} className="hover:bg-cream/50 transition-colors">
                      <td className="px-4 py-3.5 font-mono font-bold text-espresso-950 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setDetailReceipt(op)}
                          className="hover:text-brand-700"
                        >
                          {recCode}
                        </button>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {op.purchaseOrder ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                            PO Receipt
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-espresso-100 text-espresso-700 border border-espresso-200">
                            Direct Receipt
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 font-mono whitespace-nowrap">
                        {op.purchaseOrder ? (
                          <Link
                            to={`/purchase-orders?highlight=${op.purchaseOrder._id}`}
                            className="font-bold text-brand-700 hover:underline"
                          >
                            {op.purchaseOrder.poNumber}
                          </Link>
                        ) : (
                          <span className="text-espresso-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 font-medium text-espresso-800">{supName}</td>
                      <td className="px-4 py-3.5 text-espresso-700 whitespace-nowrap">
                        {op.destinationWarehouse?.name || '—'}
                      </td>
                      <td className="px-4 py-3.5 text-espresso-600 whitespace-nowrap">
                        {new Date(op.receiptDate || op.createdAt).toLocaleDateString('en-IN')}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-bold text-espresso-950 whitespace-nowrap">
                        ₹{recVal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {op.status === 'VALIDATED' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3" /> Validated
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-50 text-amber-800 border border-amber-200">
                            <Clock className="w-3 h-3" /> Draft
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-espresso-600 whitespace-nowrap">
                        {op.createdBy?.name || 'System'}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap text-right space-x-1.5">
                        <button
                          type="button"
                          onClick={() => setDetailReceipt(op)}
                          className="h-8 px-2.5 rounded-lg border border-espresso-200 bg-white hover:bg-espresso-50 text-[11px] font-bold text-espresso-700 inline-flex items-center gap-1"
                        >
                          <Eye className="w-3.5 h-3.5" /> View
                        </button>

                        {op.status === 'DRAFT' && (canEditDraft || canCreateReceipt) && (
                          <>
                            {canEditDraft && (
                              <button
                                type="button"
                                onClick={() => navigate(`/receipts/${op._id}/edit`)}
                                className="h-8 px-2.5 rounded-lg border border-espresso-200 bg-white hover:bg-espresso-50 text-[11px] font-bold text-espresso-700 inline-flex items-center gap-1"
                              >
                                <Edit3 className="w-3.5 h-3.5" /> Edit Draft
                              </button>
                            )}
                            {canCreateReceipt && (
                              <button
                                type="button"
                                disabled={validatingId === op._id}
                                onClick={() => handleValidateDraft(op)}
                                className="h-8 px-3 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-[11px] font-bold disabled:opacity-50"
                              >
                                {validatingId === op._id ? 'Validating...' : 'Validate'}
                              </button>
                            )}
                          </>
                        )}

                        {op.destinationWarehouse?._id && canViewLedger && (
                          <Link
                            to={`/ledger?warehouse=${op.destinationWarehouse._id}`}
                            title="View Stock Ledger"
                            className="h-8 px-2.5 rounded-lg border border-espresso-200 bg-white hover:bg-espresso-50 text-[11px] font-bold text-espresso-700 inline-flex items-center gap-1"
                          >
                            <BookOpen className="w-3.5 h-3.5" /> Ledger
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Receipt Details Modal */}
      {detailReceipt && (
        <div
          className="fixed inset-0 z-50 bg-espresso-950/70 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#FFFDF9] rounded-3xl border border-espresso-200 shadow-editorial-lg max-w-2xl w-full overflow-hidden">
            <div className="px-6 py-4 bg-espresso-950 text-white flex items-center justify-between border-b border-espresso-800">
              <div>
                <h3 className="text-sm font-extrabold font-mono text-white">
                  {detailReceipt.receiptNumber || `GRN-${detailReceipt._id.slice(-6).toUpperCase()}`} — Goods Receipt
                </h3>
                <p className="text-xs text-espresso-300">
                  {detailReceipt.purchaseOrder
                    ? `Linked PO: ${detailReceipt.purchaseOrder.poNumber}`
                    : 'Direct Goods Receipt'}{' '}
                  • Status: {detailReceipt.status}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close receipt details"
                onClick={() => setDetailReceipt(null)}
                className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
              >
                <X className="w-4 h-4 text-white" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs max-h-[75vh] overflow-y-auto">
              <div className="grid grid-cols-2 gap-3 bg-white p-4 rounded-2xl border border-espresso-200">
                <div>
                  <span className="text-espresso-400 block">Supplier</span>
                  <strong className="text-espresso-950">
                    {detailReceipt.supplier?.name || detailReceipt.purchaseOrder?.supplier?.name || '—'}
                  </strong>
                </div>
                <div>
                  <span className="text-espresso-400 block">Destination Warehouse</span>
                  <strong className="text-espresso-950">
                    {detailReceipt.destinationWarehouse?.name || '—'}
                  </strong>
                </div>
                <div>
                  <span className="text-espresso-400 block">Supplier Reference</span>
                  <strong className="text-espresso-950">
                    {detailReceipt.supplierReference || '—'}
                  </strong>
                </div>
                <div>
                  <span className="text-espresso-400 block">Receipt Date</span>
                  <strong className="text-espresso-950">
                    {new Date(detailReceipt.receiptDate || detailReceipt.createdAt).toLocaleDateString('en-IN')}
                  </strong>
                </div>
              </div>

              {detailReceipt.notes && (
                <div className="p-3 rounded-xl bg-espresso-50 border border-espresso-200 text-espresso-700">
                  <strong>Notes:</strong> {detailReceipt.notes}
                </div>
              )}

              <div className="bg-white rounded-2xl border border-espresso-200 overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-espresso-50 text-[10px] font-bold uppercase text-espresso-500">
                    <tr>
                      <th className="px-4 py-2.5">Product</th>
                      <th className="px-4 py-2.5 text-right">Qty</th>
                      <th className="px-4 py-2.5 text-right">Unit Cost</th>
                      <th className="px-4 py-2.5 text-right">Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-espresso-100">
                    {(detailReceipt.items || []).map((line, i) => (
                      <tr key={i}>
                        <td className="px-4 py-2.5">
                          <span className="font-bold text-espresso-900">
                            {line.product?.name || 'Product'}
                          </span>
                          <span className="ml-1.5 font-mono text-[11px] text-espresso-500">
                            ({line.product?.sku})
                          </span>
                          {line.serialNumbers?.length > 0 && (
                            <div className="text-[10px] font-mono text-espresso-500 mt-0.5">
                              Serials: {line.serialNumbers.join(', ')}
                            </div>
                          )}
                          {line.lotAllocations?.length > 0 && (
                            <div className="text-[10px] font-mono text-espresso-500 mt-0.5">
                              Lots: {line.lotAllocations.map((l) => `${l.lotNumber} (${l.quantity})`).join(', ')}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold">
                          {line.quantity} {line.product?.unitOfMeasure || ''}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono">
                          ₹{Number(line.unitCost || 0).toLocaleString('en-IN')}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold">
                          ₹{((Number(line.quantity) || 0) * (Number(line.unitCost) || 0)).toLocaleString('en-IN')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
