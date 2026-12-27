import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  Edit3,
  PlusCircle,
  MapPin,
  Phone,
  Mail,
  User,
  FileBadge,
  CreditCard,
  Clock,
  ExternalLink,
} from 'lucide-react';
import api, { parseApiError } from '../../lib/api';
import SupplierStatusBadge from './SupplierStatusBadge';
import LoadErrorState from '../LoadErrorState';
import {
  formatSupplierAddress,
  formatPaymentTermsLabel,
  getPaymentMethodLabel,
} from '../../lib/supplierUtils';

export default function SupplierDetailsDrawer({
  supplier,
  isManager = false,
  onClose,
  onEdit,
  onCreatePo,
  onViewPurchaseOrder,
}) {
  const [details, setDetails] = useState(null);
  const [summary, setSummary] = useState(null);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadDrawerData = useCallback(async () => {
    if (!supplier?._id) return;
    setLoading(true);
    setError(null);
    try {
      const [supRes, sumRes, poRes] = await Promise.all([
        api.get(`/suppliers/${supplier._id}`),
        api.get(`/suppliers/${supplier._id}/summary`),
        api.get(`/suppliers/${supplier._id}/purchase-orders`),
      ]);
      setDetails(supRes.data);
      setSummary(sumRes.data);
      setOrders(Array.isArray(poRes.data) ? poRes.data : []);
    } catch (err) {
      setError(parseApiError(err, { fallback: 'Could not load supplier details.' }));
    } finally {
      setLoading(false);
    }
  }, [supplier?._id]);

  useEffect(() => {
    loadDrawerData();
  }, [loadDrawerData]);

  useEffect(() => {
    const onEsc = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [onClose]);

  if (!supplier) return null;

  const current = details || supplier;

  return (
    <div
      className="fixed inset-0 z-50 bg-espresso-950/60 backdrop-blur-xs flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="supplier-drawer-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-cream w-full max-w-2xl h-full overflow-y-auto shadow-editorial-lg border-l border-espresso-200 flex flex-col animate-fade-in">
        {/* Header */}
        <div className="px-6 py-4 bg-espresso-950 text-white flex items-start justify-between gap-4 sticky top-0 z-10 border-b border-espresso-800">
          <div>
            <div className="flex items-center gap-2 mb-1">
              {current.code && (
                <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-white/15 text-white">
                  {current.code}
                </span>
              )}
              <SupplierStatusBadge status={current.status} />
            </div>
            <h3 id="supplier-drawer-title" className="text-lg font-extrabold text-white">
              {current.name}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close supplier details"
            className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4 text-white" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 flex-1">
          {isManager && (
            <div className="flex flex-wrap gap-2">
              {current.status !== 'ARCHIVED' && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEdit(current);
                  }}
                  className="h-9 px-3.5 rounded-xl bg-white border border-espresso-200 text-xs font-bold text-espresso-800 hover:bg-espresso-50 inline-flex items-center gap-1.5"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Edit Supplier
                </button>
              )}
              {current.status === 'ACTIVE' && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onCreatePo(current);
                  }}
                  className="h-9 px-4 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-terracotta inline-flex items-center gap-1.5"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  Create Purchase Order
                </button>
              )}
            </div>
          )}

          {loading ? (
            <div className="space-y-4 animate-pulse">
              <div className="h-28 bg-white rounded-2xl border border-espresso-200" />
              <div className="h-32 bg-white rounded-2xl border border-espresso-200" />
              <div className="h-44 bg-white rounded-2xl border border-espresso-200" />
            </div>
          ) : error ? (
            <LoadErrorState
              title="Could Not Load Supplier Details"
              message={error.message}
              requestId={error.requestId}
              onRetry={loadDrawerData}
            />
          ) : (
            <>
              {/* 1. Overview */}
              <section className="bg-white rounded-2xl border border-espresso-200/80 p-5 space-y-3">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-espresso-500 border-b border-espresso-100 pb-2">
                  Supplier Overview
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="flex items-start gap-2">
                    <User className="w-3.5 h-3.5 text-brand-600 mt-0.5 shrink-0" />
                    <div>
                      <span className="text-espresso-400 block">Contact Person</span>
                      <strong className="text-espresso-900">{current.contactPerson || 'Not provided'}</strong>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <Phone className="w-3.5 h-3.5 text-brand-600 mt-0.5 shrink-0" />
                    <div>
                      <span className="text-espresso-400 block">Phone Number</span>
                      <strong className="text-espresso-900">{current.phone || 'Not provided'}</strong>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <Mail className="w-3.5 h-3.5 text-brand-600 mt-0.5 shrink-0" />
                    <div>
                      <span className="text-espresso-400 block">Email Address</span>
                      <strong className="text-espresso-900">{current.email || 'Not provided'}</strong>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <FileBadge className="w-3.5 h-3.5 text-brand-600 mt-0.5 shrink-0" />
                    <div>
                      <span className="text-espresso-400 block">GSTIN</span>
                      <strong className="font-mono text-espresso-900">{current.gstin || 'Not provided'}</strong>
                    </div>
                  </div>
                  <div className="flex items-start gap-2 sm:col-span-2">
                    <MapPin className="w-3.5 h-3.5 text-brand-600 mt-0.5 shrink-0" />
                    <div>
                      <span className="text-espresso-400 block">Complete Address</span>
                      <strong className="text-espresso-900">{formatSupplierAddress(current)}</strong>
                    </div>
                  </div>
                </div>
              </section>

              {/* 2. Commercial Info */}
              <section className="bg-white rounded-2xl border border-espresso-200/80 p-5 space-y-3">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-espresso-500 border-b border-espresso-100 pb-2">
                  Commercial Information
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="flex items-start gap-2">
                    <CreditCard className="w-3.5 h-3.5 text-brand-600 mt-0.5 shrink-0" />
                    <div>
                      <span className="text-espresso-400 block">Payment Terms</span>
                      <strong className="text-espresso-900">{formatPaymentTermsLabel(current)}</strong>
                    </div>
                  </div>
                  <div>
                    <span className="text-espresso-400 block">Preferred Method</span>
                    <strong className="text-espresso-900">
                      {getPaymentMethodLabel(current.preferredPaymentMethod)}
                    </strong>
                  </div>
                  <div className="flex items-start gap-2">
                    <Clock className="w-3.5 h-3.5 text-brand-600 mt-0.5 shrink-0" />
                    <div>
                      <span className="text-espresso-400 block">Default Lead Time</span>
                      <strong className="text-espresso-900">
                        {current.leadTimeDays !== null && current.leadTimeDays !== undefined
                          ? `${current.leadTimeDays} day(s)`
                          : 'Not set'}
                      </strong>
                    </div>
                  </div>
                </div>
                {current.notes && (
                  <div className="pt-2 border-t border-espresso-100 text-xs">
                    <span className="text-espresso-400 block mb-0.5">Notes</span>
                    <p className="text-espresso-800 whitespace-pre-line">{current.notes}</p>
                  </div>
                )}
              </section>

              {/* 3. Real Purchase Statistics */}
              <section className="bg-white rounded-2xl border border-espresso-200/80 p-5 space-y-3">
                <div className="flex items-center justify-between border-b border-espresso-100 pb-2">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-espresso-500">
                    Purchase Statistics
                  </h4>
                  {summary?.lastPurchaseDate && (
                    <span className="text-[11px] text-espresso-500">
                      Last order: {new Date(summary.lastPurchaseDate).toLocaleDateString('en-IN')}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-espresso-50 border border-espresso-100">
                    <span className="text-espresso-500 block">Total POs</span>
                    <strong className="text-lg font-extrabold text-espresso-950">
                      {summary?.totalPurchaseOrders ?? 0}
                    </strong>
                  </div>
                  <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200/60">
                    <span className="text-amber-800 block">Open POs</span>
                    <strong className="text-lg font-extrabold text-amber-900">
                      {summary?.openPurchaseOrders ?? 0}
                    </strong>
                    <span className="text-[10px] text-amber-700 block">
                      {summary?.partiallyReceivedPurchaseOrders ?? 0} partially received
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200/60">
                    <span className="text-emerald-800 block">Completed POs</span>
                    <strong className="text-lg font-extrabold text-emerald-900">
                      {summary?.completedPurchaseOrders ?? 0}
                    </strong>
                  </div>
                  <div className="p-3 rounded-xl bg-white border border-espresso-200 sm:col-span-3 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <span className="text-espresso-500 block">Total Ordered Value (Excl. Cancelled)</span>
                      <strong className="text-base font-extrabold text-espresso-950">
                        ₹{Number(summary?.totalOrderedValue || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </strong>
                    </div>
                    <div>
                      <span className="text-espresso-500 block">Total Received Value</span>
                      <strong className="text-base font-extrabold text-emerald-700">
                        ₹{Number(summary?.totalReceivedValue || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </strong>
                    </div>
                  </div>
                </div>
              </section>

              {/* 4. Purchase Order History */}
              <section className="bg-white rounded-2xl border border-espresso-200/80 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-espresso-100">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-espresso-500">
                    Purchase History ({orders.length})
                  </h4>
                </div>
                {orders.length === 0 ? (
                  <div className="p-6 text-center text-xs text-espresso-500">
                    No purchase orders recorded for this supplier within your permitted warehouses.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-espresso-50/70 text-[10px] font-bold uppercase text-espresso-500 border-b border-espresso-100">
                        <tr>
                          <th className="px-4 py-2.5">PO #</th>
                          <th className="px-4 py-2.5">Date</th>
                          <th className="px-4 py-2.5">Warehouse</th>
                          <th className="px-4 py-2.5 text-right">Ordered</th>
                          <th className="px-4 py-2.5 text-right">Received</th>
                          <th className="px-4 py-2.5">Status</th>
                          <th className="px-4 py-2.5 text-right">Details</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-espresso-100">
                        {orders.map((po) => (
                          <tr key={po._id} className="hover:bg-cream/40">
                            <td className="px-4 py-2.5 font-mono font-bold text-espresso-900">
                              {po.poNumber}
                            </td>
                            <td className="px-4 py-2.5 text-espresso-600 whitespace-nowrap">
                              <div>{new Date(po.createdAt).toLocaleDateString('en-IN')}</div>
                              {po.expectedDeliveryDate && (
                                <div className="text-[10px] text-espresso-400">
                                  Due {new Date(po.expectedDeliveryDate).toLocaleDateString('en-IN')}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-espresso-700">
                              {po.destinationWarehouse?.name || '—'}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono font-semibold">
                              ₹{Number(po.orderedValue || 0).toLocaleString('en-IN')}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono font-semibold text-emerald-700">
                              ₹{Number(po.receivedValue || 0).toLocaleString('en-IN')}
                            </td>
                            <td className="px-4 py-2.5 font-bold text-[11px] text-espresso-700">
                              {po.status.replace('_', ' ')}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => onViewPurchaseOrder(po)}
                                className="inline-flex items-center gap-1 text-brand-700 font-bold hover:underline"
                              >
                                View
                                <ExternalLink className="w-3 h-3" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
