import React, { useState, useMemo } from 'react';
import { Search, ClipboardList, Building2, MapPin, Check } from 'lucide-react';

export default function PurchaseOrderSelector({
  eligibleOrders = [],
  selectedPoId = '',
  onSelectPo,
  disabled = false,
}) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return eligibleOrders;
    return eligibleOrders.filter(
      (po) =>
        po.poNumber?.toLowerCase().includes(q) ||
        po.supplier?.name?.toLowerCase().includes(q) ||
        po.destinationWarehouse?.name?.toLowerCase().includes(q)
    );
  }, [eligibleOrders, query]);

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="w-4 h-4 text-espresso-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          disabled={disabled}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search eligible purchase orders by PO#, supplier, or warehouse..."
          className="w-full h-10 pl-9 pr-3 bg-white border border-espresso-200 rounded-xl text-xs text-espresso-900 focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
        />
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-espresso-300 bg-espresso-50/60 p-6 text-center text-xs text-espresso-500">
          <ClipboardList className="w-7 h-7 text-espresso-400 mx-auto mb-2" />
          No approved or partially received purchase orders match your search.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-64 overflow-y-auto pr-1">
          {filtered.map((po) => {
            const isSelected = po._id === selectedPoId;
            return (
              <button
                key={po._id}
                type="button"
                disabled={disabled}
                onClick={() => onSelectPo(po)}
                className={`text-left p-3.5 rounded-2xl border transition-all ${
                  isSelected
                    ? 'bg-brand-50/70 border-brand-500 ring-2 ring-brand-500/20'
                    : 'bg-white border-espresso-200 hover:border-espresso-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-extrabold text-espresso-950">
                      {po.poNumber}
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                      {po.status.replace('_', ' ')}
                    </span>
                  </div>
                  {isSelected && <Check className="w-4 h-4 text-brand-600 shrink-0" />}
                </div>
                <div className="mt-1.5 text-[11px] text-espresso-700 space-y-0.5">
                  <div className="flex items-center gap-1.5 truncate">
                    <Building2 className="w-3 h-3 text-espresso-400 shrink-0" />
                    <span className="font-semibold">{po.supplier?.name || 'Supplier'}</span>
                  </div>
                  <div className="flex items-center gap-1.5 truncate">
                    <MapPin className="w-3 h-3 text-espresso-400 shrink-0" />
                    <span>{po.destinationWarehouse?.name || 'Warehouse'}</span>
                  </div>
                </div>
                <div className="mt-2 pt-2 border-t border-espresso-100 flex items-center justify-between text-[11px]">
                  <span className="text-espresso-500">
                    Ordered: <b>{po.summary?.totalOrdered ?? 0}</b> · Received:{' '}
                    <b>{po.summary?.totalReceived ?? 0}</b>
                  </span>
                  <span className="font-bold text-amber-700">
                    {po.summary?.totalOutstanding ?? 0} remaining
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
