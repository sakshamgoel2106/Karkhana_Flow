import React from 'react';

/**
 * Reusable Lot / Batch return quantity allocator for customer returns.
 * Preserves expiry details, remaining returnable balance, and partial-lot selection.
 */
const LotReturnEditor = ({ returnableLots = [], lotAllocations = [], onChange }) => {
  const activeLots = (returnableLots || []).filter((lot) => lot.remainingQuantity > 0);

  if (activeLots.length === 0) {
    return (
      <p className="text-[11px] text-espresso-400 italic">
        All delivered lots for this item have already been returned.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {activeLots.map((lot) => {
        const currentEntry = (lotAllocations || []).find((a) => a.lotNumber === lot.lotNumber);
        return (
          <div
            key={lot.lotNumber}
            className="flex items-center justify-between gap-2 bg-[#FFFDF9] px-2.5 py-1.5 rounded-lg border border-espresso-200"
          >
            <div>
              <span className="font-mono font-bold text-espresso-900">{lot.lotNumber}</span>
              <span className="ml-2 text-[11px] text-espresso-500">
                {lot.expiryDate ? `Exp ${new Date(lot.expiryDate).toISOString().slice(0, 10)}` : ''}
                {lot.expiryDate ? ' • ' : ''}
                Remaining: {lot.remainingQuantity}
              </span>
            </div>
            <input
              type="number"
              min="0"
              max={lot.remainingQuantity}
              step="any"
              value={currentEntry?.quantity ?? 0}
              onChange={(e) => {
                const rawVal = Number(e.target.value);
                const val = Number.isFinite(rawVal)
                  ? Math.max(0, Math.min(lot.remainingQuantity, rawVal))
                  : 0;
                const rest = (lotAllocations || []).filter((a) => a.lotNumber !== lot.lotNumber);
                const nextLots = val > 0
                  ? [...rest, { lotNumber: lot.lotNumber, expiryDate: lot.expiryDate, quantity: val }]
                  : rest;
                onChange(nextLots);
              }}
              className="w-20 border border-espresso-200 rounded px-2 py-1 font-mono text-right bg-espresso-50/50 text-espresso-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </div>
        );
      })}
    </div>
  );
};

export default LotReturnEditor;
