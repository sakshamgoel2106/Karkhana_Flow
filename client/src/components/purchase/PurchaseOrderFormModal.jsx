import React, { useState, useEffect, useRef } from 'react';
import { X, Plus, Trash2, Check, Loader2, AlertTriangle } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { parseApiError } from '../../lib/api';
import SupplierSelector from './SupplierSelector';
import SupplierFormModal from '../SupplierFormModal';
import { formatPaymentTermsLabel, suggestExpectedDeliveryDate } from '../../lib/supplierUtils';

const createEmptyPoForm = () => ({
  supplier: '',
  destinationWarehouse: '',
  expectedDeliveryDate: '',
  notes: '',
  items: [{ product: '', orderedQuantity: 1, unitCost: 0 }],
});

export default function PurchaseOrderFormModal({
  isOpen,
  editingPo = null,
  prefillSupplierId = '',
  activeSuppliers = [],
  warehouses = [],
  products = [],
  canCreateSupplier = false,
  onSupplierCreated,
  onSaved,
  onClose,
}) {
  const isEdit = Boolean(editingPo?._id);
  const supplierTriggerRef = useRef(null);

  const [form, setForm] = useState(createEmptyPoForm);
  const [expectedDateManual, setExpectedDateManual] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Nested quick supplier creation state (preserves PO state completely)
  const [quickSupplierOpen, setQuickSupplierOpen] = useState(false);
  const [quickInitialName, setQuickInitialName] = useState('');

  useEffect(() => {
    if (!isOpen) {
      setForm(createEmptyPoForm());
      setExpectedDateManual(false);
      setSubmitting(false);
      setError('');
      setQuickSupplierOpen(false);
      setQuickInitialName('');
      return;
    }

    if (editingPo?._id) {
      const supId = editingPo.supplier?._id || editingPo.supplier || '';
      const whId = editingPo.destinationWarehouse?._id || editingPo.destinationWarehouse || '';
      const expStr = editingPo.expectedDeliveryDate
        ? new Date(editingPo.expectedDeliveryDate).toISOString().slice(0, 10)
        : '';
      setForm({
        supplier: supId,
        destinationWarehouse: whId,
        expectedDeliveryDate: expStr,
        notes: editingPo.notes || '',
        items: (editingPo.items || []).map((l) => ({
          product: l.product?._id || l.product || '',
          orderedQuantity: Number(l.orderedQuantity) || 1,
          unitCost: Number(l.unitCost) || 0,
        })),
      });
      setExpectedDateManual(Boolean(expStr));
    } else {
      const initial = createEmptyPoForm();
      if (prefillSupplierId) {
        const picked = activeSuppliers.find((s) => s._id === prefillSupplierId);
        if (picked) {
          initial.supplier = picked._id;
          initial.expectedDeliveryDate = suggestExpectedDeliveryDate(picked.leadTimeDays);
        }
      }
      setForm(initial);
      setExpectedDateManual(false);
    }
    setError('');
  }, [isOpen, editingPo, prefillSupplierId]);

  if (!isOpen) return null;

  const selectedSupplier = activeSuppliers.find((s) => s._id === form.supplier) || null;
  const estimatedPreTaxTotal = form.items.reduce(
    (sum, line) => sum + (Number(line.orderedQuantity) || 0) * (Number(line.unitCost) || 0),
    0
  );

  const handleSelectSupplier = (sup) => {
    setError('');
    setForm((prev) => {
      const suggested = !expectedDateManual
        ? suggestExpectedDeliveryDate(sup?.leadTimeDays)
        : prev.expectedDeliveryDate;
      return {
        ...prev,
        supplier: sup?._id || '',
        expectedDeliveryDate:
          !expectedDateManual && suggested ? suggested : prev.expectedDeliveryDate,
      };
    });
  };

  const handleQuickSupplierSaved = (savedSupplier) => {
    if (onSupplierCreated) onSupplierCreated(savedSupplier);
    if (savedSupplier?.status === 'ACTIVE') {
      handleSelectSupplier(savedSupplier);
    }
    setQuickSupplierOpen(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setError('');

    if (!form.supplier) {
      setError('Select an active supplier before saving this purchase order.');
      supplierTriggerRef.current?.focus();
      return;
    }
    if (!form.destinationWarehouse) {
      setError('Select a destination warehouse.');
      return;
    }
    if (form.items.length === 0 || form.items.some((i) => !i.product || Number(i.orderedQuantity) <= 0)) {
      setError('Each order line requires a product and a positive ordered quantity.');
      return;
    }

    const payload = {
      supplier: form.supplier,
      destinationWarehouse: form.destinationWarehouse,
      expectedDeliveryDate: form.expectedDeliveryDate || null,
      notes: form.notes.trim(),
      items: form.items.map((i) => ({
        product: i.product,
        orderedQuantity: Number(i.orderedQuantity),
        unitCost: Number(i.unitCost || 0),
      })),
    };

    try {
      setSubmitting(true);
      const res = isEdit
        ? await api.put(`/purchase-orders/${editingPo._id}`, payload)
        : await api.post('/purchase-orders', payload);

      toast.success(
        isEdit
          ? `Purchase Order ${res.data.poNumber} updated.`
          : `Purchase Order ${res.data.poNumber} created in DRAFT state.`
      );
      if (onSaved) onSaved(res.data);
      onClose();
    } catch (err) {
      const parsed = parseApiError(err, { fallback: 'Could not save purchase order.' });
      setError(parsed.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-espresso-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="po-modal-title"
      >
        <div className="bg-[#FFFDF9] rounded-3xl shadow-editorial-lg border border-espresso-200 w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden animate-fade-in">
          <div className="px-6 py-4 bg-espresso-950 text-white flex items-center justify-between gap-4 border-b border-espresso-800 shrink-0">
            <div>
              <h3 id="po-modal-title" className="text-base font-extrabold text-white">
                {isEdit ? `Edit Purchase Order (${editingPo.poNumber})` : 'Create Purchase Order (Draft)'}
              </h3>
              <p className="text-xs text-espresso-300 mt-0.5">
                Record supplier commitments. Stock increases only after Goods Receipt validation.
              </p>
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              aria-label="Close purchase order modal"
              className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center shrink-0"
            >
              <X size={16} className="text-white" />
            </button>
          </div>

          <form onSubmit={handleSubmit} noValidate className="flex-1 overflow-y-auto flex flex-col">
            <div className="p-5 sm:p-6 space-y-4 flex-1 text-xs">
              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2 text-xs font-semibold text-red-800"
                >
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <SupplierSelector
                  suppliers={activeSuppliers}
                  value={form.supplier}
                  onChange={handleSelectSupplier}
                  canCreateSupplier={canCreateSupplier}
                  onRequestAddSupplier={(prefillName) => {
                    setQuickInitialName(prefillName || '');
                    setQuickSupplierOpen(true);
                  }}
                  triggerRef={supplierTriggerRef}
                  disabled={submitting}
                />

                <div className="space-y-1.5">
                  <label
                    htmlFor="po-warehouse"
                    className="block text-xs font-bold text-espresso-800"
                  >
                    Destination Warehouse <span className="text-brand-600">*</span>
                  </label>
                  <select
                    id="po-warehouse"
                    required
                    disabled={submitting}
                    value={form.destinationWarehouse}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, destinationWarehouse: e.target.value }))
                    }
                    className="w-full h-10 border border-espresso-200 rounded-xl px-3 bg-white text-espresso-900 text-xs focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
                  >
                    <option value="">Select active warehouse...</option>
                    {warehouses.map((w) => (
                      <option key={w._id} value={w._id}>
                        {w.name} ({w.code})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="po-expected-date"
                    className="block text-xs font-bold text-espresso-800"
                  >
                    Expected Delivery Date
                  </label>
                  <input
                    id="po-expected-date"
                    type="date"
                    disabled={submitting}
                    value={form.expectedDeliveryDate}
                    onChange={(e) => {
                      setExpectedDateManual(Boolean(e.target.value));
                      setForm((p) => ({ ...p, expectedDeliveryDate: e.target.value }));
                    }}
                    className="w-full h-10 border border-espresso-200 rounded-xl px-3 bg-white text-espresso-900 text-xs focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
                  />
                  {selectedSupplier?.leadTimeDays !== null &&
                    selectedSupplier?.leadTimeDays !== undefined && (
                      <p className="text-[11px] text-espresso-500">
                        Suggested from {selectedSupplier.leadTimeDays}-day supplier lead time (editable).
                      </p>
                    )}
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="po-notes" className="block text-xs font-bold text-espresso-800">
                    Order Notes
                  </label>
                  <input
                    id="po-notes"
                    type="text"
                    disabled={submitting}
                    placeholder="Delivery instructions or reference notes..."
                    value={form.notes}
                    onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                    className="w-full h-10 border border-espresso-200 rounded-xl px-3 bg-white text-espresso-900 text-xs focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
                  />
                </div>
              </div>

              {selectedSupplier && (
                <div className="p-3 rounded-xl bg-espresso-50 border border-espresso-200/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-espresso-700">
                  <div>
                    <strong className="text-espresso-950">{selectedSupplier.name}</strong>
                    {selectedSupplier.contactPerson && ` • ${selectedSupplier.contactPerson}`}
                    {selectedSupplier.phone && ` • ${selectedSupplier.phone}`}
                    {selectedSupplier.email && ` • ${selectedSupplier.email}`}
                  </div>
                  <span className="font-bold text-brand-700">
                    Payment Terms: {formatPaymentTermsLabel(selectedSupplier)}
                  </span>
                </div>
              )}

              {/* Order Lines */}
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-espresso-800">Order Lines</span>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((p) => ({
                        ...p,
                        items: [...p.items, { product: '', orderedQuantity: 1, unitCost: 0 }],
                      }))
                    }
                    className="text-brand-600 font-bold hover:underline inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Line
                  </button>
                </div>

                <div className="space-y-2">
                  {form.items.map((line, idx) => {
                    const lineProduct = products.find((p) => p._id === line.product);
                    const lineValue =
                      (Number(line.orderedQuantity) || 0) * (Number(line.unitCost) || 0);
                    return (
                      <div
                        key={idx}
                        className="grid grid-cols-12 gap-2 items-center bg-espresso-50/70 p-2.5 rounded-xl border border-espresso-200"
                      >
                        <div className="col-span-12 sm:col-span-5">
                          <select
                            required
                            disabled={submitting}
                            value={line.product}
                            onChange={(e) => {
                              const prod = products.find((p) => p._id === e.target.value);
                              const next = [...form.items];
                              next[idx] = {
                                ...next[idx],
                                product: e.target.value,
                                unitCost: prod?.costPrice ?? 0,
                              };
                              setForm((p) => ({ ...p, items: next }));
                            }}
                            className="w-full h-9 border border-espresso-200 rounded-lg px-2 bg-white text-xs"
                          >
                            <option value="">Select Product...</option>
                            {products.map((p) => (
                              <option key={p._id} value={p._id}>
                                {p.name} ({p.sku})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="col-span-4 sm:col-span-2 relative">
                          <input
                            type="number"
                            min="0.0001"
                            step="any"
                            required
                            disabled={submitting}
                            value={line.orderedQuantity}
                            onChange={(e) => {
                              const next = [...form.items];
                              next[idx] = { ...next[idx], orderedQuantity: e.target.value };
                              setForm((p) => ({ ...p, items: next }));
                            }}
                            placeholder="Qty"
                            className="w-full h-9 border border-espresso-200 rounded-lg px-2 font-mono bg-white text-xs"
                          />
                          {lineProduct?.unitOfMeasure && (
                            <span className="text-[10px] text-espresso-500 block mt-0.5">
                              {lineProduct.unitOfMeasure}
                            </span>
                          )}
                        </div>

                        <div className="col-span-4 sm:col-span-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            disabled={submitting}
                            value={line.unitCost}
                            onChange={(e) => {
                              const next = [...form.items];
                              next[idx] = { ...next[idx], unitCost: e.target.value };
                              setForm((p) => ({ ...p, items: next }));
                            }}
                            placeholder="Unit Cost"
                            className="w-full h-9 border border-espresso-200 rounded-lg px-2 font-mono bg-white text-xs"
                          />
                        </div>

                        <div className="col-span-3 sm:col-span-2 text-right font-mono font-bold text-espresso-900">
                          ₹{lineValue.toLocaleString('en-IN')}
                        </div>

                        <div className="col-span-1 text-right">
                          {form.items.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setForm((p) => ({
                                  ...p,
                                  items: p.items.filter((_, i) => i !== idx),
                                }))
                              }
                              className="text-rose-600 hover:bg-rose-50 p-1.5 rounded-lg"
                              title="Remove line"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="sticky bottom-0 px-6 py-4 bg-white border-t border-espresso-200 flex items-center justify-between gap-3 shrink-0">
              <div className="text-xs text-espresso-600">
                Pre-tax Order Value:{' '}
                <strong className="text-sm font-extrabold text-espresso-950">
                  ₹{estimatedPreTaxTotal.toLocaleString('en-IN', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </strong>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onClose}
                  className="h-10 px-4 rounded-xl border border-espresso-200 bg-white text-xs font-bold text-espresso-700 hover:bg-espresso-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-10 px-5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-terracotta inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>{isEdit ? 'Save Changes' : 'Create Purchase Order'}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>

      {/* Reusable Supplier Form Modal in Quick Creation Mode */}
      <SupplierFormModal
        isOpen={quickSupplierOpen}
        mode="quick"
        initialName={quickInitialName}
        returnFocusRef={supplierTriggerRef}
        onClose={() => setQuickSupplierOpen(false)}
        onSaved={handleQuickSupplierSaved}
      />
    </>
  );
}
