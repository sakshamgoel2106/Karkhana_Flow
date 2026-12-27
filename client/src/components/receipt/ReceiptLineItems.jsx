import React from 'react';
import { Plus, Trash2, Barcode, Hash, Calendar } from 'lucide-react';
import { isFractionalUnit } from '../../lib/api';

export default function ReceiptLineItems({
  mode = 'direct', // 'po' | 'direct'
  items = [],
  products = [],
  barcodeScan = '',
  onChangeBarcodeScan,
  onScanBarcode,
  onAddLine,
  onRemoveLine,
  onUpdateLine,
  disabled = false,
}) {
  const handleQuantityChange = (idx, rawVal) => {
    const line = items[idx];
    const prod = products.find((p) => p._id === (line.product?._id || line.product));
    const tracking = line.trackingMode || prod?.trackingMode || 'QUANTITY';

    const updates = { quantity: rawVal };
    const numQty = Number(rawVal) || 0;

    if (tracking === 'SERIAL') {
      const targetLen = Math.max(0, Math.floor(numQty));
      const existing = line.serialNumbers || [];
      updates.serialNumbers = Array.from({ length: targetLen }, (_, sIdx) => existing[sIdx] || '');
    } else if (tracking === 'LOT_BATCH') {
      const existingLots = line.lotAllocations || [];
      if (existingLots.length <= 1) {
        const first = existingLots[0] || {
          lotNumber: line.lotNumber || '',
          expiryDate: line.expiryDate || '',
          quantity: numQty,
        };
        updates.lotAllocations = numQty > 0 ? [{ ...first, quantity: numQty }] : [];
      }
    }
    onUpdateLine(idx, updates);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-espresso-950">
            {mode === 'po' ? 'Purchase Order Receiving Lines' : 'Direct Receipt Line Items'}
          </h3>
          <p className="text-[11px] text-espresso-500">
            {mode === 'po'
              ? 'Enter actual quantities received (0 skips a line; cannot exceed remaining PO quantity).'
              : 'Add received products, quantities, FIFO unit costs, and tracking details.'}
          </p>
        </div>

        {mode === 'direct' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Barcode className="w-3.5 h-3.5 text-espresso-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                disabled={disabled}
                value={barcodeScan}
                onChange={(e) => onChangeBarcodeScan(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    onScanBarcode();
                  }
                }}
                placeholder="Scan SKU or Barcode..."
                className="h-9 pl-8 pr-2.5 bg-white border border-espresso-200 rounded-xl text-xs text-espresso-900 focus:outline-none focus:border-brand-500"
              />
            </div>
            <button
              type="button"
              disabled={disabled}
              onClick={onAddLine}
              className="h-9 px-3.5 rounded-xl bg-espresso-900 hover:bg-espresso-800 text-white text-xs font-bold inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Add Item
            </button>
          </div>
        )}
      </div>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-espresso-300 bg-espresso-50/50 p-8 text-center text-xs text-espresso-500">
          {mode === 'po'
            ? 'Select a purchase order above to load its remaining items.'
            : 'No products added yet. Click "Add Item" or scan a barcode.'}
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((line, idx) => {
            const prod = products.find((p) => p._id === (line.product?._id || line.product));
            const tracking = line.trackingMode || prod?.trackingMode || 'QUANTITY';
            const uom = line.unitOfMeasure || prod?.unitOfMeasure || 'Units';
            const allowFraction = isFractionalUnit(uom) && tracking !== 'SERIAL';
            const lineVal = (Number(line.quantity) || 0) * (Number(line.unitCost) || 0);

            return (
              <div
                key={line.purchaseOrderItemId || idx}
                className="rounded-2xl border border-espresso-200/80 bg-white p-4 space-y-3"
              >
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                  {/* Product */}
                  <div className="md:col-span-5 space-y-1">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-espresso-500">
                      Product
                    </label>
                    {mode === 'po' ? (
                      <div className="p-2.5 rounded-xl bg-espresso-50 border border-espresso-200/80">
                        <div className="font-bold text-xs text-espresso-950">
                          {line.productName || prod?.name || 'Product'}
                        </div>
                        <div className="text-[11px] text-espresso-500 flex flex-wrap gap-2 mt-0.5">
                          <span className="font-mono">{line.sku || prod?.sku}</span>
                          <span>· Tracking: {tracking}</span>
                          <span>
                            · Ordered: <b>{line.orderedQuantity}</b> · Received:{' '}
                            <b>{line.previouslyReceived}</b> · Remaining:{' '}
                            <b className="text-amber-700">
                              {line.outstandingQuantity} {uom}
                            </b>
                          </span>
                        </div>
                      </div>
                    ) : (
                      <select
                        required
                        disabled={disabled}
                        value={line.product || ''}
                        onChange={(e) => {
                          const picked = products.find((p) => p._id === e.target.value);
                          const nextTracking = picked?.trackingMode || 'QUANTITY';
                          onUpdateLine(idx, {
                            product: e.target.value,
                            trackingMode: nextTracking,
                            unitOfMeasure: picked?.unitOfMeasure || 'Units',
                            unitCost: picked?.costPrice ?? 0,
                            serialNumbers:
                              nextTracking === 'SERIAL'
                                ? Array.from(
                                    { length: Math.max(0, Math.floor(Number(line.quantity) || 1)) },
                                    () => ''
                                  )
                                : [],
                            lotAllocations:
                              nextTracking === 'LOT_BATCH'
                                ? [{ lotNumber: '', expiryDate: '', quantity: Number(line.quantity) || 1 }]
                                : [],
                          });
                        }}
                        className="w-full h-10 px-3 bg-white border border-espresso-200 rounded-xl text-xs text-espresso-900"
                      >
                        <option value="">Select product...</option>
                        {products.map((p) => (
                          <option key={p._id} value={p._id}>
                            {p.name} ({p.sku}) [{p.trackingMode || 'QUANTITY'}]
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  {/* Receive Quantity */}
                  <div className="md:col-span-3 space-y-1">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-espresso-500">
                      {mode === 'po' ? `Receive Now (${uom})` : `Quantity (${uom})`}
                    </label>
                    <input
                      type="number"
                      min={mode === 'po' ? 0 : allowFraction ? '0.0001' : 1}
                      max={mode === 'po' ? line.outstandingQuantity : undefined}
                      step={tracking === 'SERIAL' ? 1 : allowFraction ? 'any' : 1}
                      disabled={disabled}
                      value={line.quantity}
                      onChange={(e) => handleQuantityChange(idx, e.target.value)}
                      className="w-full h-10 px-3 bg-white border border-espresso-200 rounded-xl font-mono text-xs text-espresso-900"
                    />
                  </div>

                  {/* Unit Cost */}
                  <div className="md:col-span-2 space-y-1">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-espresso-500">
                      Unit Cost (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      disabled={disabled}
                      value={line.unitCost}
                      onChange={(e) => onUpdateLine(idx, { unitCost: e.target.value })}
                      className="w-full h-10 px-3 bg-white border border-espresso-200 rounded-xl font-mono text-xs text-espresso-900"
                    />
                  </div>

                  {/* Line Total + Remove */}
                  <div className="md:col-span-2 flex items-center justify-between gap-2 h-10">
                    <div className="text-right flex-1">
                      <span className="text-[10px] text-espresso-400 block">Line Value</span>
                      <strong className="font-mono text-xs text-espresso-950">
                        ₹{lineVal.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                      </strong>
                    </div>
                    {mode === 'direct' && items.length > 1 && (
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => onRemoveLine(idx)}
                        className="p-2 text-rose-600 hover:bg-rose-50 rounded-lg"
                        title="Remove line"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Serial Tracking Capture */}
                {tracking === 'SERIAL' && Number(line.quantity) > 0 && (
                  <div className="p-3 rounded-xl bg-espresso-50/70 border border-espresso-200/70 space-y-2">
                    <span className="text-[11px] font-bold text-espresso-700 inline-flex items-center gap-1">
                      <Hash className="w-3.5 h-3.5 text-brand-600" />
                      Enter {Math.floor(Number(line.quantity))} unique serial number(s):
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                      {Array.from({ length: Math.max(0, Math.floor(Number(line.quantity) || 0)) }).map(
                        (_, sIdx) => (
                          <input
                            key={sIdx}
                            type="text"
                            disabled={disabled}
                            placeholder={`Serial #${sIdx + 1}`}
                            value={(line.serialNumbers || [])[sIdx] || ''}
                            onChange={(e) => {
                              const nextSerials = [...(line.serialNumbers || [])];
                              nextSerials[sIdx] = e.target.value;
                              onUpdateLine(idx, { serialNumbers: nextSerials });
                            }}
                            className="h-9 px-2.5 bg-white border border-espresso-200 rounded-lg font-mono text-xs"
                          />
                        )
                      )}
                    </div>
                  </div>
                )}

                {/* Lot / Batch Tracking Capture */}
                {tracking === 'LOT_BATCH' && Number(line.quantity) > 0 && (
                  <div className="p-3 rounded-xl bg-espresso-50/70 border border-espresso-200/70 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-espresso-700 inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-brand-600" />
                        Lot &amp; Expiry Details
                      </span>
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => {
                          const lots = [...(line.lotAllocations || [])];
                          lots.push({ lotNumber: '', expiryDate: '', quantity: 1 });
                          onUpdateLine(idx, { lotAllocations: lots });
                        }}
                        className="text-[11px] font-bold text-brand-600 hover:underline"
                      >
                        + Split Lot
                      </button>
                    </div>
                    {(line.lotAllocations?.length
                      ? line.lotAllocations
                      : [{ lotNumber: line.lotNumber || '', expiryDate: line.expiryDate || '', quantity: Number(line.quantity) || 1 }]
                    ).map((lot, lIdx) => (
                      <div key={lIdx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                        <div className="sm:col-span-5">
                          <input
                            type="text"
                            disabled={disabled}
                            placeholder="Supplier Lot # (e.g. LOT-2026-A)"
                            value={lot.lotNumber || ''}
                            onChange={(e) => {
                              const base = line.lotAllocations?.length
                                ? [...line.lotAllocations]
                                : [{ lotNumber: '', expiryDate: '', quantity: Number(line.quantity) || 1 }];
                              base[lIdx] = { ...base[lIdx], lotNumber: e.target.value };
                              onUpdateLine(idx, {
                                lotAllocations: base,
                                lotNumber: base[0]?.lotNumber || '',
                              });
                            }}
                            className="w-full h-9 px-2.5 bg-white border border-espresso-200 rounded-lg font-mono text-xs"
                          />
                        </div>
                        <div className="sm:col-span-4">
                          <input
                            type="date"
                            disabled={disabled}
                            value={lot.expiryDate ? String(lot.expiryDate).slice(0, 10) : ''}
                            onChange={(e) => {
                              const base = line.lotAllocations?.length
                                ? [...line.lotAllocations]
                                : [{ lotNumber: '', expiryDate: '', quantity: Number(line.quantity) || 1 }];
                              base[lIdx] = { ...base[lIdx], expiryDate: e.target.value };
                              onUpdateLine(idx, {
                                lotAllocations: base,
                                expiryDate: base[0]?.expiryDate || '',
                              });
                            }}
                            className="w-full h-9 px-2.5 bg-white border border-espresso-200 rounded-lg text-xs"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            disabled={disabled}
                            value={lot.quantity}
                            onChange={(e) => {
                              const base = line.lotAllocations?.length
                                ? [...line.lotAllocations]
                                : [{ lotNumber: '', expiryDate: '', quantity: Number(line.quantity) || 1 }];
                              base[lIdx] = { ...base[lIdx], quantity: Number(e.target.value) };
                              const total = base.reduce((acc, item) => acc + (Number(item.quantity) || 0), 0);
                              onUpdateLine(idx, { lotAllocations: base, quantity: total });
                            }}
                            className="w-full h-9 px-2.5 bg-white border border-espresso-200 rounded-lg font-mono text-xs"
                          />
                        </div>
                        <div className="sm:col-span-1 text-right">
                          {(line.lotAllocations || []).length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                const remaining = (line.lotAllocations || []).filter((_, i) => i !== lIdx);
                                const total = remaining.reduce((acc, it) => acc + (Number(it.quantity) || 0), 0);
                                onUpdateLine(idx, { lotAllocations: remaining, quantity: total });
                              }}
                              className="p-1.5 text-rose-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
