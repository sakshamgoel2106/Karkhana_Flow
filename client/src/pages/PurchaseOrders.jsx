import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ClipboardList, Plus, Search, RefreshCw, X } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { parseApiError } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import LoadErrorState from '../components/LoadErrorState';
import PurchaseOrderFormModal from '../components/purchase/PurchaseOrderFormModal';
import PurchaseOrderTable from '../components/purchase/PurchaseOrderTable';
import PurchaseOrderDetailsModal from '../components/purchase/PurchaseOrderDetailsModal';

export default function PurchaseOrders() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, role } = useAuth();
  const isCompanyAdmin =
    role === 'COMPANY_ADMIN' ||
    role === 'ADMIN' ||
    user?.role === 'COMPANY_ADMIN' ||
    user?.role === 'ADMIN';
  const isManager = role === 'MANAGER' || user?.role === 'MANAGER' || isCompanyAdmin;

  const [orders, setOrders] = useState([]);
  const [activeSuppliers, setActiveSuppliers] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [statusFilter, setStatusFilter] = useState('ALL');
  const [supplierFilterId, setSupplierFilterId] = useState(() => searchParams.get('supplier') || '');
  const [search, setSearch] = useState('');

  const [poModalState, setPoModalState] = useState({
    open: false,
    editingPo: null,
    prefillSupplierId: '',
  });
  const [detailPo, setDetailPo] = useState(null);

  const loadAll = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const [poRes, supRes, whRes, prodRes] = await Promise.all([
        api.get('/purchase-orders'),
        api.get('/suppliers?activeOnly=true'),
        api.get('/warehouses?activeOnly=true'),
        api.get('/products'),
      ]);
      setOrders(poRes.data || []);
      setActiveSuppliers(supRes.data || []);
      setWarehouses(whRes.data || []);
      setProducts(prodRes.data || []);
    } catch (err) {
      setLoadError(parseApiError(err, { fallback: 'Could not load purchase orders.' }));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Handle contextual links: /purchase-orders?createForSupplier=... or ?highlight=...
  useEffect(() => {
    const createSup = searchParams.get('createForSupplier');
    const highlightId = searchParams.get('highlight');
    const supFilter = searchParams.get('supplier');

    if (supFilter) {
      setSupplierFilterId(supFilter);
    }

    if (createSup && !loading) {
      setPoModalState({ open: true, editingPo: null, prefillSupplierId: createSup });
      const next = new URLSearchParams(searchParams);
      next.delete('createForSupplier');
      setSearchParams(next, { replace: true });
    }

    if (highlightId && !loading) {
      api
        .get(`/purchase-orders/${highlightId}`)
        .then((res) => setDetailPo(res.data))
        .catch(() => {});
      const next = new URLSearchParams(searchParams);
      next.delete('highlight');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, loading, setSearchParams]);

  const handleApprovePo = async (po) => {
    try {
      await api.put(`/purchase-orders/${po._id}/approve`);
      toast.success(`PO ${po.poNumber} approved for receiving`);
      loadAll();
    } catch (err) {
      toast.error(parseApiError(err, { fallback: 'Failed to approve PO.' }).message);
    }
  };

  const handleCancelPo = async (po) => {
    const msg =
      po.status === 'PARTIALLY_RECEIVED'
        ? `Cancel the remaining ${po.summary?.totalOutstanding || 0} unreceived units on PO ${po.poNumber}? Already received stock stays intact.`
        : `Cancel PO ${po.poNumber}?`;
    const reason = window.prompt(
      msg,
      po.status === 'PARTIALLY_RECEIVED' ? 'Short-closed remaining quantity' : ''
    );
    if (reason === null) return;
    try {
      await api.put(`/purchase-orders/${po._id}/cancel`, { reason });
      toast.success(`PO ${po.poNumber} cancelled`);
      loadAll();
    } catch (err) {
      toast.error(parseApiError(err, { fallback: 'Failed to cancel PO.' }).message);
    }
  };

  const handleViewDetails = async (po) => {
    try {
      const res = await api.get(`/purchase-orders/${po._id}`);
      setDetailPo(res.data);
    } catch (err) {
      toast.error(parseApiError(err, { fallback: 'Failed to load PO details.' }).message);
    }
  };

  const handleReceiveGoods = (po) => {
    navigate(`/receipts/new?purchaseOrderId=${po._id}`);
  };

  // Real KPI summary cards (excluding cancelled orders from active total ordered value)
  const kpi = useMemo(() => {
    let pending = 0;
    let partial = 0;
    let completed = 0;
    let activeOrderedValue = 0;
    for (const po of orders) {
      if (po.status === 'DRAFT' || po.status === 'APPROVED') pending += 1;
      if (po.status === 'PARTIALLY_RECEIVED') partial += 1;
      if (po.status === 'COMPLETED') completed += 1;
      if (po.status !== 'CANCELLED') {
        activeOrderedValue += (po.items || []).reduce(
          (s, l) => s + (Number(l.orderedQuantity) || 0) * (Number(l.unitCost) || 0),
          0
        );
      }
    }
    return {
      total: orders.length,
      pending,
      partial,
      completed,
      activeOrderedValue,
    };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    return orders.filter((po) => {
      if (statusFilter !== 'ALL' && po.status !== statusFilter) return false;
      if (supplierFilterId && (po.supplier?._id || po.supplier) !== supplierFilterId) return false;
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return (
        po.poNumber?.toLowerCase().includes(q) ||
        po.supplier?.name?.toLowerCase().includes(q) ||
        po.supplier?.code?.toLowerCase().includes(q) ||
        po.destinationWarehouse?.name?.toLowerCase().includes(q) ||
        po.items?.some(
          (it) =>
            it.product?.name?.toLowerCase().includes(q) ||
            it.product?.sku?.toLowerCase().includes(q)
        )
      );
    });
  }, [orders, statusFilter, supplierFilterId, search]);

  const clearFilters = () => {
    setStatusFilter('ALL');
    setSupplierFilterId('');
    setSearch('');
    setSearchParams({});
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-brand-50 text-brand-600 border border-brand-200 rounded-2xl">
            <ClipboardList size={24} />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-espresso-950 tracking-tight">
              Purchase Orders
            </h1>
            <p className="text-xs sm:text-sm text-espresso-500 mt-0.5">
              Create, manage and track purchase orders from suppliers.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadAll}
            className="h-10 px-3.5 bg-[#FFFDF9] hover:bg-espresso-100 border border-espresso-200 text-espresso-700 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>
          {isManager && (
            <button
              type="button"
              onClick={() =>
                setPoModalState({ open: true, editingPo: null, prefillSupplierId: '' })
              }
              className="h-10 px-4 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shadow-terracotta"
            >
              <Plus size={15} /> Create Purchase Order
            </button>
          )}
        </div>
      </div>

      {/* Real PO KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="bg-[#FFFDF9] rounded-2xl border border-espresso-200/80 shadow-editorial p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-espresso-500">
            Total Purchase Orders
          </span>
          <div className="text-2xl font-extrabold text-espresso-950 mt-1">{kpi.total}</div>
        </div>
        <div className="bg-[#FFFDF9] rounded-2xl border border-espresso-200/80 shadow-editorial p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-espresso-500">
            Pending Orders
          </span>
          <div className="text-2xl font-extrabold text-indigo-700 mt-1">{kpi.pending}</div>
        </div>
        <div className="bg-[#FFFDF9] rounded-2xl border border-espresso-200/80 shadow-editorial p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-espresso-500">
            Partially Received
          </span>
          <div className="text-2xl font-extrabold text-amber-700 mt-1">{kpi.partial}</div>
        </div>
        <div className="bg-[#FFFDF9] rounded-2xl border border-espresso-200/80 shadow-editorial p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-espresso-500">
            Completed Orders
          </span>
          <div className="text-2xl font-extrabold text-emerald-700 mt-1">{kpi.completed}</div>
        </div>
        <div className="col-span-2 lg:col-span-1 bg-[#FFFDF9] rounded-2xl border border-espresso-200/80 shadow-editorial p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-espresso-500">
            Total Ordered Value
          </span>
          <div className="text-xl font-extrabold text-espresso-950 mt-1">
            ₹{kpi.activeOrderedValue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
          <div className="text-[10px] text-espresso-400">Excludes cancelled POs</div>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {['ALL', 'DRAFT', 'APPROVED', 'PARTIALLY_RECEIVED', 'COMPLETED', 'CANCELLED'].map(
            (st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                  statusFilter === st
                    ? 'bg-brand-600 text-white shadow-2xs'
                    : 'bg-[#FFFDF9] border border-espresso-200 text-espresso-600 hover:bg-espresso-100'
                }`}
              >
                {st === 'ALL' ? 'All Orders' : st.replace('_', ' ')}
              </button>
            )
          )}
        </div>

        <div className="flex items-center gap-2">
          {supplierFilterId && (
            <button
              type="button"
              onClick={() => {
                setSupplierFilterId('');
                setSearchParams({});
              }}
              className="h-9 px-3 rounded-xl bg-brand-50 border border-brand-200 text-brand-700 text-xs font-bold inline-flex items-center gap-1 shrink-0"
            >
              Supplier filter <X className="w-3 h-3" />
            </button>
          )}
          <div className="relative w-full sm:w-72">
            <Search size={15} className="absolute left-3 top-2.5 text-espresso-400" />
            <input
              type="text"
              placeholder="Search PO#, supplier, warehouse, SKU..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full h-9 pl-9 pr-3 text-xs bg-[#FFFDF9] border border-espresso-200 rounded-xl text-espresso-900 focus:outline-none focus:border-brand-600"
            />
          </div>
        </div>
      </div>

      {/* Main Orders Table */}
      {loadError ? (
        <LoadErrorState
          title="Could Not Load Purchase Orders"
          message={loadError.message}
          requestId={loadError.requestId}
          onRetry={loadAll}
        />
      ) : (
        <PurchaseOrderTable
          orders={filteredOrders}
          loading={loading}
          isManager={isManager}
          hasFilters={Boolean(search || statusFilter !== 'ALL' || supplierFilterId)}
          onClearFilters={clearFilters}
          onCreateNew={() =>
            setPoModalState({ open: true, editingPo: null, prefillSupplierId: '' })
          }
          onViewDetails={handleViewDetails}
          onEditPo={(po) =>
            setPoModalState({ open: true, editingPo: po, prefillSupplierId: '' })
          }
          onApprovePo={handleApprovePo}
          onReceiveGoods={handleReceiveGoods}
          onCancelPo={handleCancelPo}
        />
      )}

      <PurchaseOrderFormModal
        isOpen={poModalState.open}
        editingPo={poModalState.editingPo}
        prefillSupplierId={poModalState.prefillSupplierId}
        activeSuppliers={activeSuppliers}
        warehouses={warehouses}
        products={products}
        canCreateSupplier={isManager}
        onSupplierCreated={(saved) => {
          if (saved?.status === 'ACTIVE') {
            setActiveSuppliers((prev) => [saved, ...prev.filter((s) => s._id !== saved._id)]);
          }
        }}
        onSaved={loadAll}
        onClose={() => setPoModalState({ open: false, editingPo: null, prefillSupplierId: '' })}
      />

      <PurchaseOrderDetailsModal
        po={detailPo}
        onClose={() => setDetailPo(null)}
        onReceiveGoods={handleReceiveGoods}
      />
    </div>
  );
}
