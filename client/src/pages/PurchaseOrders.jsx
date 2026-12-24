import React, { useState, useEffect } from 'react';
import {
  ClipboardList,
  Truck,
  Plus,
  CheckCircle2,
  XCircle,
  Clock,
  Package,
  Building2,
  Trash2,
  X,
  ArrowDownToLine,
  Ban,
  BookOpen,
  Search,
  RefreshCw,
} from 'lucide-react';
import api from '../lib/api';
import { useAuth } from '../context/AuthContext';
import toast from 'react-hot-toast';

const PO_STATUS_BADGE = {
  DRAFT: 'bg-slate-100 text-slate-700 border-slate-200',
  APPROVED: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  PARTIALLY_RECEIVED: 'bg-amber-50 text-amber-800 border-amber-200',
  COMPLETED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  CANCELLED: 'bg-rose-50 text-rose-700 border-rose-200',
};

const PurchaseOrders = ({ defaultTab = 'orders' }) => {
  const { user, role } = useAuth();
  const isCompanyAdmin = role === 'COMPANY_ADMIN' || role === 'ADMIN' || user?.role === 'COMPANY_ADMIN' || user?.role === 'ADMIN';
  const isManager = role === 'MANAGER' || user?.role === 'MANAGER' || isCompanyAdmin;

  const [activeTab, setActiveTab] = useState(defaultTab);
  useEffect(() => {
    setActiveTab(defaultTab);
  }, [defaultTab]);
  const [orders, setOrders] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  // Create PO Modal
  const [poModalOpen, setPoModalOpen] = useState(false);
  const [poSubmitting, setPoSubmitting] = useState(false);
  const [poForm, setPoForm] = useState({
    supplier: '',
    destinationWarehouse: '',
    expectedDeliveryDate: '',
    notes: '',
    items: [{ product: '', orderedQuantity: 1, unitCost: 0 }],
  });

  // Create / Edit Supplier Modal
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [supplierSubmitting, setSupplierSubmitting] = useState(false);
  const [supplierForm, setSupplierForm] = useState({
    name: '',
    code: '',
    contactPerson: '',
    phone: '',
    email: '',
    gstin: '',
    address: '',
    paymentTermsDays: 30,
  });

  // Receive Against PO Modal
  const [receiveModalPo, setReceiveModalPo] = useState(null);
  const [receiveLines, setReceiveLines] = useState([]);
  const [receiveSubmitting, setReceiveSubmitting] = useState(false);

  // PO Detail & Linked Stock Ledger Drawer/Modal
  const [detailPo, setDetailPo] = useState(null);

  const loadAll = async () => {
    try {
      setLoading(true);
      const [poRes, supRes, whRes, prodRes] = await Promise.all([
        api.get('/purchase-orders'),
        api.get('/suppliers'),
        api.get('/warehouses'),
        api.get('/products'),
      ]);
      setOrders(poRes.data || []);
      setSuppliers(supRes.data || []);
      setWarehouses(whRes.data || []);
      setProducts(prodRes.data || []);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to load procurement data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleCreateSupplier = async (e) => {
    e.preventDefault();
    try {
      setSupplierSubmitting(true);
      const res = await api.post('/suppliers', supplierForm);
      toast.success(`Supplier "${res.data.name}" added`);
      setSuppliers((prev) => [res.data, ...prev]);
      setPoForm((prev) => ({ ...prev, supplier: prev.supplier || res.data._id }));
      setSupplierModalOpen(false);
      setSupplierForm({ name: '', code: '', contactPerson: '', phone: '', email: '', gstin: '', address: '', paymentTermsDays: 30 });
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to create supplier');
    } finally {
      setSupplierSubmitting(false);
    }
  };

  const handleToggleSupplierArchive = async (sup) => {
    const nextStatus = sup.status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE';
    try {
      const res = await api.put(`/suppliers/${sup._id}`, { status: nextStatus });
      setSuppliers((prev) => prev.map((s) => (s._id === sup._id ? res.data : s)));
      toast.success(`Supplier ${nextStatus === 'ARCHIVED' ? 'archived' : 'reactivated'}`);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to update supplier');
    }
  };

  const handleCreatePo = async (e) => {
    e.preventDefault();
    try {
      setPoSubmitting(true);
      await api.post('/purchase-orders', poForm);
      toast.success('Purchase Order created in DRAFT state');
      setPoModalOpen(false);
      setPoForm({
        supplier: '',
        destinationWarehouse: '',
        expectedDeliveryDate: '',
        notes: '',
        items: [{ product: '', orderedQuantity: 1, unitCost: 0 }],
      });
      loadAll();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to create purchase order');
    } finally {
      setPoSubmitting(false);
    }
  };

  const handleApprovePo = async (po) => {
    try {
      await api.put(`/purchase-orders/${po._id}/approve`);
      toast.success(`PO ${po.poNumber} approved for receiving`);
      loadAll();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to approve PO');
    }
  };

  const handleCancelPo = async (po) => {
    const msg =
      po.status === 'PARTIALLY_RECEIVED'
        ? `Cancel the remaining ${po.summary?.totalOutstanding || 0} unreceived units on PO ${po.poNumber}? Already received stock stays intact.`
        : `Cancel PO ${po.poNumber}?`;
    const reason = window.prompt(msg, po.status === 'PARTIALLY_RECEIVED' ? 'Short-closed remaining quantity' : '');
    if (reason === null) return;
    try {
      await api.put(`/purchase-orders/${po._id}/cancel`, { reason });
      toast.success(`PO ${po.poNumber} cancelled`);
      loadAll();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to cancel PO');
    }
  };

  const openReceiveModal = (po) => {
    setReceiveModalPo(po);
    setReceiveLines(
      (po.items || [])
        .filter((l) => l.outstandingQuantity > 0)
        .map((line) => {
          const trackingMode = line.product?.trackingMode || 'QUANTITY';
          return {
            purchaseOrderItemId: line._id,
            productId: line.product?._id,
            name: line.product?.name || 'Product',
            sku: line.product?.sku || '',
            trackingMode,
            outstandingQuantity: line.outstandingQuantity,
            quantity: line.outstandingQuantity,
            unitCost: line.unitCost || 0,
            serialText: '',
            lotNumber: '',
            expiryDate: '',
          };
        })
    );
  };

  const handleSubmitReceive = async (e) => {
    e.preventDefault();
    if (!receiveModalPo) return;
    const payloadItems = [];
    for (const line of receiveLines) {
      const qty = Number(line.quantity) || 0;
      if (qty <= 0) continue;
      if (qty > line.outstandingQuantity) {
        toast.error(`Cannot receive more than ${line.outstandingQuantity} outstanding for ${line.name}`);
        return;
      }
      const entry = {
        purchaseOrderItemId: line.purchaseOrderItemId,
        product: line.productId,
        quantity: qty,
        unitCost: Number(line.unitCost || 0),
      };
      if (line.trackingMode === 'SERIAL') {
        entry.serialNumbers = line.serialText
          .split(/[\n,]+/)
          .map((s) => s.trim())
          .filter(Boolean);
      } else if (line.trackingMode === 'LOT_BATCH') {
        entry.lotNumber = line.lotNumber.trim();
        entry.expiryDate = line.expiryDate;
      }
      payloadItems.push(entry);
    }
    if (payloadItems.length === 0) {
      toast.error('Enter at least one positive quantity to receive');
      return;
    }

    try {
      setReceiveSubmitting(true);
      const res = await api.post(`/purchase-orders/${receiveModalPo._id}/receive`, {
        items: payloadItems,
        idempotencyKey: `${receiveModalPo._id}-${Date.now()}`,
      });
      toast.success(res.data?.message || 'Stock received against PO');
      setReceiveModalPo(null);
      loadAll();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to post PO receipt');
    } finally {
      setReceiveSubmitting(false);
    }
  };

  const openPoDetail = async (po) => {
    try {
      const res = await api.get(`/purchase-orders/${po._id}`);
      setDetailPo(res.data);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to load PO ledger link');
    }
  };

  const filteredOrders = orders.filter((po) => {
    if (statusFilter !== 'ALL' && po.status !== statusFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      po.poNumber?.toLowerCase().includes(q) ||
      po.supplier?.name?.toLowerCase().includes(q) ||
      po.destinationWarehouse?.name?.toLowerCase().includes(q) ||
      po.items?.some((it) => it.product?.name?.toLowerCase().includes(q) || it.product?.sku?.toLowerCase().includes(q))
    );
  });

  const activeSuppliers = suppliers.filter((s) => s.status === 'ACTIVE');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-brand-50 text-brand-600 border border-brand-200 rounded-2xl">
            <ClipboardList size={24} />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-espresso-900 tracking-tight">
              Suppliers & Purchase Orders
            </h1>
            <p className="text-xs sm:text-sm text-espresso-500 mt-0.5">
              Approve vendor orders, post partial/full receipts into warehouse stock & ledger, or cancel remaining quantities.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadAll}
            className="p-2 px-3 bg-[#FFFDF9] hover:bg-espresso-100 border border-espresso-200 text-espresso-700 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-2xs"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
          {isManager && (
            <>
              <button
                type="button"
                onClick={() => setSupplierModalOpen(true)}
                className="px-3.5 py-2 bg-[#FFFDF9] hover:bg-espresso-100 border border-espresso-200 text-espresso-800 rounded-xl text-xs font-bold flex items-center gap-1.5"
              >
                <Building2 size={15} /> New Supplier
              </button>
              <button
                type="button"
                onClick={() => setPoModalOpen(true)}
                className="px-4 py-2 bg-brand-600 hover:bg-brand-700 text-cream rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-terracotta"
              >
                <Plus size={15} /> New Purchase Order
              </button>
            </>
          )}
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="inline-flex bg-espresso-200/70 p-1 rounded-2xl text-xs font-bold">
          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`px-4 py-2 rounded-xl transition-all ${
              activeTab === 'orders' ? 'bg-white text-brand-700 shadow-xs' : 'text-espresso-600 hover:text-espresso-900'
            }`}
          >
            Purchase Orders ({orders.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('suppliers')}
            className={`px-4 py-2 rounded-xl transition-all ${
              activeTab === 'suppliers' ? 'bg-white text-brand-700 shadow-xs' : 'text-espresso-600 hover:text-espresso-900'
            }`}
          >
            Suppliers ({suppliers.length})
          </button>
        </div>

        {activeTab === 'orders' && (
          <div className="relative w-full sm:w-72">
            <Search size={15} className="absolute left-3 top-2.5 text-espresso-400" />
            <input
              type="text"
              placeholder="Search PO#, supplier, warehouse, SKU..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-[#FFFDF9] border border-espresso-200 rounded-xl text-espresso-900 focus:outline-none focus:border-brand-600"
            />
          </div>
        )}
      </div>

      {activeTab === 'orders' && (
        <>
          <div className="flex flex-wrap gap-1.5">
            {['ALL', 'DRAFT', 'APPROVED', 'PARTIALLY_RECEIVED', 'COMPLETED', 'CANCELLED'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                  statusFilter === st ? 'bg-brand-600 text-cream shadow-2xs' : 'bg-[#FFFDF9] border border-espresso-200 text-espresso-600 hover:bg-espresso-100'
                }`}
              >
                {st === 'ALL' ? 'All Orders' : st.replace('_', ' ')}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="bg-[#FFFDF9] rounded-3xl border border-espresso-200 p-12 text-center text-xs text-espresso-400">Loading purchase orders...</div>
          ) : filteredOrders.length === 0 ? (
            <div className="bg-[#FFFDF9] rounded-3xl border border-espresso-200 p-12 text-center text-xs text-espresso-500">
              No purchase orders match the selected filter.
            </div>
          ) : (
            <div className="space-y-4">
              {filteredOrders.map((po) => (
                <div key={po._id} className="bg-[#FFFDF9] rounded-3xl border border-espresso-200 shadow-editorial p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="text-base font-black font-mono text-espresso-900">{po.poNumber}</span>
                        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold border ${PO_STATUS_BADGE[po.status] || ''}`}>
                          {po.status.replace('_', ' ')}
                        </span>
                      </div>
                      <div className="text-xs text-espresso-600 mt-1 flex flex-wrap gap-x-4 gap-y-1">
                        <span>Supplier: <b>{po.supplier?.name || '-'}</b></span>
                        <span>Warehouse: <b>{po.destinationWarehouse?.name || '-'}</b></span>
                        <span>
                          Received: <b>{po.summary?.totalReceived || 0}</b> / <b>{po.summary?.totalOrdered || 0}</b>
                          {po.summary?.totalCancelled > 0 && ` • Cancelled: ${po.summary.totalCancelled}`}
                          {` • Outstanding: `}
                          <b className={po.summary?.totalOutstanding > 0 ? 'text-amber-700' : 'text-emerald-700'}>
                            {po.summary?.totalOutstanding || 0}
                          </b>
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openPoDetail(po)}
                        className="px-3 py-1.5 rounded-xl bg-espresso-100 hover:bg-espresso-200 text-espresso-800 text-xs font-bold inline-flex items-center gap-1"
                      >
                        <BookOpen size={13} /> Ledger & Receipts ({po.linkedOperations?.length || 0})
                      </button>

                      {po.status === 'DRAFT' && isManager && (
                        <button
                          type="button"
                          onClick={() => handleApprovePo(po)}
                          className="px-3 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-cream text-xs font-bold inline-flex items-center gap-1 shadow-2xs"
                        >
                          <CheckCircle2 size={13} /> Approve PO
                        </button>
                      )}

                      {['APPROVED', 'PARTIALLY_RECEIVED'].includes(po.status) && (
                        <button
                          type="button"
                          onClick={() => openReceiveModal(po)}
                          className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1"
                        >
                          <ArrowDownToLine size={13} /> Receive Stock
                        </button>
                      )}

                      {['DRAFT', 'APPROVED', 'PARTIALLY_RECEIVED'].includes(po.status) && isManager && (
                        <button
                          type="button"
                          onClick={() => handleCancelPo(po)}
                          className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold inline-flex items-center gap-1"
                        >
                          <Ban size={13} /> {po.status === 'PARTIALLY_RECEIVED' ? 'Cancel Remaining' : 'Cancel PO'}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Line Items Progress */}
                  <div className="overflow-x-auto border border-slate-100 rounded-2xl">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-500 font-bold uppercase text-[10px]">
                        <tr>
                          <th className="px-4 py-2">Product & SKU</th>
                          <th className="px-4 py-2 text-right">Ordered</th>
                          <th className="px-4 py-2 text-right">Received</th>
                          <th className="px-4 py-2 text-right">Cancelled</th>
                          <th className="px-4 py-2 text-right">Outstanding</th>
                          <th className="px-4 py-2 text-right">Unit Cost (₹)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {po.items.map((line) => (
                          <tr key={line._id}>
                            <td className="px-4 py-2.5">
                              <span className="font-bold text-slate-900">{line.product?.name || 'Item'}</span>
                              <span className="ml-2 font-mono text-[11px] text-slate-500">({line.product?.sku})</span>
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono font-bold">{line.orderedQuantity}</td>
                            <td className="px-4 py-2.5 text-right font-mono font-bold text-emerald-700">{line.receivedQuantity}</td>
                            <td className="px-4 py-2.5 text-right font-mono text-rose-600">{line.cancelledQuantity || 0}</td>
                            <td className="px-4 py-2.5 text-right font-mono font-extrabold text-amber-700">{line.outstandingQuantity}</td>
                            <td className="px-4 py-2.5 text-right font-mono">₹{Number(line.unitCost || 0).toLocaleString('en-IN')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {activeTab === 'suppliers' && (
        <div className="bg-[#FFFDF9] rounded-3xl border border-espresso-200 shadow-editorial overflow-hidden">
          {suppliers.length === 0 ? (
            <div className="p-12 text-center text-xs text-slate-400">No suppliers registered yet for this company.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase font-extrabold text-[11px] border-b border-slate-100">
                  <tr>
                    <th className="px-5 py-3.5">Supplier</th>
                    <th className="px-5 py-3.5">Contact</th>
                    <th className="px-5 py-3.5">GSTIN</th>
                    <th className="px-5 py-3.5">Terms</th>
                    <th className="px-5 py-3.5">Status</th>
                    {isManager && <th className="px-5 py-3.5 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {suppliers.map((sup) => (
                    <tr key={sup._id} className="hover:bg-slate-50">
                      <td className="px-5 py-3.5">
                        <div className="font-bold text-slate-900">{sup.name}</div>
                        {sup.code && <div className="font-mono text-[11px] text-slate-400">{sup.code}</div>}
                      </td>
                      <td className="px-5 py-3.5 text-slate-600">
                        <div>{sup.contactPerson || '-'}</div>
                        <div className="text-[11px] text-slate-400">{[sup.phone, sup.email].filter(Boolean).join(' • ')}</div>
                      </td>
                      <td className="px-5 py-3.5 font-mono text-slate-700">{sup.gstin || '-'}</td>
                      <td className="px-5 py-3.5 text-slate-600">{sup.paymentTermsDays} days</td>
                      <td className="px-5 py-3.5">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          sup.status === 'ACTIVE' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}>
                          {sup.status}
                        </span>
                      </td>
                      {isManager && (
                        <td className="px-5 py-3.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleToggleSupplierArchive(sup)}
                            className="text-xs font-bold text-indigo-600 hover:underline"
                          >
                            {sup.status === 'ACTIVE' ? 'Archive' : 'Activate'}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modal: New Supplier */}
      {supplierModalOpen && (
        <div className="fixed inset-0 z-50 bg-espresso-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] rounded-3xl shadow-editorial-lg border border-espresso-200 w-full max-w-lg overflow-hidden">
            <div className="p-5 bg-gradient-to-r from-espresso-950 via-espresso-900 to-[#3D1D14] text-cream-50 flex items-center justify-between">
              <h3 className="text-sm font-extrabold">Add Company Supplier</h3>
              <button type="button" onClick={() => setSupplierModalOpen(false)}><X size={16} /></button>
            </div>
            <form onSubmit={handleCreateSupplier} className="p-6 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2 sm:col-span-1">
                  <label className="block font-bold text-slate-700 mb-1">Supplier Name *</label>
                  <input type="text" required value={supplierForm.name} onChange={(e) => setSupplierForm({ ...supplierForm, name: e.target.value })} className="w-full border border-slate-300 rounded-xl p-2" />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className="block font-bold text-slate-700 mb-1">Supplier Code</label>
                  <input type="text" placeholder="SUP-01" value={supplierForm.code} onChange={(e) => setSupplierForm({ ...supplierForm, code: e.target.value.toUpperCase() })} className="w-full border border-slate-300 rounded-xl p-2 font-mono" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Contact Person</label>
                  <input type="text" value={supplierForm.contactPerson} onChange={(e) => setSupplierForm({ ...supplierForm, contactPerson: e.target.value })} className="w-full border border-slate-300 rounded-xl p-2" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Phone</label>
                  <input type="text" value={supplierForm.phone} onChange={(e) => setSupplierForm({ ...supplierForm, phone: e.target.value })} className="w-full border border-slate-300 rounded-xl p-2" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Email</label>
                  <input type="email" value={supplierForm.email} onChange={(e) => setSupplierForm({ ...supplierForm, email: e.target.value })} className="w-full border border-slate-300 rounded-xl p-2" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">GSTIN</label>
                  <input type="text" value={supplierForm.gstin} onChange={(e) => setSupplierForm({ ...supplierForm, gstin: e.target.value.toUpperCase() })} className="w-full border border-slate-300 rounded-xl p-2 font-mono" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setSupplierModalOpen(false)} className="px-4 py-2 border border-slate-200 rounded-xl font-bold">Cancel</button>
                <button type="submit" disabled={supplierSubmitting} className="px-5 py-2 bg-brand-600 hover:bg-brand-700 text-cream-50 rounded-xl font-bold shadow-terracotta">
                  {supplierSubmitting ? 'Saving...' : 'Create Supplier'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: New Purchase Order */}
      {poModalOpen && (
        <div className="fixed inset-0 z-50 bg-espresso-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] rounded-3xl shadow-editorial-lg border border-espresso-200 w-full max-w-2xl overflow-hidden">
            <div className="p-5 bg-gradient-to-r from-espresso-950 via-espresso-900 to-[#3D1D14] text-cream-50 flex items-center justify-between">
              <h3 className="text-sm font-extrabold">Create Purchase Order (Draft)</h3>
              <button type="button" onClick={() => setPoModalOpen(false)}><X size={16} /></button>
            </div>
            <form onSubmit={handleCreatePo} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Supplier *</label>
                  <select required value={poForm.supplier} onChange={(e) => setPoForm({ ...poForm, supplier: e.target.value })} className="w-full border border-slate-300 rounded-xl p-2 bg-slate-50">
                    <option value="">Select Supplier</option>
                    {activeSuppliers.map((s) => (
                      <option key={s._id} value={s._id}>{s.name}{s.code ? ` (${s.code})` : ''}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Destination Warehouse *</label>
                  <select required value={poForm.destinationWarehouse} onChange={(e) => setPoForm({ ...poForm, destinationWarehouse: e.target.value })} className="w-full border border-slate-300 rounded-xl p-2 bg-slate-50">
                    <option value="">Select Warehouse</option>
                    {warehouses.map((w) => (
                      <option key={w._id} value={w._id}>{w.name} ({w.code})</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-700">Order Lines</span>
                  <button
                    type="button"
                    onClick={() => setPoForm({ ...poForm, items: [...poForm.items, { product: '', orderedQuantity: 1, unitCost: 0 }] })}
                    className="text-indigo-600 font-bold hover:underline"
                  >
                    + Add Line
                  </button>
                </div>
                {poForm.items.map((line, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                    <div className="col-span-6">
                      <select
                        required
                        value={line.product}
                        onChange={(e) => {
                          const prod = products.find((p) => p._id === e.target.value);
                          const items = [...poForm.items];
                          items[idx] = { ...items[idx], product: e.target.value, unitCost: prod?.costPrice || 0 };
                          setPoForm({ ...poForm, items });
                        }}
                        className="w-full border border-slate-300 rounded-lg p-1.5 bg-white"
                      >
                        <option value="">Select Product</option>
                        {products.map((p) => (
                          <option key={p._id} value={p._id}>{p.name} ({p.sku})</option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-2">
                      <input
                        type="number"
                        min="0.0001"
                        step="any"
                        required
                        value={line.orderedQuantity}
                        onChange={(e) => {
                          const items = [...poForm.items];
                          items[idx].orderedQuantity = Number(e.target.value);
                          setPoForm({ ...poForm, items });
                        }}
                        placeholder="Qty"
                        className="w-full border border-slate-300 rounded-lg p-1.5 font-mono bg-white"
                      />
                    </div>
                    <div className="col-span-3">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={line.unitCost}
                        onChange={(e) => {
                          const items = [...poForm.items];
                          items[idx].unitCost = Number(e.target.value);
                          setPoForm({ ...poForm, items });
                        }}
                        placeholder="Cost ₹"
                        className="w-full border border-slate-300 rounded-lg p-1.5 font-mono bg-white"
                      />
                    </div>
                    <div className="col-span-1 text-right">
                      {poForm.items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setPoForm({ ...poForm, items: poForm.items.filter((_, i) => i !== idx) })}
                          className="text-rose-600 p-1"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setPoModalOpen(false)} className="px-4 py-2 border border-slate-200 rounded-xl font-bold">Cancel</button>
                <button type="submit" disabled={poSubmitting} className="px-5 py-2 bg-indigo-600 text-white rounded-xl font-bold">
                  {poSubmitting ? 'Saving...' : 'Create Purchase Order'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Receive Against Purchase Order */}
      {receiveModalPo && (
        <div className="fixed inset-0 z-50 bg-espresso-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] rounded-3xl shadow-editorial-lg border border-espresso-200 w-full max-w-xl overflow-hidden">
            <div className="p-5 bg-emerald-900 text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-extrabold">Receive Stock Against {receiveModalPo.poNumber}</h3>
                <p className="text-[11px] text-emerald-200">Destination: {receiveModalPo.destinationWarehouse?.name}</p>
              </div>
              <button type="button" onClick={() => setReceiveModalPo(null)}><X size={16} /></button>
            </div>
            <form onSubmit={handleSubmitReceive} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto text-xs">
              {receiveLines.map((line, idx) => (
                <div key={line.purchaseOrderItemId} className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50 space-y-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="font-bold text-slate-900">{line.name}</span>
                      <span className="ml-2 font-mono text-[11px] text-slate-500">({line.sku})</span>
                    </div>
                    <span className="text-[11px] font-bold text-amber-700">Outstanding: {line.outstandingQuantity}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Quantity to Receive</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        max={line.outstandingQuantity}
                        value={line.quantity}
                        onChange={(e) => {
                          const updated = [...receiveLines];
                          updated[idx].quantity = Number(e.target.value);
                          setReceiveLines(updated);
                        }}
                        className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 font-mono bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Unit Cost (₹)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={line.unitCost}
                        onChange={(e) => {
                          const updated = [...receiveLines];
                          updated[idx].unitCost = Number(e.target.value);
                          setReceiveLines(updated);
                        }}
                        className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 font-mono bg-white"
                      />
                    </div>
                  </div>
                  {line.trackingMode === 'SERIAL' && Number(line.quantity) > 0 && (
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Serial Numbers ({line.quantity} comma/newline separated)</label>
                      <input
                        type="text"
                        required
                        placeholder="SN-001, SN-002..."
                        value={line.serialText}
                        onChange={(e) => {
                          const updated = [...receiveLines];
                          updated[idx].serialText = e.target.value;
                          setReceiveLines(updated);
                        }}
                        className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 font-mono bg-white"
                      />
                    </div>
                  )}
                  {line.trackingMode === 'LOT_BATCH' && Number(line.quantity) > 0 && (
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        placeholder="Supplier Lot #"
                        value={line.lotNumber}
                        onChange={(e) => {
                          const updated = [...receiveLines];
                          updated[idx].lotNumber = e.target.value;
                          setReceiveLines(updated);
                        }}
                        className="border border-slate-300 rounded-lg px-2.5 py-1.5 font-mono bg-white"
                      />
                      <input
                        type="date"
                        required
                        value={line.expiryDate}
                        onChange={(e) => {
                          const updated = [...receiveLines];
                          updated[idx].expiryDate = e.target.value;
                          setReceiveLines(updated);
                        }}
                        className="border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                      />
                    </div>
                  )}
                </div>
              ))}
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setReceiveModalPo(null)} className="px-4 py-2 border border-slate-200 rounded-xl font-bold">Cancel</button>
                <button type="submit" disabled={receiveSubmitting} className="px-5 py-2 bg-emerald-600 text-white rounded-xl font-bold">
                  {receiveSubmitting ? 'Posting Receipt...' : 'Confirm & Post Stock Receipt'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: PO Linked Receipts & Stock Ledger Trail */}
      {detailPo && (
        <div className="fixed inset-0 z-50 bg-espresso-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] rounded-3xl shadow-editorial-lg border border-espresso-200 w-full max-w-2xl overflow-hidden">
            <div className="p-5 bg-gradient-to-r from-espresso-950 via-espresso-900 to-[#3D1D14] text-cream-50 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-extrabold font-mono">{detailPo.poNumber} — Receipts & Stock Ledger Link</h3>
                <p className="text-[11px] text-slate-300">Status: {detailPo.status} • Supplier: {detailPo.supplier?.name}</p>
              </div>
              <button type="button" onClick={() => setDetailPo(null)}><X size={16} /></button>
            </div>
            <div className="p-6 space-y-4 max-h-[80vh] overflow-y-auto text-xs">
              <div>
                <h4 className="font-bold text-slate-700 mb-2">Linked Stock Ledger Entries ({detailPo.ledgerEntries?.length || 0})</h4>
                {(detailPo.ledgerEntries || []).length === 0 ? (
                  <p className="text-slate-400 italic">No stock movements posted yet for this PO.</p>
                ) : (
                  <div className="space-y-2">
                    {detailPo.ledgerEntries.map((le) => (
                      <div key={le._id} className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between">
                        <div>
                          <div className="font-bold text-slate-900">{le.product?.name} ({le.product?.sku})</div>
                          <div className="text-[11px] text-slate-500">
                            {le.warehouse?.name} • Op #{String(le.operation).slice(-6).toUpperCase()} • {new Date(le.createdAt).toLocaleString()}
                          </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-mono font-extrabold">
                          +{le.quantityChange} (Closing: {le.newQuantity})
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PurchaseOrders;
