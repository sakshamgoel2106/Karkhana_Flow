import React, { useState, useEffect, useMemo, useRef } from 'react';
import { X, Receipt, Calendar, Save, Lock } from 'lucide-react';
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

const EditInvoiceModal = ({ isOpen, onClose, invoice, onSuccess }) => {
  const { company } = useAuth();
  const [products, setProducts] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const formRef = useRef(null);

  const [customer, setCustomer] = useState({
    customerType: 'BUSINESS',
    gstRegistrationStatus: 'UNREGISTERED',
    companyName: '',
    name: '',
    contactName: '',
    email: '',
    phone: '',
    gstin: '',
    sameAsBilling: true,
    address: { street: '', line2: '', landmark: '', city: '', district: '', state: '', stateCode: '', pincode: '', country: 'India' },
    shippingAddress: { street: '', line2: '', landmark: '', city: '', district: '', state: '', stateCode: '', pincode: '', country: 'India' },
  });
  const [items, setItems] = useState([]);
  const [isInterState, setIsInterState] = useState(false);
  const [shippingCharge, setShippingCharge] = useState(0);
  const [otherCharges, setOtherCharges] = useState(0);
  const [discountTotal, setDiscountTotal] = useState(0);
  const [dueDate, setDueDate] = useState('');
  const [status, setStatus] = useState('SENT');
  const [notes, setNotes] = useState('');
  const [terms, setTerms] = useState('');

  useEffect(() => {
    if (isOpen && invoice) {
      setFormError(null);
      setFieldErrors({});
      api
        .get('/products')
        .then((res) => setProducts(res.data || []))
        .catch(() => {});

      const c = invoice.customer || {};
      const addr = typeof c.address === 'object' ? c.address : { street: c.address || '' };
      const shipAddr = typeof c.shippingAddress === 'object' ? c.shippingAddress : addr;
      setCustomer({
        customerType: c.customerType || 'BUSINESS',
        gstRegistrationStatus: c.gstRegistrationStatus || (c.gstin ? 'REGISTERED' : 'UNREGISTERED'),
        companyName: c.companyName || c.name || '',
        name: c.name || '',
        contactName: c.contactName || '',
        email: c.email || '',
        phone: c.phone || '',
        gstin: c.gstin || '',
        sameAsBilling: c.sameAsBilling !== false,
        address: {
          street: addr.street || '',
          line2: addr.line2 || '',
          landmark: addr.landmark || '',
          city: addr.city || '',
          district: addr.district || '',
          state: addr.state || '',
          stateCode: addr.stateCode || '',
          pincode: addr.pincode || '',
          country: addr.country || 'India',
        },
        shippingAddress: {
          street: shipAddr.street || addr.street || '',
          line2: shipAddr.line2 || '',
          landmark: shipAddr.landmark || '',
          city: shipAddr.city || addr.city || '',
          district: shipAddr.district || '',
          state: shipAddr.state || addr.state || '',
          stateCode: shipAddr.stateCode || '',
          pincode: shipAddr.pincode || addr.pincode || '',
          country: shipAddr.country || 'India',
        },
      });

      const parsedItems = (invoice.items || []).map((i) => ({
        product: typeof i.product === 'object' ? i.product?._id : i.product,
        name: i.name || '',
        sku: i.sku || '',
        hsnCode: i.hsnCode || i.product?.hsnCode || '',
        unitOfMeasure: i.unitOfMeasure || i.product?.unitOfMeasure || 'Units',
        quantity: i.quantity || 1,
        unitPrice: i.unitPrice ?? 0,
        taxRate: i.taxRate ?? 18,
        discount: i.discount || 0,
      }));
      setItems(parsedItems.length > 0 ? parsedItems : []);
      setIsInterState(Boolean(invoice.isInterState));
      setShippingCharge(invoice.shippingCharge || 0);
      setOtherCharges(invoice.otherCharges || 0);
      setDiscountTotal(invoice.discountTotal || 0);
      setDueDate(invoice.dueDate ? new Date(invoice.dueDate).toISOString().split('T')[0] : '');
      setStatus(invoice.status || 'SENT');
      setNotes(invoice.notes || '');
      setTerms(invoice.terms || '');
    }
  }, [isOpen, invoice]);

  const pos = useMemo(
    () =>
      computePlaceOfSupply({
        company: invoice?.sellerSnapshot || company || {},
        customer,
        isInterState,
      }),
    [invoice?.sellerSnapshot, company, customer, isInterState]
  );

  const totals = useMemo(
    () =>
      calculateInvoiceTotals(items, pos.isInterState, shippingCharge, discountTotal, {
        otherCharges,
        useUtgst: pos.useUtgst,
      }),
    [items, pos.isInterState, pos.useUtgst, shippingCharge, discountTotal, otherCharges]
  );

  const hasSettledPayments = Number(invoice?.paidAmount || 0) > 0 || (invoice?.payments || []).some((p) => p.status === 'SUCCESS');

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
    }
    setItems(updated);
  };

  const handleItemChange = (index, field, value) => {
    const updated = [...items];
    updated[index] = { ...updated[index], [field]: value };
    setItems(updated);
  };

  const addItemRow = () => {
    setItems([
      ...items,
      { product: '', name: '', sku: '', hsnCode: '', unitOfMeasure: 'Units', quantity: 1, unitPrice: 0, taxRate: 18, discount: 0 },
    ]);
  };

  const removeItemRow = (index) => {
    if (items.length === 1) {
      setFormError('Invoice must contain at least one line item.');
      return;
    }
    setItems(items.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const errors = validateCustomerForm(customer, { requireShippingAddress: false });
    if (!items.length || items.some((i) => !i.product || Number(i.quantity) <= 0)) {
      errors.items = 'Select valid products with positive quantity on all rows.';
    }
    if (totals.grandTotal < Number(invoice?.paidAmount || 0)) {
      errors.items = `Grand total (${formatINR(totals.grandTotal)}) cannot be less than already collected payments (${formatINR(invoice.paidAmount)}).`;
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
        items: items.map((item) => ({
          product: item.product,
          name: item.name,
          sku: item.sku,
          hsnCode: item.hsnCode,
          unitOfMeasure: item.unitOfMeasure,
          quantity: Number(item.quantity),
          unitPrice: Number(item.unitPrice),
          taxRate: Number(item.taxRate),
          discount: Number(item.discount || 0),
        })),
        isInterState: pos.isInterState,
        shippingCharge: Number(shippingCharge) || 0,
        otherCharges: Number(otherCharges) || 0,
        discountTotal: Number(discountTotal) || 0,
        dueDate: dueDate || undefined,
        ...(hasSettledPayments ? {} : { status }),
        notes,
        terms,
      };

      const res = await api.put(`/invoices/${invoice._id}`, payload);
      toast.success(`Invoice ${invoice.invoiceNumber} updated!`);
      onSuccess?.(res.data);
      onClose();
    } catch (err) {
      const parsed = parseApiError(err, { fallback: 'Failed to update invoice.' });
      setFieldErrors(parsed.fieldErrors || {});
      setFormError(parsed.message);
      focusFirstError(parsed.fieldErrors, formRef);
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen || !invoice) return null;

  return (
    <div className="fixed inset-0 z-50 bg-espresso-950/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
      <div className="bg-[#FFFDF9] rounded-3xl shadow-editorial-lg border border-espresso-200 w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="bg-gradient-to-br from-espresso-950 via-espresso-900 to-[#3D1D14] text-cream p-5 px-6 flex items-center justify-between border-b border-white/10 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-brand-500/20 border border-brand-400/30">
              <Receipt size={22} className="text-brand-300" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-black tracking-tight">Edit Invoice</h2>
                <span className="text-xs font-mono font-bold bg-brand-500/30 text-brand-200 px-2.5 py-0.5 rounded-full border border-brand-400/30">
                  {invoice.invoiceNumber}
                </span>
              </div>
              <p className="text-[11px] text-cream/75 mt-0.5">
                Update buyer details, billing/shipping addresses, GST slabs, and terms.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-2xl text-cream/70 hover:text-cream hover:bg-white/10"
          >
            <X size={18} />
          </button>
        </div>

        {/* Form Body */}
        <form ref={formRef} noValidate onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 sm:p-7 space-y-6">
          {formError && (
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
              {formError}
            </div>
          )}

          <CustomerAddressSection
            customer={customer}
            onChange={setCustomer}
            fieldErrors={fieldErrors}
            setFieldErrors={setFieldErrors}
            showShipping
            compact
          />

          {/* Settlement Schedule, Tax Mode & Lifecycle Status (PAID blocked from direct override) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-espresso-50/70 p-4 sm:p-5 rounded-2xl border border-espresso-200">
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

            <div>
              <label className="block text-xs font-bold text-espresso-700 mb-1">Invoice Status</label>
              {hasSettledPayments ? (
                <div className="px-3 py-2 border border-espresso-200 rounded-xl text-xs bg-espresso-100 text-espresso-700 font-bold flex items-center gap-1.5">
                  <Lock size={13} /> {invoice.status.replace('_', ' ')} (Controlled by Payments)
                </div>
              ) : (
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  className="w-full px-3 py-2 border border-espresso-200 rounded-xl text-xs bg-white font-bold text-espresso-800"
                >
                  <option value="DRAFT">Draft (Not Issued)</option>
                  <option value="SENT">Sent / Payment Due</option>
                  <option value="OVERDUE">Overdue</option>
                  <option value="CANCELLED">Cancelled / Void</option>
                </select>
              )}
              <p className="mt-1 text-[10px] text-espresso-400">
                To mark an invoice Paid, record a payment so an official receipt is issued.
              </p>
            </div>

            <div className="flex flex-col justify-center">
              <label className="flex items-center gap-2 cursor-pointer bg-white p-2.5 border border-espresso-200 rounded-xl">
                <input
                  type="checkbox"
                  checked={isInterState}
                  onChange={(e) => setIsInterState(e.target.checked)}
                  className="rounded text-brand-600"
                />
                <span className="text-xs font-bold text-espresso-800">Inter-State Supply (IGST)</span>
              </label>
            </div>
          </div>

          <InvoiceLineItemsTable
            items={items}
            products={products}
            onProductSelect={handleProductSelect}
            onItemChange={handleItemChange}
            onAddRow={addItemRow}
            onRemoveRow={removeItemRow}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-espresso-700 mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 border border-espresso-200 rounded-xl text-xs bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-espresso-700 mb-1">Terms & Conditions</label>
                <textarea
                  rows={2}
                  value={terms}
                  onChange={(e) => setTerms(e.target.value)}
                  className="w-full px-3 py-2 border border-espresso-200 rounded-xl text-xs bg-white"
                />
              </div>
            </div>

            <div className="bg-espresso-50 p-5 rounded-2xl border border-espresso-200 space-y-2 text-xs">
              <div className="flex justify-between text-espresso-700">
                <span>Taxable Subtotal:</span>
                <span className="font-mono font-bold">{formatINR(totals.subtotal)}</span>
              </div>
              <div className="flex justify-between text-espresso-700">
                <span>Total GST:</span>
                <span className="font-mono font-bold">{formatINR(totals.totalTax)}</span>
              </div>
              <div className="flex justify-between items-center text-espresso-700 pt-1">
                <span>Shipping (₹):</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={shippingCharge}
                  onChange={(e) => setShippingCharge(e.target.value)}
                  className="w-24 px-2 py-1 border border-espresso-200 rounded-lg text-right font-mono bg-white"
                />
              </div>
              <div className="flex justify-between items-center text-espresso-700">
                <span>Other Charges (₹):</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={otherCharges}
                  onChange={(e) => setOtherCharges(e.target.value)}
                  className="w-24 px-2 py-1 border border-espresso-200 rounded-lg text-right font-mono bg-white"
                />
              </div>
              <div className="flex justify-between items-center text-espresso-700">
                <span>Extra Discount (₹):</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={discountTotal}
                  onChange={(e) => setDiscountTotal(e.target.value)}
                  className="w-24 px-2 py-1 border border-espresso-200 rounded-lg text-right font-mono bg-white"
                />
              </div>
              <div className="border-t-2 border-espresso-900 pt-2 flex justify-between items-baseline">
                <span className="text-sm font-black text-espresso-950">Grand Total:</span>
                <span className="text-xl font-black text-brand-700 font-mono">{formatINR(totals.grandTotal)}</span>
              </div>
              {hasSettledPayments && (
                <div className="text-[11px] font-mono text-emerald-700 pt-1">
                  Already Collected: {formatINR(invoice.paidAmount)}
                </div>
              )}
            </div>
          </div>

          <div className="border-t border-espresso-200 pt-4 flex justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-espresso-200 rounded-xl text-xs font-semibold text-espresso-700 hover:bg-espresso-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="bg-brand-600 hover:bg-brand-700 text-cream px-5 py-2.5 rounded-xl text-xs font-bold shadow-terracotta inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Save size={14} /> {submitting ? 'Saving Changes...' : 'Save Invoice Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default EditInvoiceModal;
