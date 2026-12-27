import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X, Receipt, CheckCircle2, Truck, MapPin, Calendar, RefreshCw
} from 'lucide-react';
import toast from 'react-hot-toast';
import api, { parseApiError, focusFirstError } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import {
  calculateInvoiceTotals,
  computePlaceOfSupply,
  formatINR,
  validateCustomerForm,
} from '../lib/invoiceUtils';
import InvoiceLineItemsTable from './InvoiceLineItemsTable';
import CustomerAddressSection from './sales/CustomerAddressSection';

const defaultCustomer = () => ({
  customerType: 'BUSINESS',
  gstRegistrationStatus: 'UNREGISTERED',
  companyName: '',
  name: '',
  contactName: '',
  email: '',
  phone: '',
  gstin: '',
  sameAsBilling: true,
  address: {
    street: '',
    line2: '',
    landmark: '',
    city: '',
    district: '',
    state: '',
    stateCode: '',
    pincode: '',
    country: 'India',
  },
  shippingAddress: {
    street: '',
    line2: '',
    landmark: '',
    city: '',
    district: '',
    state: '',
    stateCode: '',
    pincode: '',
    country: 'India',
  },
});

const createDefaultDueDate = (days = 15) =>
  new Date(Date.now() + Number(days || 15) * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

const CreateInvoiceModal = ({ isOpen, onClose, onSuccess }) => {
  const { company } = useAuth();
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [products, setProducts] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [stockMap, setStockMap] = useState({});

  const [customer, setCustomer] = useState(defaultCustomer());
  const [sourceWarehouse, setSourceWarehouse] = useState('');
  const [items, setItems] = useState([
    { product: '', name: '', sku: '', hsnCode: '', unitOfMeasure: 'Units', quantity: 1, unitPrice: 0, taxRate: 18, discount: 0 },
  ]);
  const [isInterStateOverride, setIsInterStateOverride] = useState(null);
  const [shippingCharge, setShippingCharge] = useState(0);
  const [otherCharges, setOtherCharges] = useState(0);
  const [discountTotal, setDiscountTotal] = useState(0);
  const [autoRoundOff, setAutoRoundOff] = useState(false);
  const [dueDate, setDueDate] = useState(createDefaultDueDate(15));
  const [deductStock, setDeductStock] = useState(true);
  const [markPaid, setMarkPaid] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [paymentReference, setPaymentReference] = useState('');
  const [notes, setNotes] = useState('Thank you for your business.');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [timedOut, setTimedOut] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const formRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      const dueDays = company?.billingSettings?.defaultPaymentTermsDays ?? 15;
      setCustomer(defaultCustomer());
      setItems([
        { product: '', name: '', sku: '', hsnCode: '', unitOfMeasure: 'Units', quantity: 1, unitPrice: 0, taxRate: 18, discount: 0 },
      ]);
      setIsInterStateOverride(null);
      setShippingCharge(0);
      setOtherCharges(0);
      setDiscountTotal(0);
      setAutoRoundOff(false);
      setDueDate(createDefaultDueDate(dueDays));
      setDeductStock(true);
      setMarkPaid(false);
      setPaymentMethod('UPI');
      setPaymentReference('');
      setNotes(company?.billingSettings?.defaultNotes || 'Thank you for your business.');
      setFormError(null);
      setFieldErrors({});
      setTimedOut(false);
      setIdempotencyKey(`kf-inv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
      loadDependencies();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !sourceWarehouse) {
      setStockMap({});
      return;
    }
    api
      .get(`/inventory/stock?warehouse=${sourceWarehouse}`)
      .then((res) => {
        const map = {};
        (res.data || []).forEach((s) => {
          if (s.product?._id) {
            map[s.product._id] = Math.max(0, (Number(s.quantity) || 0) - (Number(s.reservedQuantity) || 0));
          }
        });
        setStockMap(map);
      })
      .catch(() => setStockMap({}));
  }, [isOpen, sourceWarehouse]);

  const loadDependencies = async () => {
    try {
      setLoadingInitial(true);
      const [prodRes, whRes] = await Promise.all([
        api.get('/products'),
        api.get('/warehouses?activeOnly=true'),
      ]);
      setProducts(prodRes.data || []);
      const whList = whRes.data || [];
      setWarehouses(whList);
      if (whList.length > 0) {
        setSourceWarehouse((prev) => prev || whList[0]._id);
      }
    } catch (err) {
      const parsed = parseApiError(err, { fallback: 'Failed to load products or warehouses.' });
      setFormError(parsed.message);
    } finally {
      setLoadingInitial(false);
    }
  };

  const handleProductSelect = (index, productId) => {
    const selected = products.find((p) => p._id === productId);
    const updated = [...items];
    if (selected) {
      updated[index] = {
        ...updated[index],
        product: selected._id,
        name: selected.name,
        sku: selected.sku || '',
        hsnCode: selected.hsnCode || '',
        unitOfMeasure: selected.unitOfMeasure || 'Units',
        unitPrice: selected.prices?.[0]?.amount ?? 0,
        taxRate: updated[index].taxRate ?? 18,
      };
    } else {
      updated[index] = {
        ...updated[index],
        product: '',
        name: '',
        sku: '',
        hsnCode: '',
        unitPrice: 0,
      };
    }
    setItems(updated);
  };

  const handleItemChange = (index, field, value) => {
    const updated = [...items];
    updated[index] = { ...updated[index], [field]: value };
    setItems(updated);
  };

  const handleBarcodeMatch = (matched) => {
    const existingIdx = items.findIndex((i) => i.product === matched._id);
    if (existingIdx !== -1 && matched.trackingMode === 'QUANTITY') {
      const updated = [...items];
      updated[existingIdx] = {
        ...updated[existingIdx],
        quantity: Number(updated[existingIdx].quantity || 0) + 1,
      };
      setItems(updated);
      toast.success(`Incremented ${matched.name} (${matched.sku})`);
      return true;
    }

    const blankIdx = items.findIndex((i) => !i.product);
    const nextRow = {
      product: matched._id,
      name: matched.name,
      sku: matched.sku || '',
      hsnCode: matched.hsnCode || '',
      unitOfMeasure: matched.unitOfMeasure || 'Units',
      quantity: 1,
      unitPrice: matched.prices?.[0]?.amount ?? 0,
      taxRate: 18,
      discount: 0,
    };
    if (blankIdx !== -1) {
      const updated = [...items];
      updated[blankIdx] = nextRow;
      setItems(updated);
    } else {
      setItems([...items, nextRow]);
    }
    toast.success(`Added ${matched.name} (${matched.sku})`);
    return true;
  };

  const addItemRow = () => {
    setItems([
      ...items,
      { product: '', name: '', sku: '', hsnCode: '', unitOfMeasure: 'Units', quantity: 1, unitPrice: 0, taxRate: 18, discount: 0 },
    ]);
  };

  const removeItemRow = (index) => {
    if (items.length === 1) {
      setFormError('Bill must contain at least one item.');
      return;
    }
    setItems(items.filter((_, i) => i !== index));
  };

  const pos = useMemo(
    () =>
      computePlaceOfSupply({
        company: company || {},
        customer,
        isInterState: isInterStateOverride,
      }),
    [company, customer, isInterStateOverride]
  );

  const totals = useMemo(
    () =>
      calculateInvoiceTotals(items, pos.isInterState, shippingCharge, discountTotal, {
        otherCharges,
        useUtgst: pos.useUtgst,
        autoRoundOff,
      }),
    [items, pos.isInterState, pos.useUtgst, shippingCharge, discountTotal, otherCharges, autoRoundOff]
  );

  const checkStatusAfterTimeout = async () => {
    if (!idempotencyKey) return;
    setCheckingStatus(true);
    try {
      const res = await api.get('/invoices');
      const found = (res.data || []).find((inv) => inv.idempotencyKey === idempotencyKey);
      if (found) {
        toast.success(`Invoice ${found.invoiceNumber} was already created on the server.`);
        onSuccess?.(found);
        onClose();
        return;
      }
      setTimedOut(false);
      setFormError('No matching invoice was saved. You may review and submit again.');
    } catch (err) {
      setFormError(parseApiError(err, { fallback: 'Unable to check invoice status right now.' }).message);
    } finally {
      setCheckingStatus(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (timedOut) {
      setFormError('Previous request timed out. Check invoice status before submitting again.');
      return;
    }

    const errors = validateCustomerForm(customer, { requireShippingAddress: false });
    if (deductStock && !sourceWarehouse) {
      errors.sourceWarehouse = 'Select a dispatch warehouse to deduct stock.';
    }
    if (!items.length || items.some((i) => !i.product || Number(i.quantity) <= 0)) {
      errors.items = 'Select valid products with positive quantity on all rows.';
    }
    if (deductStock && sourceWarehouse) {
      for (const item of items) {
        if (!item.product) continue;
        const avail = stockMap[item.product] ?? 0;
        if (Number(item.quantity) > avail) {
          errors.items = `Only ${avail} unit(s) available for "${item.name || 'Product'}" at the selected warehouse.`;
          break;
        }
      }
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setFormError(Object.values(errors)[0]);
      focusFirstError(errors, formRef);
      return;
    }

    try {
      setSubmitting(true);
      setFormError(null);
      setFieldErrors({});
      const payload = {
        customer,
        sourceWarehouse: sourceWarehouse || undefined,
        items: items.map((i) => ({
          product: i.product,
          name: i.name,
          sku: i.sku,
          hsnCode: i.hsnCode,
          unitOfMeasure: i.unitOfMeasure,
          quantity: Number(i.quantity),
          unitPrice: Number(i.unitPrice),
          taxRate: Number(i.taxRate),
          discount: Number(i.discount || 0),
        })),
        isInterState: pos.isInterState,
        shippingCharge: Number(shippingCharge) || 0,
        otherCharges: Number(otherCharges) || 0,
        discountTotal: Number(discountTotal) || 0,
        autoRoundOff,
        dueDate,
        status: markPaid ? 'PAID' : 'SENT',
        paymentMethod: markPaid ? paymentMethod : 'PENDING',
        paymentReference: markPaid ? paymentReference : '',
        notes,
        deductStock,
        idempotencyKey,
      };

      const res = await api.post('/invoices', payload);
      toast.success(`Invoice ${res.data.invoiceNumber} generated successfully!`);
      onSuccess?.(res.data);
      onClose();
    } catch (err) {
      const parsed = parseApiError(err, { fallback: 'Failed to create invoice.' });
      setFieldErrors(parsed.fieldErrors || {});
      setFormError(parsed.message);
      if (parsed.isTimeout) setTimedOut(true);
      focusFirstError(parsed.fieldErrors, formRef);
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-espresso-950/75 backdrop-blur-md overflow-y-auto">
      <div className="bg-[#FFFDF9] rounded-3xl shadow-editorial-lg border border-espresso-200 w-full max-w-5xl max-h-[96vh] flex flex-col overflow-hidden my-auto">
        {/* Modal Header */}
        <div className="p-5 sm:p-6 bg-gradient-to-br from-espresso-950 via-espresso-900 to-[#3D1D14] text-cream flex items-center justify-between border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="p-3 rounded-2xl bg-brand-500/20 text-brand-300 border border-brand-400/30">
              <Receipt size={22} />
            </div>
            <div>
              <h2 className="text-lg font-black tracking-tight">Create Customer Invoice & Bill</h2>
              <p className="text-xs text-cream/75 mt-0.5">
                Issue Indian GST Tax Invoices with optional immediate warehouse dispatch.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-2xl text-cream/70 hover:text-cream hover:bg-white/10 transition-colors"
            aria-label="Close modal"
          >
            <X size={20} />
          </button>
        </div>

        {/* Form Body */}
        <form ref={formRef} noValidate onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 sm:p-7 space-y-6">
          {formError && (
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex flex-wrap items-center justify-between gap-2">
              <span>{formError}</span>
              {timedOut && (
                <button
                  type="button"
                  disabled={checkingStatus}
                  onClick={checkStatusAfterTimeout}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-rose-300 text-rose-700 font-bold"
                >
                  <RefreshCw size={12} className={checkingStatus ? 'animate-spin' : ''} />
                  {checkingStatus ? 'Checking...' : 'Check Invoice Status'}
                </button>
              )}
            </div>
          )}

          {loadingInitial ? (
            <div className="py-12 text-center text-xs text-espresso-500">Loading catalog & warehouses...</div>
          ) : (
            <>
              <CustomerAddressSection
                customer={customer}
                onChange={setCustomer}
                fieldErrors={fieldErrors}
                setFieldErrors={setFieldErrors}
                showShipping
                deliveryMode={deductStock ? 'SHIPPING' : 'PICKUP'}
                compact
              />

              {/* Dispatch Hub, Due Date & Tax Mode */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-espresso-50/70 p-4 sm:p-5 rounded-2xl border border-espresso-200">
                <div>
                  <label className="block text-xs font-bold text-espresso-700 mb-1 flex items-center gap-1.5">
                    <MapPin size={14} className="text-brand-600" /> Dispatch Warehouse {deductStock ? '*' : ''}
                  </label>
                  <select
                    name="sourceWarehouse"
                    value={sourceWarehouse}
                    onChange={(e) => {
                      setFieldErrors((p) => ({ ...p, sourceWarehouse: undefined }));
                      setSourceWarehouse(e.target.value);
                    }}
                    className={`w-full px-3 py-2 border rounded-xl text-xs bg-white font-semibold text-espresso-900 ${
                      fieldErrors.sourceWarehouse ? 'border-red-400' : 'border-espresso-200'
                    }`}
                  >
                    <option value="">-- Select Dispatch Hub --</option>
                    {warehouses.map((wh) => (
                      <option key={wh._id} value={wh._id}>
                        {wh.name} ({wh.code})
                      </option>
                    ))}
                  </select>
                  {fieldErrors.sourceWarehouse && (
                    <p className="mt-1 text-[11px] font-semibold text-red-600">{fieldErrors.sourceWarehouse}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-espresso-700 mb-1 flex items-center gap-1.5">
                    <Calendar size={14} className="text-brand-600" /> Payment Due Date
                  </label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-3 py-2 border border-espresso-200 rounded-xl text-xs bg-white font-mono"
                  />
                </div>

                <div className="flex flex-col justify-end">
                  <label className="flex items-center gap-2 cursor-pointer bg-white p-2.5 border border-espresso-200 rounded-xl hover:bg-espresso-50">
                    <input
                      type="checkbox"
                      checked={pos.isInterState}
                      onChange={(e) => setIsInterStateOverride(e.target.checked)}
                      className="rounded text-brand-600 focus:ring-brand-500"
                    />
                    <span className="text-xs font-bold text-espresso-800">
                      Inter-State Supply (IGST)
                    </span>
                  </label>
                </div>
              </div>

              {/* Line Items */}
              <InvoiceLineItemsTable
                items={items}
                products={products}
                onProductSelect={handleProductSelect}
                onItemChange={handleItemChange}
                onAddRow={addItemRow}
                onRemoveRow={removeItemRow}
                onBarcodeMatch={handleBarcodeMatch}
                stockMap={deductStock && sourceWarehouse ? stockMap : null}
                showPriceHint
              />

              {/* Bottom Options + Summary */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div className="space-y-4">
                  <div className="p-4 rounded-2xl bg-espresso-50 border border-espresso-200 flex items-start gap-3">
                    <input
                      type="checkbox"
                      id="deductStockToggle"
                      checked={deductStock}
                      onChange={(e) => setDeductStock(e.target.checked)}
                      className="mt-1 rounded text-brand-600 focus:ring-brand-500"
                    />
                    <label htmlFor="deductStockToggle" className="cursor-pointer text-xs text-espresso-700">
                      <div className="font-black text-espresso-950 flex items-center gap-1.5">
                        <Truck size={15} className="text-brand-600" /> Deduct Stock Automatically (Create Delivery)
                      </div>
                      <p className="text-espresso-500 mt-0.5 leading-relaxed">
                        Creates and validates a warehouse Delivery atomically with the invoice using available stock.
                      </p>
                    </label>
                  </div>

                  <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-3">
                    <label className="flex items-center gap-2 cursor-pointer text-xs">
                      <input
                        type="checkbox"
                        checked={markPaid}
                        onChange={(e) => setMarkPaid(e.target.checked)}
                        className="rounded text-emerald-600 focus:ring-emerald-500"
                      />
                      <span className="font-black text-emerald-950 flex items-center gap-1">
                        <CheckCircle2 size={15} className="text-emerald-600" /> Record Immediate Full Payment
                      </span>
                    </label>
                    {markPaid && (
                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <div>
                          <label className="block text-[11px] font-bold text-espresso-700 mb-1">Method</label>
                          <select
                            value={paymentMethod}
                            onChange={(e) => setPaymentMethod(e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-espresso-200 rounded-xl text-xs bg-white font-semibold"
                          >
                            <option value="UPI">UPI</option>
                            <option value="BANK_TRANSFER">Bank Transfer</option>
                            <option value="NEFT">NEFT</option>
                            <option value="RTGS">RTGS</option>
                            <option value="IMPS">IMPS</option>
                            <option value="CASH">Cash</option>
                            <option value="CREDIT_CARD">Card</option>
                            <option value="CHEQUE">Cheque</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-espresso-700 mb-1">UTR / Ref</label>
                          <input
                            type="text"
                            placeholder="Optional Ref #"
                            value={paymentReference}
                            onChange={(e) => setPaymentReference(e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-espresso-200 rounded-xl text-xs bg-white font-mono"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-espresso-700 mb-1">Invoice Notes</label>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      className="w-full px-3 py-2 border border-espresso-200 rounded-xl text-xs bg-white"
                    />
                  </div>
                </div>

                <div className="bg-espresso-50 p-5 rounded-2xl border border-espresso-200 space-y-2 text-xs">
                  <div className="flex justify-between text-espresso-600">
                    <span>Taxable Subtotal:</span>
                    <span className="font-bold text-espresso-900 font-mono">{formatINR(totals.subtotal)}</span>
                  </div>
                  {pos.isInterState ? (
                    <div className="flex justify-between text-espresso-600">
                      <span>IGST:</span>
                      <span className="font-bold text-espresso-900 font-mono">{formatINR(totals.igst)}</span>
                    </div>
                  ) : (
                    <>
                      <div className="flex justify-between text-espresso-600">
                        <span>CGST:</span>
                        <span className="font-bold text-espresso-900 font-mono">{formatINR(totals.cgst)}</span>
                      </div>
                      <div className="flex justify-between text-espresso-600">
                        <span>{pos.useUtgst ? 'UTGST' : 'SGST'}:</span>
                        <span className="font-bold text-espresso-900 font-mono">
                          {formatINR(pos.useUtgst ? totals.utgst : totals.sgst)}
                        </span>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between items-center text-espresso-600 pt-1">
                    <span>Shipping (₹):</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={shippingCharge}
                      onChange={(e) => setShippingCharge(e.target.value)}
                      className="w-24 px-2.5 py-1 border border-espresso-200 rounded-lg text-right font-mono bg-white font-bold"
                    />
                  </div>
                  <div className="flex justify-between items-center text-espresso-600">
                    <span>Other Charges (₹):</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={otherCharges}
                      onChange={(e) => setOtherCharges(e.target.value)}
                      className="w-24 px-2.5 py-1 border border-espresso-200 rounded-lg text-right font-mono bg-white font-bold"
                    />
                  </div>
                  <div className="flex justify-between items-center text-espresso-600">
                    <span>Invoice Discount (₹):</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={discountTotal}
                      onChange={(e) => setDiscountTotal(e.target.value)}
                      className="w-24 px-2.5 py-1 border border-espresso-200 rounded-lg text-right font-mono bg-white font-bold"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-[11px] font-semibold text-espresso-700 pt-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoRoundOff}
                      onChange={(e) => setAutoRoundOff(e.target.checked)}
                      className="rounded text-brand-600"
                    />
                    Auto round-off Grand Total
                  </label>

                  <div className="border-t-2 border-espresso-900 pt-3 flex justify-between items-baseline">
                    <span className="text-sm font-black text-espresso-950">Grand Total:</span>
                    <span className="text-xl font-black text-brand-700 font-mono">
                      {formatINR(totals.grandTotal)}
                    </span>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* Footer Actions */}
          <div className="border-t border-espresso-200 pt-4 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-espresso-200 rounded-xl text-xs font-semibold text-espresso-700 hover:bg-espresso-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || loadingInitial}
              className="bg-brand-600 hover:bg-brand-700 text-cream px-5 py-2.5 rounded-xl text-xs font-bold shadow-terracotta disabled:opacity-50"
            >
              {submitting ? 'Generating Invoice...' : 'Generate & Issue Invoice'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default CreateInvoiceModal;
