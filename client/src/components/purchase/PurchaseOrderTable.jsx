import React from 'react';
import {
  Eye,
  Edit3,
  CheckCircle2,
  ArrowDownToLine,
  Ban,
  ClipboardList,
} from 'lucide-react';
import ReceivingProgress from './ReceivingProgress';

const PO_STATUS_BADGE = {
  DRAFT: 'bg-slate-100 text-slate-700 border-slate-200',
  APPROVED: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  PARTIALLY_RECEIVED: 'bg-amber-50 text-amber-800 border-amber-200',
  COMPLETED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  CANCELLED: 'bg-rose-50 text-rose-700 border-rose-200',
};

export default function PurchaseOrderTable({
  orders = [],
  loading = false,
  isManager = false,
  hasFilters = false,
  onClearFilters,
  onCreateNew,
  onViewDetails,
  onEditPo,
  onApprovePo,
  onReceiveGoods,
  onCancelPo,
}) {
  if (loading) {
    return (
      <div className="bg-[#FFFDF9] rounded-2xl border border-espresso-200 shadow-editorial divide-y divide-espresso-100">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="p-4 flex items-center justify-between gap-4 animate-pulse">
            <div className="space-y-2">
              <div className="h-4 w-44 bg-espresso-100 rounded" />
              <div className="h-3 w-32 bg-espresso-100 rounded" />
            </div>
            <div className="h-7 w-28 bg-espresso-100 rounded-xl" />
          </div>
        ))}
      </div>
    );
  }

  if (orders.length === 0) {
    return (
      <div className="bg-[#FFFDF9] rounded-2xl border border-dashed border-espresso-300 p-12 text-center">
        <ClipboardList className="w-10 h-10 text-espresso-400 mx-auto mb-3" />
        {hasFilters ? (
          <>
            <h3 className="text-base font-bold text-espresso-900">
              No purchase orders match your filters
            </h3>
            <p className="text-xs text-espresso-500 mt-1 mb-4">
              Clear search text or change the status filter to view orders.
            </p>
            <button
              type="button"
              onClick={onClearFilters}
              className="px-4 py-2 rounded-xl bg-espresso-900 text-white text-xs font-bold"
            >
              Clear Filters
            </button>
          </>
        ) : (
          <>
            <h3 className="text-base font-bold text-espresso-900">No purchase orders yet</h3>
            <p className="text-xs text-espresso-500 mt-1 mb-4">
              Create your first purchase order to track vendor commitments and receive stock.
            </p>
            {isManager && (
              <button
                type="button"
                onClick={onCreateNew}
                className="px-4 py-2.5 rounded-xl bg-brand-600 text-white text-xs font-bold shadow-terracotta"
              >
                Create Purchase Order
              </button>
            )}
          </>
        )}
      </div>
    );
  }

  const getOrderTotal = (po) =>
    (po.items || []).reduce(
      (s, l) => s + (Number(l.orderedQuantity) || 0) * (Number(l.unitCost) || 0),
      0
    );

  const renderActions = (po) => (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      <button
        type="button"
        onClick={() => onViewDetails(po)}
        className="h-8 px-2.5 rounded-lg border border-espresso-200 bg-white hover:bg-espresso-50 text-espresso-700 text-[11px] font-bold inline-flex items-center gap-1"
      >
        <Eye className="w-3.5 h-3.5" />
        View
      </button>

      {po.status === 'DRAFT' && isManager && (
        <>
          <button
            type="button"
            onClick={() => onEditPo(po)}
            className="h-8 px-2.5 rounded-lg border border-espresso-200 bg-white hover:bg-espresso-50 text-espresso-700 text-[11px] font-bold inline-flex items-center gap-1"
          >
            <Edit3 className="w-3.5 h-3.5" />
            Edit
          </button>
          <button
            type="button"
            onClick={() => onApprovePo(po)}
            className="h-8 px-2.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-[11px] font-bold inline-flex items-center gap-1 shadow-2xs"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            Confirm PO
          </button>
        </>
      )}

      {['APPROVED', 'PARTIALLY_RECEIVED'].includes(po.status) && (
        <button
          type="button"
          onClick={() => onReceiveGoods(po)}
          className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 shadow-2xs"
        >
          <ArrowDownToLine className="w-3.5 h-3.5" />
          Receive Goods
        </button>
      )}

      {['DRAFT', 'APPROVED', 'PARTIALLY_RECEIVED'].includes(po.status) && isManager && (
        <button
          type="button"
          onClick={() => onCancelPo(po)}
          className="h-8 px-2.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold inline-flex items-center gap-1"
        >
          <Ban className="w-3.5 h-3.5" />
          {po.status === 'PARTIALLY_RECEIVED' ? 'Cancel Rem.' : 'Cancel'}
        </button>
      )}
    </div>
  );

  return (
    <div className="bg-[#FFFDF9] rounded-2xl border border-espresso-200 shadow-editorial overflow-hidden">
      {/* Desktop Table */}
      <div className="hidden lg:block overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead className="bg-espresso-50/80 text-espresso-500 uppercase font-extrabold text-[11px] border-b border-espresso-100">
            <tr>
              <th className="px-4 py-3.5">PO Number</th>
              <th className="px-4 py-3.5">Supplier</th>
              <th className="px-4 py-3.5">Destination</th>
              <th className="px-4 py-3.5">Order Date</th>
              <th className="px-4 py-3.5">Expected Delivery</th>
              <th className="px-4 py-3.5 text-right">Total Amount</th>
              <th className="px-4 py-3.5">Receiving Progress</th>
              <th className="px-4 py-3.5">Status</th>
              <th className="px-4 py-3.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-espresso-100">
            {orders.map((po) => {
              const supName = po.supplierTermsSnapshot?.name || po.supplier?.name || '—';
              const totalAmt = getOrderTotal(po);
              return (
                <tr key={po._id} className="hover:bg-cream/50 transition-colors">
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onViewDetails(po)}
                      className="font-mono font-extrabold text-espresso-950 hover:text-brand-700"
                    >
                      {po.poNumber}
                    </button>
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="font-bold text-espresso-900">{supName}</div>
                    {po.supplier?.code && (
                      <div className="font-mono text-[10px] text-espresso-500">{po.supplier.code}</div>
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-espresso-700 whitespace-nowrap">
                    {po.destinationWarehouse?.name || '—'}
                  </td>
                  <td className="px-4 py-3.5 text-espresso-600 whitespace-nowrap">
                    {new Date(po.createdAt).toLocaleDateString('en-IN')}
                  </td>
                  <td className="px-4 py-3.5 text-espresso-600 whitespace-nowrap">
                    {po.expectedDeliveryDate
                      ? new Date(po.expectedDeliveryDate).toLocaleDateString('en-IN')
                      : <span className="text-espresso-400">Not set</span>}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono font-bold text-espresso-950 whitespace-nowrap">
                    ₹{totalAmt.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  <td className="px-4 py-3.5">
                    <ReceivingProgress items={po.items} summary={po.summary} />
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border ${
                        PO_STATUS_BADGE[po.status] || ''
                      }`}
                    >
                      {po.status.replace('_', ' ')}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap text-right">
                    {renderActions(po)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile & Tablet Cards */}
      <div className="lg:hidden divide-y divide-espresso-100">
        {orders.map((po) => {
          const supName = po.supplierTermsSnapshot?.name || po.supplier?.name || '—';
          const totalAmt = getOrderTotal(po);
          return (
            <div key={po._id} className="p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onViewDetails(po)}
                      className="font-mono text-sm font-black text-espresso-950"
                    >
                      {po.poNumber}
                    </button>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                        PO_STATUS_BADGE[po.status] || ''
                      }`}
                    >
                      {po.status.replace('_', ' ')}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-espresso-800 mt-1">{supName}</p>
                  <p className="text-[11px] text-espresso-500">
                    {po.destinationWarehouse?.name} •{' '}
                    {new Date(po.createdAt).toLocaleDateString('en-IN')}
                  </p>
                </div>
                <div className="text-right font-mono font-extrabold text-sm text-espresso-950">
                  ₹{totalAmt.toLocaleString('en-IN')}
                </div>
              </div>

              <ReceivingProgress items={po.items} summary={po.summary} />
              <div className="pt-2 border-t border-espresso-100">{renderActions(po)}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
