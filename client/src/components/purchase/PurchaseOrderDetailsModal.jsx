import React, { useEffect } from 'react';
import { X, ArrowDownToLine, BookOpen, Calendar, Building2, MapPin } from 'lucide-react';
import ReceivingProgress from './ReceivingProgress';
import { formatPaymentTermsLabel } from '../../lib/supplierUtils';
import { useAuth } from '../../context/AuthContext';
import { getCompanyLogoUrl } from '../../lib/api';

export default function PurchaseOrderDetailsModal({
  po,
  onClose,
  onReceiveGoods,
}) {
  const { company } = useAuth();
  useEffect(() => {
    if (!po) return;
    const onEsc = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [po, onClose]);

  if (!po) return null;

  const supSnap = po.supplierTermsSnapshot || {};
  const supName = supSnap.name || po.supplier?.name || '—';
  const companyLogoUrl = getCompanyLogoUrl(company);
  const totalOrderedValue = (po.items || []).reduce(
    (s, l) => s + (Number(l.orderedQuantity) || 0) * (Number(l.unitCost) || 0),
    0
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-espresso-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-[#FFFDF9] rounded-3xl shadow-editorial-lg border border-espresso-200 w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden animate-fade-in">
        <div className="px-6 py-4 bg-espresso-950 text-white flex items-center justify-between gap-4 border-b border-espresso-800 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {companyLogoUrl && (
              <div className="w-11 h-11 rounded-xl bg-white p-1.5 flex items-center justify-center shrink-0 overflow-hidden">
                <img src={companyLogoUrl} alt={company?.name || 'Company Logo'} className="max-w-full max-h-full object-contain" />
              </div>
            )}
            <div className="min-w-0">
              <h3 className="text-base font-extrabold font-mono text-white truncate">
                {po.poNumber} — Purchase Order Details
              </h3>
              <p className="text-xs text-espresso-300 mt-0.5 truncate">
                {company?.billingSettings?.legalName || company?.name || ''}
                {company?.name ? ' • ' : ''}
                Status: {po.status.replace('_', ' ')} • Ordered{' '}
                {new Date(po.createdAt).toLocaleDateString('en-IN')}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close purchase order details"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center shrink-0"
          >
            <X size={16} className="text-white" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto text-xs flex-1">
          {/* Overview Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3.5 rounded-2xl bg-white border border-espresso-200/80 space-y-1">
              <span className="text-[10px] font-bold uppercase text-espresso-400 inline-flex items-center gap-1">
                <Building2 className="w-3 h-3" /> Supplier
              </span>
              <p className="font-bold text-espresso-950">{supName}</p>
              <p className="text-[11px] text-espresso-500">
                {supSnap.paymentTermsType
                  ? formatPaymentTermsLabel(supSnap)
                  : po.supplier
                    ? formatPaymentTermsLabel(po.supplier)
                    : 'Standard terms'}
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-white border border-espresso-200/80 space-y-1">
              <span className="text-[10px] font-bold uppercase text-espresso-400 inline-flex items-center gap-1">
                <MapPin className="w-3 h-3" /> Destination Warehouse
              </span>
              <p className="font-bold text-espresso-950">
                {po.destinationWarehouse?.name || '—'}
              </p>
              <p className="font-mono text-[11px] text-espresso-500">
                {po.destinationWarehouse?.code || ''}
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-white border border-espresso-200/80 space-y-1">
              <span className="text-[10px] font-bold uppercase text-espresso-400 inline-flex items-center gap-1">
                <Calendar className="w-3 h-3" /> Schedule &amp; Value
              </span>
              <p className="font-extrabold text-espresso-950 text-sm">
                ₹{totalOrderedValue.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </p>
              <p className="text-[11px] text-espresso-500">
                Expected:{' '}
                {po.expectedDeliveryDate
                  ? new Date(po.expectedDeliveryDate).toLocaleDateString('en-IN')
                  : 'Not specified'}
              </p>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-espresso-200/80 space-y-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-espresso-500 block">
              Overall Receiving Progress
            </span>
            <ReceivingProgress items={po.items} summary={po.summary} />
          </div>

          {/* Line Items */}
          <div className="bg-white rounded-2xl border border-espresso-200/80 overflow-hidden">
            <div className="px-4 py-3 border-b border-espresso-100 font-bold text-espresso-900">
              Line Items ({po.items?.length || 0})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-espresso-50/70 text-[10px] font-bold uppercase text-espresso-500">
                  <tr>
                    <th className="px-4 py-2.5">Product</th>
                    <th className="px-4 py-2.5 text-right">Ordered</th>
                    <th className="px-4 py-2.5 text-right">Received</th>
                    <th className="px-4 py-2.5 text-right">Pending</th>
                    <th className="px-4 py-2.5 text-right">Unit Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-espresso-100">
                  {(po.items || []).map((line) => (
                    <tr key={line._id}>
                      <td className="px-4 py-2.5">
                        <span className="font-bold text-espresso-900">
                          {line.product?.name || 'Item'}
                        </span>
                        <span className="ml-1.5 font-mono text-[11px] text-espresso-500">
                          ({line.product?.sku})
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold">
                        {line.orderedQuantity} {line.product?.unitOfMeasure || ''}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold text-emerald-700">
                        {line.receivedQuantity}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold text-amber-700">
                        {line.outstandingQuantity}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono">
                        ₹{Number(line.unitCost || 0).toLocaleString('en-IN')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Linked Goods Receipts / Ledger */}
          <div className="bg-white rounded-2xl border border-espresso-200/80 overflow-hidden">
            <div className="px-4 py-3 border-b border-espresso-100 font-bold text-espresso-900 flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-brand-600" />
              Linked Stock Ledger Receipts ({po.ledgerEntries?.length || 0})
            </div>
            {(po.ledgerEntries || []).length === 0 ? (
              <p className="p-4 text-espresso-500 italic">No validated receipts posted yet.</p>
            ) : (
              <div className="divide-y divide-espresso-100">
                {po.ledgerEntries.map((le) => (
                  <div key={le._id} className="px-4 py-3 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-espresso-900">
                        {le.product?.name} ({le.product?.sku})
                      </div>
                      <div className="text-[11px] text-espresso-500">
                        {le.warehouse?.name} • Op #{String(le.operation).slice(-6).toUpperCase()} •{' '}
                        {new Date(le.createdAt).toLocaleString('en-IN')}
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

        <div className="px-6 py-4 bg-white border-t border-espresso-200 flex items-center justify-end gap-2.5 shrink-0">
          {['APPROVED', 'PARTIALLY_RECEIVED'].includes(po.status) && onReceiveGoods && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onReceiveGoods(po);
              }}
              className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
              Receive Goods
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded-xl border border-espresso-200 text-xs font-bold text-espresso-700 hover:bg-espresso-50"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
