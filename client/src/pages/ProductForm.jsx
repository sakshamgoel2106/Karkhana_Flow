import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams, useSearchParams, Link } from 'react-router-dom';
import { Plus, Trash2, Layers, ShieldAlert, CheckCircle2, AlertTriangle, GitBranch } from 'lucide-react';
import api, { parseApiError, focusFirstError } from '../lib/api';
import LoadErrorState from '../components/LoadErrorState';
import { TRACKING_MODE_LIST, getTrackingModeMeta } from '../config/industryPresets';

const ProductForm = () => {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const prefilledParentId = searchParams.get('parentProductId') || '';
  const navigate = useNavigate();
  const isEdit = Boolean(id);

  const [formData, setFormData] = useState({
    name: '',
    sku: '',
    barcode: '',
    hsnCode: '',
    description: '',
    category: '',
    prices: [{ currency: 'INR', amount: 0 }],
    unitOfMeasure: 'Units',
    reorderLevel: 0,
    status: 'ACTIVE',
    trackingMode: 'QUANTITY',
    parentProduct: prefilledParentId,
    variantAttributes: prefilledParentId ? [{ name: 'Size', value: '' }] : [],
  });

  const [initialTrackingMode, setInitialTrackingMode] = useState('QUANTITY');
  const [trackingEligibility, setTrackingEligibility] = useState(null);
  const [catalogProducts, setCatalogProducts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const formRef = useRef(null);

  const CURRENCY_OPTIONS = ['INR', 'USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD'];

  useEffect(() => {
    let active = true;
    const loadInitial = async () => {
      try {
        const listPromise = api.get('/products').catch(() => ({ data: [] }));
        if (isEdit) {
          const [listRes, prodRes, eligRes] = await Promise.all([
            listPromise,
            api.get(`/products/${id}`),
            api.get(`/products/${id}/tracking-eligibility`).catch(() => ({ data: null })),
          ]);
          if (!active) return;
          setCatalogProducts((listRes.data || []).filter((item) => item._id !== id));
          const p = prodRes.data;
          const mode = p.trackingMode || 'QUANTITY';
          setInitialTrackingMode(mode);
          setTrackingEligibility(eligRes.data);
          setFormData({
            name: p.name,
            sku: p.sku,
            barcode: p.barcode || '',
            hsnCode: p.hsnCode || '',
            description: p.description || '',
            category: p.category || '',
            prices: p.prices && p.prices.length > 0 ? p.prices : [{ currency: 'INR', amount: 0 }],
            unitOfMeasure: p.unitOfMeasure || 'Units',
            reorderLevel: p.reorderLevel || 0,
            status: p.status || 'ACTIVE',
            trackingMode: mode,
            parentProduct: p.parentProduct?._id || p.parentProduct || '',
            variantAttributes: Array.isArray(p.variantAttributes) ? p.variantAttributes : [],
          });
        } else {
          const listRes = await listPromise;
          if (!active) return;
          const allProducts = listRes.data || [];
          setCatalogProducts(allProducts);
          if (prefilledParentId) {
            const parent = allProducts.find((item) => item._id === prefilledParentId);
            if (parent) {
              setFormData((prev) => ({
                ...prev,
                category: parent.category || prev.category,
                unitOfMeasure: parent.unitOfMeasure || prev.unitOfMeasure,
                prices: parent.prices?.length ? parent.prices.map((pr) => ({ currency: pr.currency, amount: pr.amount })) : prev.prices,
                parentProduct: parent._id,
                variantAttributes: prev.variantAttributes.length ? prev.variantAttributes : [{ name: 'Size', value: '' }],
              }));
            }
          }
        }
      } catch (err) {
        if (active) {
          setLoadError(parseApiError(err, { fallback: 'Failed to load product details.' }));
        }
      } finally {
        if (active) setFetching(false);
      }
    };
    loadInitial();
    return () => {
      active = false;
    };
  }, [id, isEdit, prefilledParentId]);

  const handleChange = (e) => {
    const { name, value, type } = e.target;
    setFieldErrors((prev) => ({ ...prev, [name]: undefined }));
    setFormData(prev => ({
      ...prev,
      [name]: type === 'number' ? Number(value) : value
    }));
  };

  const handlePriceChange = (index, field, value) => {
    const newPrices = [...formData.prices];
    if (field === 'amount') {
      newPrices[index][field] = Number(value);
    } else {
      newPrices[index][field] = value;
    }
    setFormData(prev => ({ ...prev, prices: newPrices }));
  };

  const addPrice = () => {
    setFormData(prev => ({
      ...prev,
      prices: [...prev.prices, { currency: 'USD', amount: 0 }]
    }));
  };

  const removePrice = (index) => {
    setFormData(prev => ({
      ...prev,
      prices: prev.prices.filter((_, i) => i !== index)
    }));
  };

  const handleVariantAttributeChange = (index, field, value) => {
    const updated = [...formData.variantAttributes];
    updated[index] = { ...updated[index], [field]: value };
    setFormData((prev) => ({ ...prev, variantAttributes: updated }));
  };

  const addVariantAttribute = () => {
    setFormData((prev) => ({
      ...prev,
      variantAttributes: [...prev.variantAttributes, { name: '', value: '' }],
    }));
  };

  const removeVariantAttribute = (index) => {
    setFormData((prev) => ({
      ...prev,
      variantAttributes: prev.variantAttributes.filter((_, i) => i !== index),
    }));
  };

  const selectedTrackingMeta = getTrackingModeMeta(formData.trackingMode);
  const trackingBlocked = isEdit && trackingEligibility && !trackingEligibility.canChangeTrackingMode;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setFieldErrors({});

    const clientErrors = {};
    if (!String(formData.name || '').trim()) {
      clientErrors.name = 'Product name is required.';
    }
    if (!String(formData.sku || '').trim()) {
      clientErrors.sku = 'SKU is required.';
    }
    if (formData.prices.length === 0) {
      clientErrors.prices = 'At least one price is required.';
    } else if (formData.prices.some((p) => Number(p.amount) < 0 || Number.isNaN(Number(p.amount)))) {
      clientErrors.prices = 'Price amounts must be zero or greater.';
    }
    if (Number(formData.reorderLevel) < 0) {
      clientErrors.reorderLevel = 'Reorder level cannot be negative.';
    }

    // Validate variant attributes (ignore completely blank rows, reject half-filled rows)
    const cleanedAttributes = [];
    for (const attr of formData.variantAttributes) {
      const n = (attr.name || '').trim();
      const v = (attr.value || '').trim();
      if (!n && !v) continue;
      if (!n || !v) {
        clientErrors.variantAttributes = 'Each variant attribute must include both an attribute name and value.';
        break;
      }
      cleanedAttributes.push({ name: n, value: v });
    }

    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      setError(Object.values(clientErrors)[0]);
      focusFirstError(clientErrors, formRef);
      setLoading(false);
      return;
    }

    const payload = {
      ...formData,
      name: formData.name.trim(),
      sku: formData.sku.trim(),
      barcode: String(formData.barcode || '').trim(),
      hsnCode: String(formData.hsnCode || '').trim().toUpperCase(),
      parentProduct: formData.parentProduct || null,
      variantAttributes: cleanedAttributes,
    };

    try {
      if (isEdit) {
        await api.put(`/products/${id}`, payload);
      } else {
        await api.post('/products', payload);
      }
      navigate('/products');
    } catch (err) {
      const parsed = parseApiError(err, { fallback: 'Failed to save product.' });
      setFieldErrors(parsed.fieldErrors || {});
      setError(parsed.message);
      focusFirstError(parsed.fieldErrors, formRef);
      setLoading(false);
    }
  };

  if (fetching) return <div className="p-8 text-center text-gray-500">Loading product data...</div>;
  if (loadError) {
    return (
      <LoadErrorState
        title="Unable to load product"
        message={loadError.message}
        requestId={loadError.requestId}
        onRetry={() => window.location.reload()}
      />
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="flex justify-between items-center gap-3 flex-wrap">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-espresso-900 tracking-tight">
          {isEdit ? 'Edit Product' : prefilledParentId ? 'New Product Variant' : 'New Product'}
        </h1>
        <div className="flex items-center gap-3">
          {isEdit && !formData.parentProduct && (
            <Link
              to={`/products/new?parentProductId=${id}`}
              className="text-xs font-bold bg-brand-50 text-brand-700 border border-brand-200 px-3 py-1.5 rounded-xl hover:bg-brand-100 inline-flex items-center gap-1.5"
            >
              <GitBranch size={14} /> Add Variant SKU
            </Link>
          )}
          <button
            type="button"
            onClick={() => navigate('/products')}
            className="text-espresso-600 hover:text-espresso-900 font-semibold text-sm"
          >
            Cancel
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 text-red-700 p-4 rounded-2xl border border-red-200 text-sm font-medium">
          {error}
        </div>
      )}

      <form ref={formRef} noValidate onSubmit={handleSubmit} className="bg-[#FFFDF9] rounded-3xl shadow-editorial border border-espresso-200 overflow-hidden">
        <div className="p-6 sm:p-8 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label className="block text-sm font-semibold text-espresso-800 mb-1.5">Product Name *</label>
              <input
                type="text"
                name="name"
                required
                aria-invalid={Boolean(fieldErrors.name)}
                className={`w-full border rounded-xl bg-white shadow-2xs focus:outline-none focus:ring-2 p-2.5 text-espresso-900 ${fieldErrors.name ? 'border-red-400 focus:ring-red-100' : 'border-espresso-200 focus:border-brand-600 focus:ring-brand-100'}`}
                value={formData.name}
                onChange={handleChange}
              />
              {fieldErrors.name && <p className="mt-1 text-xs font-medium text-red-600">{fieldErrors.name}</p>}
            </div>
            <div>
              <label className="block text-sm font-semibold text-espresso-800 mb-1.5">SKU *</label>
              <input
                type="text"
                name="sku"
                required
                aria-invalid={Boolean(fieldErrors.sku)}
                className={`w-full border rounded-xl bg-white shadow-2xs focus:outline-none focus:ring-2 p-2.5 font-mono text-espresso-900 ${fieldErrors.sku ? 'border-red-400 focus:ring-red-100' : 'border-espresso-200 focus:border-brand-600 focus:ring-brand-100'}`}
                value={formData.sku}
                onChange={handleChange}
              />
              {fieldErrors.sku && <p className="mt-1 text-xs font-medium text-red-600">{fieldErrors.sku}</p>}
            </div>

            <div>
              <label className="block text-sm font-semibold text-espresso-800 mb-1.5">Barcode (Optional EAN / UPC / Code-128)</label>
              <input
                type="text"
                name="barcode"
                placeholder="e.g. 890123400001"
                aria-invalid={Boolean(fieldErrors.barcode)}
                className={`w-full border rounded-xl bg-white shadow-2xs focus:outline-none focus:ring-2 p-2.5 font-mono text-espresso-900 ${fieldErrors.barcode ? 'border-red-400 focus:ring-red-100' : 'border-espresso-200 focus:border-brand-600 focus:ring-brand-100'}`}
                value={formData.barcode}
                onChange={handleChange}
              />
              {fieldErrors.barcode && <p className="mt-1 text-xs font-medium text-red-600">{fieldErrors.barcode}</p>}
            </div>

            <div>
              <label className="block text-sm font-semibold text-espresso-800 mb-1.5">HSN / SAC Code (Optional)</label>
              <input
                type="text"
                name="hsnCode"
                placeholder="e.g. 4823 or 85444990"
                maxLength={16}
                className="w-full border border-espresso-200 rounded-xl bg-white shadow-2xs focus:outline-none focus:ring-2 focus:border-brand-600 focus:ring-brand-100 p-2.5 font-mono uppercase text-espresso-900"
                value={formData.hsnCode}
                onChange={handleChange}
              />
              <p className="mt-1 text-[11px] text-espresso-400">Used on GST Tax Invoices; leave blank if uncategorized.</p>
            </div>

            <div className="md:col-span-2">
              <label className="block text-sm font-semibold text-espresso-800 mb-1.5">Description</label>
              <textarea
                name="description"
                rows={3}
                className="w-full border border-espresso-200 rounded-xl bg-white shadow-2xs focus:outline-none focus:ring-2 focus:ring-brand-100 focus:border-brand-600 p-2.5 text-espresso-900"
                value={formData.description}
                onChange={handleChange}
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-espresso-800 mb-1.5">Category</label>
              <input
                type="text"
                name="category"
                className="w-full border border-espresso-200 rounded-xl bg-white shadow-2xs focus:outline-none focus:ring-2 focus:ring-brand-100 focus:border-brand-600 p-2.5 text-espresso-900"
                value={formData.category}
                onChange={handleChange}
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-espresso-800 mb-1.5">Status</label>
              <select
                name="status"
                className="w-full border border-espresso-200 rounded-xl bg-white shadow-2xs focus:outline-none focus:ring-2 focus:ring-brand-100 focus:border-brand-600 p-2.5 text-espresso-900"
                value={formData.status}
                onChange={handleChange}
              >
                <option value="ACTIVE">Active</option>
                <option value="ARCHIVED">Archived</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-4 md:col-span-2">
              <div>
                <label className="block text-sm font-semibold text-espresso-800 mb-1.5">Unit of Measure</label>
                <input
                  type="text"
                  name="unitOfMeasure"
                  className="w-full border border-espresso-200 rounded-xl bg-white shadow-2xs focus:outline-none focus:ring-2 focus:ring-brand-100 focus:border-brand-600 p-2.5 text-espresso-900"
                  value={formData.unitOfMeasure}
                  onChange={handleChange}
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-espresso-800 mb-1.5">Reorder Level</label>
                <input
                  type="number"
                  name="reorderLevel"
                  min="0"
                  className="w-full border border-espresso-200 rounded-xl bg-white shadow-2xs focus:outline-none focus:ring-2 focus:ring-brand-100 focus:border-brand-600 p-2.5 text-espresso-900"
                  value={formData.reorderLevel}
                  onChange={handleChange}
                />
              </div>
            </div>
            
            {/* Inventory Tracking Method Section (Independent from Variants) */}
            <div className="md:col-span-2 border-t pt-6 mt-2 space-y-4">
              <div>
                <div className="flex items-center gap-2">
                  <Layers size={18} className="text-indigo-600" />
                  <h2 className="text-sm font-bold text-gray-900">Inventory Tracking Method</h2>
                </div>
                <p className="text-xs text-gray-500 mt-1">
                  Controls how stock movements trace units for this specific SKU (independent of product variants or the company preset).
                </p>
              </div>

              {trackingBlocked && (
                <div
                  data-testid="tracking-transition-blocker"
                  className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-900 flex items-start gap-2.5"
                >
                  <ShieldAlert size={18} className="text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">Tracking mode locked while stock or open operations exist</div>
                    <p className="mt-1 text-amber-800">{trackingEligibility.reason}</p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3" data-testid="tracking-mode-selector">
                {TRACKING_MODE_LIST.map((mode) => {
                  const selected = formData.trackingMode === mode.code;
                  const disabledByStock = trackingBlocked && mode.code !== initialTrackingMode;
                  return (
                    <label
                      key={mode.code}
                      data-testid={`tracking-mode-${mode.code}`}
                      className={`relative flex flex-col justify-between p-3.5 rounded-xl border text-xs transition-all ${
                        disabledByStock
                          ? 'opacity-60 cursor-not-allowed bg-gray-100 border-gray-200'
                          : selected
                          ? 'cursor-pointer bg-indigo-50/70 border-indigo-500 ring-2 ring-indigo-200'
                          : 'cursor-pointer bg-gray-50 border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-gray-900">{mode.label}</span>
                          <input
                            type="radio"
                            name="trackingMode"
                            value={mode.code}
                            checked={selected}
                            disabled={disabledByStock}
                            onChange={(e) => setFormData((prev) => ({ ...prev, trackingMode: e.target.value }))}
                            className="accent-indigo-600"
                          />
                        </div>
                        <p className="text-[11px] text-gray-600 mt-1.5 leading-relaxed">{mode.description}</p>
                      </div>

                      <div className="mt-3 pt-2 border-t border-gray-200/70 flex items-center gap-1.5">
                        {mode.readyForDailyUse ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                            <CheckCircle2 size={11} /> {mode.statusLabel}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                            <AlertTriangle size={11} /> {mode.statusLabel}
                          </span>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>

              {!selectedTrackingMeta.readyForDailyUse && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 flex items-start gap-2">
                  <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    <b>Preview Mode Notice:</b> {selectedTrackingMeta.label} is not yet ready for daily warehouse operations. Warehouse receipts, deliveries, transfers, and audits currently process stock by quantity only until {selectedTrackingMeta.shortLabel.toLowerCase()} workflows are implemented.
                  </span>
                </div>
              )}
            </div>

            {/* Product Variants & Attributes Section (Separate Concept from Tracking) */}
            <div className="md:col-span-2 border-t pt-6 mt-2 space-y-4">
              <div className="flex flex-wrap justify-between items-start gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <GitBranch size={18} className="text-indigo-600" />
                    <h2 className="text-sm font-bold text-gray-900">Product Variants & Attributes</h2>
                  </div>
                  <p className="text-xs text-gray-500 mt-1">
                    Separate from inventory tracking. Link a Size/Colour/Spec variant to a base product so each variant carries its own SKU and independent tracking method.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={addVariantAttribute}
                  className="text-xs bg-indigo-50 text-indigo-700 font-bold px-3 py-1.5 rounded-lg flex items-center gap-1 hover:bg-indigo-100 transition-colors"
                >
                  <Plus size={14} /> Add Variant Attribute
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  Parent / Base Product (Optional — set this if this SKU is a variant of another product)
                </label>
                <select
                  name="parentProduct"
                  value={formData.parentProduct}
                  onChange={handleChange}
                  className="w-full border border-gray-300 rounded-lg shadow-sm focus:ring-indigo-500 focus:border-indigo-500 p-2.5 text-sm bg-white"
                >
                  <option value="">Standalone product / Base item (no parent)</option>
                  {catalogProducts.map((item) => (
                    <option key={item._id} value={item._id}>
                      {item.name} ({item.sku})
                    </option>
                  ))}
                </select>
              </div>

              {formData.variantAttributes.length > 0 && (
                <div className="space-y-2.5">
                  {formData.variantAttributes.map((attr, index) => (
                    <div key={index} className="flex items-center gap-3 bg-gray-50 p-3 rounded-lg border border-gray-200">
                      <div className="flex-1">
                        <label className="block text-[11px] font-medium text-gray-500 mb-1">Attribute (e.g. Size, Colour)</label>
                        <input
                          type="text"
                          placeholder="Size"
                          value={attr.name}
                          onChange={(e) => handleVariantAttributeChange(index, 'name', e.target.value)}
                          className="w-full border border-gray-300 rounded p-2 text-sm bg-white"
                        />
                      </div>
                      <div className="flex-1">
                        <label className="block text-[11px] font-medium text-gray-500 mb-1">Value (e.g. Medium, Red)</label>
                        <input
                          type="text"
                          placeholder="M"
                          value={attr.value}
                          onChange={(e) => handleVariantAttributeChange(index, 'value', e.target.value)}
                          className="w-full border border-gray-300 rounded p-2 text-sm bg-white"
                        />
                      </div>
                      <div className="pt-5">
                        <button
                          type="button"
                          onClick={() => removeVariantAttribute(index)}
                          className="text-red-500 hover:text-red-700 p-2 transition-colors"
                          title="Remove attribute"
                        >
                          <Trash2 size={18} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Multi-Currency Pricing Section */}
            <div className="md:col-span-2 border-t pt-6 mt-2">
              <div className="flex justify-between items-center mb-4">
                <label className="block text-sm font-bold text-gray-800">Pricing (Multi-Currency)</label>
                <button
                  type="button"
                  onClick={addPrice}
                  className="text-sm bg-indigo-50 text-indigo-700 px-3 py-1.5 rounded-lg flex items-center gap-1 hover:bg-indigo-100 transition-colors"
                >
                  <Plus size={16} /> Add Currency
                </button>
              </div>
              
              <div className="space-y-3">
                {formData.prices.map((priceObj, index) => (
                  <div key={index} className="flex items-center gap-4 bg-gray-50 p-3 rounded-lg border border-gray-200">
                    <div className="flex-1">
                      <label className="block text-xs font-medium text-gray-500 mb-1">Currency</label>
                      <select
                        value={priceObj.currency}
                        onChange={(e) => handlePriceChange(index, 'currency', e.target.value)}
                        className="w-full border border-gray-300 rounded shadow-sm focus:ring-indigo-500 focus:border-indigo-500 p-2"
                      >
                        {CURRENCY_OPTIONS.map(c => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                    <div className="flex-1">
                      <label className="block text-xs font-medium text-gray-500 mb-1">Amount</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={priceObj.amount}
                        onChange={(e) => handlePriceChange(index, 'amount', e.target.value)}
                        className="w-full border border-gray-300 rounded shadow-sm focus:ring-indigo-500 focus:border-indigo-500 p-2"
                      />
                    </div>
                    <div className="pt-5">
                      <button
                        type="button"
                        onClick={() => removePrice(index)}
                        disabled={formData.prices.length === 1}
                        className="text-red-500 hover:text-red-700 p-2 disabled:opacity-30 transition-colors"
                      >
                        <Trash2 size={20} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

          </div>
        </div>
        
        <div className="bg-espresso-50/70 px-6 sm:px-8 py-4 flex justify-end gap-3 border-t border-espresso-200">
          <button
            type="button"
            onClick={() => navigate('/products')}
            className="px-4 py-2 border border-espresso-200 rounded-xl text-espresso-700 bg-white hover:bg-espresso-50 font-semibold text-sm transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={loading}
            className="px-6 py-2 bg-brand-600 border border-transparent rounded-xl text-cream font-bold text-sm hover:bg-brand-700 shadow-terracotta focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-brand-500 transition-all disabled:opacity-70"
          >
            {loading ? 'Saving...' : 'Save Product'}
          </button>
        </div>
      </form>
    </div>
  );
};

export default ProductForm;
