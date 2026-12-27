import React from 'react';
import { Package, Plus, Trash2 } from 'lucide-react';
import { calculateInvoiceLine, formatINR } from '../lib/invoiceUtils';
import BarcodeScanInput from './sales/BarcodeScanInput';

/**
 * Shared Invoice Line-Item Table used by CreateInvoiceModal and EditInvoiceModal.
 */
const InvoiceLineItemsTable = ({
  items,
  products,
  onProductSelect,
  onItemChange,
  onAddRow,
  onRemoveRow,
  onBarcodeMatch = null,
  stockMap = null,
  title = 'Billed Products & Catalog Line Items',
  showPriceHint = false,
}) => {
  return (
    <div className="bg-[#FFFDF9] rounded-3xl border border-espresso-200 shadow-editorial overflow-hidden">
      <div className="p-4 px-5 bg-espresso-50/80 border-b border-espresso-200/80 flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-xs font-black uppercase tracking-wider text-espresso-700 flex items-center gap-2">
          <Package size={15} className="text-brand-600" /> {title}
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          {onBarcodeMatch && (
            <BarcodeScanInput
              products={products}
              onMatchProduct={onBarcodeMatch}
              testId="invoice-barcode-input"
              placeholder="Scan barcode or SKU..."
            />
          )}
          <button
            type="button"
            onClick={onAddRow}
            className="px-3 py-2 rounded-xl bg-brand-50 hover:bg-brand-100 text-brand-700 text-xs font-bold flex items-center gap-1 transition-colors border border-brand-200/70"
          >
            <Plus size={14} /> Add Product Row
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-espresso-100 text-xs">
          <thead className="bg-espresso-50/50 text-espresso-500 font-black uppercase tracking-wider text-[11px]">
            <tr>
              <th className="py-3 px-4 text-left min-w-[220px]">Product / SKU / HSN</th>
              {stockMap && <th className="py-3 px-2 text-center w-20">Avail.</th>}
              <th className="py-3 px-3 text-center w-24">Qty</th>
              <th className="py-3 px-3 text-right w-28">Selling Rate (₹)</th>
              <th className="py-3 px-3 text-center w-22">GST %</th>
              <th className="py-3 px-3 text-right w-22">Disc %</th>
              <th className="py-3 px-4 text-right w-28">Line Total</th>
              <th className="py-3 px-3 text-center w-12"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-espresso-100 bg-[#FFFDF9] font-medium">
            {items.map((item, idx) => {
              const { lineTotal } = calculateInvoiceLine(item);
              const selectedProd = products.find((p) => p._id === item.product);
              const avail = stockMap && item.product ? (stockMap[item.product] ?? 0) : null;
              return (
                <tr key={idx} className="hover:bg-espresso-50/40">
                  <td className="py-2.5 px-4">
                    <select
                      required
                      value={item.product}
                      onChange={(e) => onProductSelect(idx, e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-espresso-200 rounded-xl text-xs bg-white font-semibold text-espresso-900 focus:ring-2 focus:ring-brand-500"
                    >
                      <option value="">-- Choose Product --</option>
                      {products.map((p) => (
                        <option key={p._id} value={p._id}>
                          {p.name} ({p.sku}){showPriceHint ? ` • ₹${p.prices?.[0]?.amount || 0}` : ''}
                        </option>
                      ))}
                    </select>
                    {(selectedProd?.hsnCode || item.hsnCode) && (
                      <div className="mt-1 text-[10px] font-mono text-espresso-500">
                        HSN/SAC: {item.hsnCode || selectedProd?.hsnCode}
                      </div>
                    )}
                  </td>
                  {stockMap && (
                    <td className="py-2.5 px-2 text-center font-mono text-[11px]">
                      {item.product ? (
                        <span
                          className={`px-2 py-0.5 rounded font-bold ${
                            avail >= Number(item.quantity || 0)
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {avail}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                  )}
                  <td className="py-2.5 px-3 text-center">
                    <input
                      type="number"
                      min="0.001"
                      step="any"
                      required
                      value={item.quantity}
                      onChange={(e) => onItemChange(idx, 'quantity', e.target.value)}
                      className="w-20 px-2.5 py-1.5 border border-espresso-200 rounded-xl text-xs text-center font-mono font-bold bg-white focus:ring-2 focus:ring-brand-500"
                    />
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      value={item.unitPrice}
                      onChange={(e) => onItemChange(idx, 'unitPrice', e.target.value)}
                      className="w-24 px-2.5 py-1.5 border border-espresso-200 rounded-xl text-xs text-right font-mono font-bold bg-white focus:ring-2 focus:ring-brand-500"
                    />
                  </td>
                  <td className="py-2.5 px-3 text-center">
                    <select
                      value={item.taxRate}
                      onChange={(e) => onItemChange(idx, 'taxRate', Number(e.target.value))}
                      className="w-20 px-2 py-1.5 border border-espresso-200 rounded-xl text-xs text-center font-mono font-bold bg-white focus:ring-2 focus:ring-brand-500"
                    >
                      <option value={0}>0%</option>
                      <option value={5}>5%</option>
                      <option value={12}>12%</option>
                      <option value={18}>18%</option>
                      <option value={28}>28%</option>
                    </select>
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={item.discount}
                      onChange={(e) => onItemChange(idx, 'discount', e.target.value)}
                      className="w-20 px-2 py-1.5 border border-espresso-200 rounded-xl text-xs text-right font-mono bg-white focus:ring-2 focus:ring-brand-500"
                    />
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono font-black text-espresso-900 tabular-nums">
                    {formatINR(lineTotal)}
                  </td>
                  <td className="py-2.5 px-3 text-center">
                    <button
                      type="button"
                      onClick={() => onRemoveRow(idx)}
                      className="text-espresso-400 hover:text-rose-600 p-1 rounded-lg hover:bg-rose-50 transition-colors"
                      aria-label="Remove item row"
                    >
                      <Trash2 size={15} />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default InvoiceLineItemsTable;
