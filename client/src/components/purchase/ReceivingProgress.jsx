import React from 'react';

export default function ReceivingProgress({ items = [], summary = null }) {
  const uoms = new Set(
    items.map((l) => String(l.product?.unitOfMeasure || 'Units').trim() || 'Units')
  );
  const singleUom = uoms.size === 1 ? Array.from(uoms)[0] : null;

  const totalOrdered =
    summary?.totalOrdered ??
    items.reduce((s, l) => s + (Number(l.orderedQuantity) || 0), 0);
  const totalReceived =
    summary?.totalReceived ??
    items.reduce((s, l) => s + (Number(l.receivedQuantity) || 0), 0);
  const totalCancelled =
    summary?.totalCancelled ??
    items.reduce((s, l) => s + (Number(l.cancelledQuantity) || 0), 0);
  const totalPending =
    summary?.totalOutstanding ??
    Math.max(0, totalOrdered - totalReceived - totalCancelled);

  // Value-based progress works cleanly across incompatible units (kg + pcs),
  // falling back to quantity ratio if costs are all zero.
  const orderedValue = items.reduce(
    (s, l) => s + (Number(l.orderedQuantity) || 0) * (Number(l.unitCost) || 0),
    0
  );
  const receivedValue = items.reduce(
    (s, l) => s + (Number(l.receivedQuantity) || 0) * (Number(l.unitCost) || 0),
    0
  );

  let pct = 0;
  if (singleUom && totalOrdered > 0) {
    pct = Math.min(100, Math.round((totalReceived / totalOrdered) * 100));
  } else if (orderedValue > 0) {
    pct = Math.min(100, Math.round((receivedValue / orderedValue) * 100));
  } else if (totalOrdered > 0) {
    pct = Math.min(100, Math.round((totalReceived / totalOrdered) * 100));
  }

  return (
    <div className="space-y-1.5 min-w-[160px]">
      {singleUom ? (
        <div className="text-[11px] text-espresso-700 leading-snug">
          <span className="font-semibold">
            {totalReceived} / {totalOrdered} {singleUom}
          </span>
          {totalPending > 0 && (
            <span className="text-amber-700 font-semibold"> · {totalPending} {singleUom} pending</span>
          )}
        </div>
      ) : (
        <div className="text-[11px] text-espresso-700 leading-snug">
          {items.slice(0, 2).map((line) => {
            const uom = line.product?.unitOfMeasure || 'Units';
            return (
              <div key={line._id || line.product?._id} className="truncate">
                {line.product?.name || 'Item'}:{' '}
                <b>
                  {line.receivedQuantity || 0}/{line.orderedQuantity} {uom}
                </b>
              </div>
            );
          })}
          {items.length > 2 && (
            <div className="text-[10px] text-espresso-500">+{items.length - 2} more lines</div>
          )}
        </div>
      )}

      <div className="flex items-center gap-2">
        <div className="flex-1 h-1.5 rounded-full bg-espresso-100 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${
              pct >= 100 ? 'bg-emerald-600' : pct > 0 ? 'bg-brand-500' : 'bg-espresso-200'
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>
        <span className="text-[10px] font-bold text-espresso-600 tabular-nums w-8 text-right">
          {pct}%
        </span>
      </div>
    </div>
  );
}
