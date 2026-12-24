import React, { useState, useEffect } from 'react';
import {
  X, Receipt, Building2, Calendar, Save
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../lib/api';
import { calculateInvoiceTotals } from '../lib/invoiceUtils';
import InvoiceLineItemsTable from './InvoiceLineItemsTable';

const EditInvoiceModal = ({ isOpen, onClose, invoice, onSuccess }) => {
  const [products, setProducts] = useState([]);
  const [loadingInitial, setLoadingInitial] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Form State
  const [customer, setCustomer] = useState({
    companyName: '',
    name: '',
    email: '',
    phone: '',
    gstin: '',
    address: { street: '', city: '', state: '', pincode: '', country: 'India' }
  });
  const [items, setItems] = useState([]);
  const [isInterState, setIsInterState] = useState(false);
  const [shippingCharge, setShippingCharge] = useState(0);
  const [discountTotal, setDiscountTotal] = useState(0);
  const [dueDate, setDueDate] = useState('');
  const [status, setStatus] = useState('SENT');
  const [notes, setNotes] = useState('');
  const [terms, setTerms] = useState('');

  useEffect(() => {
    if (isOpen && invoice) {
      loadProducts();
      populateFromInvoice();
    }
  }, [isOpen, invoice]);

  const loadProducts = async () => {
    try {
      setLoadingInitial(true);
      const res = await api.get('/products');
      setProducts(res.data || []);
    } catch (err) {
      console.error('Failed to load products', err);
    } finally {
      setLoadingInitial(false);
    }
  };

  const populateFromInvoice = () => {
    const c = invoice.customer || {};
    const addr = c.address || {};
    setCustomer({
      companyName: c.companyName || c.name || '',
      name: c.name || '',
      email: c.email || '',
      phone: c.phone || '',
      gstin: c.gstin || '',
      address: {
        street: addr.street || (typeof addr === 'string' ? addr : ''),
        city: addr.city || '',
        state: addr.state || '',
        pincode: addr.pincode || '',
        country: addr.country || 'India'
      }
    });

    const parsedItems = (invoice.items || []).map(i => ({
      product: typeof i.product === 'object' ? i.product?._id : i.product,
      name: i.name || '',
      sku: i.sku || '',
      quantity: i.quantity || 1,
      unitPrice: i.unitPrice || 0,
      taxRate: i.taxRate ?? 18,
      discount: i.discount || 0
    }));

    setItems(parsedItems.length > 0 ? parsedItems : [
      { product: '', name: '', sku: '', quantity: 1, unitPrice: 0, taxRate: 18, discount: 0 }
    ]);

    setIsInterState(Boolean(invoice.isInterState));
    setShippingCharge(invoice.shippingCharge || 0);
    setDiscountTotal(invoice.discountTotal || 0);
    setDueDate(invoice.dueDate ? new Date(invoice.dueDate).toISOString().split('T')[0] : '');
    setStatus(invoice.status || 'SENT');
    setNotes(invoice.notes || '');
    setTerms(invoice.terms || '');
  };

  const handleProductSelect = (index, productId) => {
    const selected = products.find(p => p._id === productId);
    const updated = [...items];
    if (selected) {
      updated[index] = {
        ...updated[index],
        product: selected._id,
        name: selected.name,
        sku: selected.sku || '',
        unitPrice: selected.prices?.[0]?.amount || 0,
        taxRate: 18
      };
    } else {
      updated[index] = {
        ...updated[index],
        product: '',
        name: '',
        sku: '',
        unitPrice: 0
      };
    }
    setItems(updated);
  };

  const handleItemChange = (index, field, value) => {
    const updated = [...items];
    updated[index][field] = value;
    setItems(updated);
  };

  const addItemRow = () => {
    setItems([
      ...items,
      { product: '', name: '', sku: '', quantity: 1, unitPrice: 0, taxRate: 18, discount: 0 }
    ]);
  };

  const removeItemRow = (index) => {
    if (items.length === 1) {
      toast.error('Bill must contain at least one line item');
      return;
    }
    setItems(items.filter((_, i) => i !== index));
  };

  const { subtotal, totalTax, grandTotal } = calculateInvoiceTotals(
    items,
    isInterState,
    shippingCharge,
    discountTotal
  );

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!customer.companyName.trim() && !customer.name.trim()) {
      toast.error('Recipient Company or Customer name is required');
      return;
    }

    const invalidItem = items.find(i => !i.product || Number(i.quantity) <= 0);
    if (invalidItem) {
      toast.error('Please select valid products with quantity > 0 for all rows');
      return;
    }

    try {
      setSubmitting(true);
      const payload = {
        customer: {
          companyName: customer.companyName.trim(),
          contactName: customer.name.trim(),
          name: customer.companyName.trim() || customer.name.trim(),
          phone: customer.phone.trim(),
          email: customer.email.trim(),
          gstin: customer.gstin.trim().toUpperCase(),
          address: {
            street: customer.address.street.trim(),
            city: customer.address.city.trim(),
            state: customer.address.state.trim() || customer.address.city.trim(),
            pincode: customer.address.pincode.trim(),
            country: 'India'
          }
        },
        items: items.map(item => ({
          product: item.product,
          name: item.name,
          sku: item.sku,
          quantity: Number(item.quantity),
          unitPrice: Number(item.unitPrice),
          taxRate: Number(item.taxRate),
          discount: Number(item.discount)
        })),
        isInterState,
        shippingCharge: Number(shippingCharge) || 0,
        discountTotal: Number(discountTotal) || 0,
        dueDate: dueDate || undefined,
        status,
        notes,
        terms
      };

      const res = await api.put(`/invoices/${invoice._id}`, payload);
      toast.success(`Tax Invoice ${invoice.invoiceNumber} updated successfully!`);
      if (onSuccess) onSuccess(res.data);
      onClose();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to update invoice');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen || !invoice) return null;

  return (
    <div className="fixed inset-0 z-50 bg-espresso-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
      <div className="bg-[#FFFDF9] rounded-3xl shadow-editorial-lg border border-espresso-200 w-full max-w-5xl h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        
        {/* Header */}
        <div className="bg-gradient-to-br from-espresso-950 via-espresso-900 to-[#3D1D14] text-cream p-5 px-6 flex items-center justify-between border-b border-white/10 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-brand-500/20 border border-brand-400/30 backdrop-blur-md">
              <Receipt size={22} className="text-brand-300" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-black tracking-tight">Edit Tax Invoice</h2>
                <span className="text-xs font-mono font-bold bg-brand-500/30 text-brand-200 px-2.5 py-0.5 rounded-full border border-brand-400/30">
                  {invoice.invoiceNumber}
                </span>
              </div>
              <p className="text-[11px] text-cream/75 mt-0.5">
                Update client company, GST rates, line items, and financial terms
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-2xl text-indigo-200 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 sm:p-8 space-y-6">
          
          {/* Section 1: Customer & Company Details */}
          <div className="bg-slate-50/90 p-5 rounded-3xl border border-slate-200/80 space-y-4 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-2">
                <Building2 size={15} className="text-indigo-600" /> Buyer / Customer Company Information (Bill To)
              </h3>
              <span className="text-[11px] text-slate-400 font-semibold">* Legal billing entity</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Company / Entity Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Tata Motors Ltd or Reliance Retail"
                  value={customer.companyName}
                  onChange={(e) => setCustomer({ ...customer, companyName: e.target.value })}
                  className="w-full px-3.5 py-2 border border-slate-200 rounded-xl text-xs bg-white focus:ring-2 focus:ring-indigo-500 font-bold text-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Contact Person / Attn</label>
                <input
                  type="text"
                  placeholder="e.g. Rahul Verma"
                  value={customer.name}
                  onChange={(e) => setCustomer({ ...customer, name: e.target.value })}
                  className="w-full px-3.5 py-2 border border-slate-200 rounded-xl text-xs bg-white focus:ring-2 focus:ring-indigo-500 font-medium text-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Customer GSTIN</label>
                <input
                  type="text"
                  placeholder="e.g. 27ABCDE1234F1Z5"
                  value={customer.gstin}
                  onChange={(e) => setCustomer({ ...customer, gstin: e.target.value.toUpperCase() })}
                  className="w-full px-3.5 py-2 border border-slate-200 rounded-xl text-xs bg-white uppercase font-mono font-bold focus:ring-2 focus:ring-indigo-500 text-indigo-700"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Phone Number</label>
                <input
                  type="text"
                  placeholder="e.g. +91 98765 43210"
                  value={customer.phone}
                  onChange={(e) => setCustomer({ ...customer, phone: e.target.value })}
                  className="w-full px-3.5 py-2 border border-slate-200 rounded-xl text-xs bg-white focus:ring-2 focus:ring-indigo-500 font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Email Address</label>
                <input
                  type="email"
                  placeholder="e.g. accounts@tatamotors.com"
                  value={customer.email}
                  onChange={(e) => setCustomer({ ...customer, email: e.target.value })}
                  className="w-full px-3.5 py-2 border border-slate-200 rounded-xl text-xs bg-white focus:ring-2 focus:ring-indigo-500 font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">City & State</label>
                <input
                  type="text"
                  placeholder="e.g. Pune, Maharashtra"
                  value={customer.address.city}
                  onChange={(e) => setCustomer({ 
                    ...customer, 
                    address: { ...customer.address, city: e.target.value, state: e.target.value } 
                  })}
                  className="w-full px-3.5 py-2 border border-slate-200 rounded-xl text-xs bg-white focus:ring-2 focus:ring-indigo-500 font-medium"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">Billing Street Address</label>
                <input
                  type="text"
                  placeholder="e.g. 102, MIDC Industrial Area, Phase II"
                  value={customer.address.street}
                  onChange={(e) => setCustomer({ 
                    ...customer, 
                    address: { ...customer.address, street: e.target.value } 
                  })}
                  className="w-full px-3.5 py-2 border border-slate-200 rounded-xl text-xs bg-white focus:ring-2 focus:ring-indigo-500 font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Pincode</label>
                <input
                  type="text"
                  placeholder="e.g. 411018"
                  value={customer.address.pincode}
                  onChange={(e) => setCustomer({ 
                    ...customer, 
                    address: { ...customer.address, pincode: e.target.value } 
                  })}
                  className="w-full px-3.5 py-2 border border-slate-200 rounded-xl text-xs bg-white font-mono focus:ring-2 focus:ring-indigo-500 font-medium"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Financial Terms & Supply Parameters */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 bg-slate-50/90 p-5 rounded-3xl border border-slate-200/80 shadow-sm text-xs">
            <div>
              <label className="block font-bold text-slate-700 mb-1 flex items-center gap-1.5">
                <Calendar size={13} className="text-indigo-600" /> Payment Due Date
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white focus:ring-2 focus:ring-indigo-500 font-mono font-bold"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Invoice Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white focus:ring-2 focus:ring-indigo-500 font-bold"
              >
                <option value="DRAFT">DRAFT</option>
                <option value="SENT">SENT / UNPAID</option>
                <option value="PARTIALLY_PAID">PARTIALLY PAID</option>
                <option value="PAID">PAID</option>
                <option value="CANCELLED">CANCELLED</option>
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Freight / Shipping (₹)</label>
              <input
                type="number"
                min="0"
                value={shippingCharge}
                onChange={(e) => setShippingCharge(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white font-mono font-bold focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Extra Discount (₹)</label>
              <input
                type="number"
                min="0"
                value={discountTotal}
                onChange={(e) => setDiscountTotal(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white font-mono font-bold focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="sm:col-span-4 pt-2 border-t border-slate-200">
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isInterState}
                  onChange={(e) => setIsInterState(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 h-4 w-4"
                />
                <span className="font-bold text-slate-800">
                  Inter-State Supply (IGST Applicable)
                </span>
                <span className="text-[11px] text-slate-400">
                  — Splits as IGST 18% instead of Intra-State CGST 9% + SGST 9%
                </span>
              </label>
            </div>
          </div>

          {/* Section 3: Line Items Table & Financial Summary */}
          <div className="space-y-0">
            <InvoiceLineItemsTable
              items={items}
              products={products}
              onProductSelect={handleProductSelect}
              onItemChange={handleItemChange}
              onAddRow={addItemRow}
              onRemoveRow={removeItemRow}
              title="Billed Items & GST Slabs"
            />

            {/* Financial Summary Footer */}
            <div className="bg-espresso-50/90 p-5 px-6 rounded-b-3xl border-x border-b border-espresso-200 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
              <div className="text-xs text-espresso-500 space-y-1">
                <div>Subtotal (Taxable): <strong className="text-espresso-900 font-mono">₹{subtotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong></div>
                <div>
                  Total GST ({isInterState ? 'IGST' : 'CGST + SGST'}): <strong className="text-espresso-900 font-mono">₹{totalTax.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
                </div>
              </div>

              <div className="bg-[#FFFDF9] p-3 px-5 rounded-2xl border border-espresso-200 shadow-2xs flex items-center gap-6">
                <div className="text-xs font-bold text-espresso-600">Total Billed Amount:</div>
                <div className="text-xl font-black text-brand-700 font-mono">
                  ₹{grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </div>
              </div>
            </div>
          </div>

          {/* Section 4: Notes and Terms */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Customer / Ledger Notes</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Notes for customer..."
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Statutory Terms & Conditions</label>
              <textarea
                rows={2}
                value={terms}
                onChange={(e) => setTerms(e.target.value)}
                placeholder="Payment terms..."
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>
        </form>

        {/* Footer Actions */}
        <div className="p-4 px-6 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
          <div className="text-xs text-slate-500 font-medium">
            Changes will update both the tax invoice and linked delivery order.
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200/70 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={submitting}
              className="bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-2 rounded-xl text-xs font-extrabold shadow-md shadow-indigo-600/20 transition-all flex items-center gap-1.5 disabled:opacity-50"
            >
              <Save size={15} />
              {submitting ? 'Saving Changes...' : 'Save & Update Bill'}
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};

export default EditInvoiceModal;
