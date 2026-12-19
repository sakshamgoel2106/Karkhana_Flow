import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Trash2, Building2, Truck, Receipt, AlertTriangle, CheckCircle2, Hash, Layers, Calendar, Barcode, RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { parseApiError, focusFirstError, isFractionalUnit } from '../lib/api';
import LoadErrorState from './LoadErrorState';

const OperationForm = ({ type, title, backLink }) => {
  const navigate = useNavigate();

  const [formData, setFormData] = useState({
    sourceWarehouse: '',
    destinationWarehouse: '',
    items: [],
    customer: {
      companyName: '',
      name: '',
      gstin: '',
      phone: '',
      email: '',
      address: {
        street: '',
        city: '',
        state: '',
        pincode: '',
        country: 'India'
      }
    }
  });

  const [deliverAndBill, setDeliverAndBill] = useState(type === 'DELIVERY');
  const [isInterState, setIsInterState] = useState(false);
  
  const [warehouses, setWarehouses] = useState([]);
  const [products, setProducts] = useState([]);
  const [stockLevels, setStockLevels] = useState({});
  const [availableSerials, setAvailableSerials] = useState({});
  const [fefoSuggestions, setFefoSuggestions] = useState({});
  const [barcodeScan, setBarcodeScan] = useState('');
  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [pendingSubmission, setPendingSubmission] = useState(null);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const formRef = useRef(null);

  const loadDependencies = async () => {
    try {
      setFetching(true);
      setLoadError(null);
      const [whRes, prodRes] = await Promise.all([
        api.get('/warehouses'),
        api.get('/products')
      ]);
      setWarehouses(whRes.data);
      setProducts(prodRes.data);
    } catch (err) {
      setLoadError(parseApiError(err, { fallback: 'Failed to load warehouses and product catalog.' }));
    } finally {
      setFetching(false);
    }
  };

  useEffect(() => {
    loadDependencies();
  }, []);

  // Fetch stock levels and available serials when warehouse changes
  useEffect(() => {
    const targetWh =
      type === 'DELIVERY' || type === 'TRANSFER'
        ? formData.sourceWarehouse
        : type === 'ADJUSTMENT'
        ? formData.destinationWarehouse
        : null;
    if (targetWh) {
      const fetchStock = async () => {
        try {
          const requests = [api.get(`/inventory/stock?warehouse=${targetWh}`)];
          if (type === 'DELIVERY' || type === 'TRANSFER') {
            requests.push(api.get(`/inventory/serials?warehouse=${targetWh}&availableOnly=true`));
          }
          const [stockRes, serialRes] = await Promise.all(requests);
          const map = {};
          (stockRes.data || []).forEach((s) => {
            if (s.product?._id) {
              map[s.product._id] = Math.max(0, (s.quantity || 0) - (s.reservedQuantity || 0));
            }
          });
          setStockLevels(map);

          if (serialRes) {
            const sMap = {};
            (serialRes.data || []).forEach((u) => {
              const pid = u.product?._id || u.product;
              if (!pid) return;
              if (!sMap[pid]) sMap[pid] = [];
              sMap[pid].push(u);
            });
            setAvailableSerials(sMap);
          }

          setFormData((prev) => ({
            ...prev,
            items: prev.items.map((item) => ({
              ...item,
              currentQty: map[item.product] ?? 0,
              serialNumbers:
                type === 'DELIVERY' || type === 'TRANSFER' ? [] : item.serialNumbers || [],
              lotAllocations:
                type === 'DELIVERY' || type === 'TRANSFER' ? [] : item.lotAllocations || [],
            })),
          }));
          if (type === 'DELIVERY' || type === 'TRANSFER') {
            setFefoSuggestions({});
          }
        } catch (err) {
          console.error(err);
        }
      };
      fetchStock();
    } else {
      setStockLevels({});
      setAvailableSerials({});
      setFefoSuggestions({});
    }
  }, [type, formData.sourceWarehouse, formData.destinationWarehouse]);

  const fetchFefoSuggestion = async (index, productId, qty, sourceWh) => {
    if (!sourceWh || !productId || (type !== 'DELIVERY' && type !== 'TRANSFER')) return;
    try {
      const res = await api.get(
        `/inventory/lots/fefo-suggest?product=${productId}&warehouse=${sourceWh}&quantity=${Math.max(1, Number(qty) || 1)}`
      );
      const data = res.data;
      setFefoSuggestions((prev) => ({ ...prev, [index]: data }));
      setFormData((prev) => {
        const updated = [...prev.items];
        if (!updated[index] || updated[index].product !== productId) return prev;
        updated[index] = {
          ...updated[index],
          lotAllocations: (data.suggestedAllocations || []).map((a) => ({
            lotNumber: a.lotNumber,
            expiryDate: a.expiryDate,
            quantity: a.quantity,
          })),
        };
        return { ...prev, items: updated };
      });
    } catch {
      // Clear suggestion silently on transient error
    }
  };

  const handleProductChange = (index, productId) => {
    const newItems = [...formData.items];
    const selectedProd = products.find((p) => p._id === productId);
    const isSerial = selectedProd?.trackingMode === 'SERIAL';
    const isLot = selectedProd?.trackingMode === 'LOT_BATCH';
    const qty = Math.max(1, Number(newItems[index].quantity) || 1);
    newItems[index].product = productId;
    newItems[index].currentQty = stockLevels[productId] ?? 0;
    newItems[index].unitCost = selectedProd?.costPrice || selectedProd?.prices?.[0]?.amount || 0;
    newItems[index].serialNumbers =
      isSerial && type === 'RECEIPT' ? Array.from({ length: qty }, () => '') : [];
    newItems[index].lotAllocations =
      isLot && type === 'RECEIPT' ? [{ lotNumber: '', expiryDate: '', quantity: qty }] : [];
    setFormData({ ...formData, items: newItems });

    if (isLot && (type === 'DELIVERY' || type === 'TRANSFER') && formData.sourceWarehouse) {
      fetchFefoSuggestion(index, productId, qty, formData.sourceWarehouse);
    }
  };

  const handleQuantityChange = (index, qty) => {
    const newItems = [...formData.items];
    const selectedProd = products.find((p) => p._id === newItems[index].product);
    newItems[index].quantity = qty;
    if (selectedProd?.trackingMode === 'SERIAL' && type === 'RECEIPT') {
      const targetLen = Math.max(0, Math.floor(Number(qty) || 0));
      const existing = newItems[index].serialNumbers || [];
      newItems[index].serialNumbers = Array.from({ length: targetLen }, (_, idx) => existing[idx] || '');
    }
    if (selectedProd?.trackingMode === 'LOT_BATCH' && type === 'RECEIPT') {
      const lots = newItems[index].lotAllocations || [];
      if (lots.length === 1) {
        lots[0] = { ...lots[0], quantity: Math.max(1, Number(qty) || 1) };
        newItems[index].lotAllocations = lots;
      }
    }
    setFormData({ ...formData, items: newItems });

    if (selectedProd?.trackingMode === 'LOT_BATCH' && (type === 'DELIVERY' || type === 'TRANSFER') && formData.sourceWarehouse) {
      fetchFefoSuggestion(index, selectedProd._id, qty, formData.sourceWarehouse);
    }
  };

  const handleReceiptLotChange = (itemIndex, lotIdx, field, val) => {
    const newItems = [...formData.items];
    const lots = [...(newItems[itemIndex].lotAllocations || [])];
    lots[lotIdx] = { ...lots[lotIdx], [field]: field === 'quantity' ? Number(val) : val };
    newItems[itemIndex].lotAllocations = lots;
    const sum = lots.reduce((acc, l) => acc + (Number(l.quantity) || 0), 0);
    if (sum > 0) newItems[itemIndex].quantity = sum;
    setFormData({ ...formData, items: newItems });
  };

  const handleAddReceiptLot = (itemIndex) => {
    const newItems = [...formData.items];
    const lots = [...(newItems[itemIndex].lotAllocations || [])];
    lots.push({ lotNumber: '', expiryDate: '', quantity: 1 });
    newItems[itemIndex].lotAllocations = lots;
    newItems[itemIndex].quantity = lots.reduce((acc, l) => acc + (Number(l.quantity) || 0), 0);
    setFormData({ ...formData, items: newItems });
  };

  const handleRemoveReceiptLot = (itemIndex, lotIdx) => {
    const newItems = [...formData.items];
    const lots = (newItems[itemIndex].lotAllocations || []).filter((_, i) => i !== lotIdx);
    newItems[itemIndex].lotAllocations = lots;
    if (lots.length > 0) {
      newItems[itemIndex].quantity = lots.reduce((acc, l) => acc + (Number(l.quantity) || 0), 0);
    }
    setFormData({ ...formData, items: newItems });
  };

  const handleOutboundLotQtyChange = (itemIndex, lotMeta, qtyVal) => {
    const newItems = [...formData.items];
    const cleanQty = Math.max(0, Math.min(lotMeta.quantity, Number(qtyVal) || 0));
    const current = [...(newItems[itemIndex].lotAllocations || [])];
    const existingIdx = current.findIndex((a) => a.lotNumber.toUpperCase() === lotMeta.lotNumber.toUpperCase());
    if (cleanQty === 0 && existingIdx !== -1) {
      current.splice(existingIdx, 1);
    } else if (cleanQty > 0) {
      const nextEntry = { lotNumber: lotMeta.lotNumber, expiryDate: lotMeta.expiryDate, quantity: cleanQty };
      if (existingIdx !== -1) current[existingIdx] = nextEntry;
      else current.push(nextEntry);
    }
    newItems[itemIndex].lotAllocations = current;
    setFormData({ ...formData, items: newItems });
  };

  const handleReceiptSerialChange = (itemIndex, serialIdx, val) => {
    const newItems = [...formData.items];
    const list = [...(newItems[itemIndex].serialNumbers || [])];
    list[serialIdx] = val;
    newItems[itemIndex].serialNumbers = list;
    setFormData({ ...formData, items: newItems });
  };

  const handleToggleAvailableSerial = (itemIndex, serialNumber) => {
    const newItems = [...formData.items];
    const current = newItems[itemIndex].serialNumbers || [];
    if (current.includes(serialNumber)) {
      newItems[itemIndex].serialNumbers = current.filter((s) => s !== serialNumber);
    } else {
      newItems[itemIndex].serialNumbers = [...current, serialNumber];
    }
    setFormData({ ...formData, items: newItems });
  };

  const handleBarcodeScanAdd = async (e) => {
    if (e) e.preventDefault?.();
    const code = barcodeScan.trim();
    if (!code) return;

    const codeLower = code.toLowerCase();
    let matched = products.find(
      (p) => (p.barcode || '').trim().toLowerCase() === codeLower || (p.sku || '').trim().toLowerCase() === codeLower
    );

    if (!matched) {
      try {
        const res = await api.get(`/products/lookup?code=${encodeURIComponent(code)}`);
        matched = res.data?.exactMatch || (res.data?.matches?.length === 1 ? res.data.matches[0] : null);
      } catch {
        matched = null;
      }
    }

    if (!matched) {
      toast.error(`No product or variant matched barcode/SKU "${code}"`);
      return;
    }

    const existingIdx = formData.items.findIndex((i) => i.product === matched._id);
    if (existingIdx !== -1 && matched.trackingMode === 'QUANTITY') {
      const updated = [...formData.items];
      updated[existingIdx] = {
        ...updated[existingIdx],
        quantity: Number(updated[existingIdx].quantity || 0) + 1,
      };
      setFormData({ ...formData, items: updated });
    } else if (existingIdx === -1) {
      const isSerial = matched.trackingMode === 'SERIAL';
      const isLot = matched.trackingMode === 'LOT_BATCH';
      const nextIdx = formData.items.length;
      const newLine = {
        product: matched._id,
        quantity: 1,
        currentQty: stockLevels[matched._id] ?? 0,
        unitCost: matched.costPrice || matched.prices?.[0]?.amount || 0,
        serialNumbers: isSerial && type === 'RECEIPT' ? [''] : [],
        lotAllocations: isLot && type === 'RECEIPT' ? [{ lotNumber: '', expiryDate: '', quantity: 1 }] : [],
      };
      setFormData((prev) => ({ ...prev, items: [...prev.items, newLine] }));
      if (isLot && (type === 'DELIVERY' || type === 'TRANSFER') && formData.sourceWarehouse) {
        fetchFefoSuggestion(nextIdx, matched._id, 1, formData.sourceWarehouse);
      }
    }

    const attrLabel = matched.variantAttributes?.length
      ? ` (${matched.variantAttributes.map((a) => `${a.name}: ${a.value}`).join(', ')})`
      : '';
    toast.success(`Added ${matched.name}${attrLabel} [${matched.sku}]`);
    setBarcodeScan('');
  };

  const addItem = () => {
    setFormData({
      ...formData,
      items: [...formData.items, { product: '', quantity: 1, currentQty: 0, serialNumbers: [] }]
    });
  };

  const removeItem = (index) => {
    const newItems = [...formData.items];
    newItems.splice(index, 1);
    setFormData({ ...formData, items: newItems });
  };

  const checkPendingSubmissionStatus = async () => {
    if (!pendingSubmission) return;
    setCheckingStatus(true);
    try {
      if (pendingSubmission.operationId) {
        const res = await api.get(`/inventory/operations/${pendingSubmission.operationId}`);
        const op = res.data;
        toast.success(`Found operation #${op._id.slice(-6).toUpperCase()} (${op.status}). Redirecting...`);
        navigate(backLink);
        return;
      }
      const listRes = await api.get('/inventory/operations');
      const ops = listRes.data || [];
      const found = pendingSubmission.idempotencyKey
        ? ops.find((o) => o.idempotencyKey === pendingSubmission.idempotencyKey)
        : null;
      if (found) {
        toast.success(`Found submitted operation #${found._id.slice(-6).toUpperCase()} (${found.status}). Redirecting...`);
        navigate(backLink);
        return;
      }
      setError('No matching operation was recorded on the server yet. You can safely review and submit again.');
      setPendingSubmission(null);
    } catch (err) {
      const parsed = parseApiError(err, { fallback: 'Still unable to verify operation status.' });
      setError(parsed.message);
    } finally {
      setCheckingStatus(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (pendingSubmission?.operationId) {
      setError('An earlier submission timed out after creating a draft. Check its status before submitting again.');
      return;
    }

    const clientErrors = {};
    if ((type === 'DELIVERY' || type === 'TRANSFER') && !formData.sourceWarehouse) {
      clientErrors.sourceWarehouse = 'Select a source warehouse.';
    }
    if ((type === 'RECEIPT' || type === 'TRANSFER' || type === 'ADJUSTMENT') && !formData.destinationWarehouse) {
      clientErrors.destinationWarehouse = 'Select a destination warehouse.';
    }
    if (type === 'TRANSFER' && formData.sourceWarehouse && formData.destinationWarehouse && formData.sourceWarehouse === formData.destinationWarehouse) {
      clientErrors.destinationWarehouse = 'Source and destination warehouses must be different.';
    }
    if (formData.items.length === 0) {
      clientErrors.items = 'Add at least one product line.';
    }
    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      setError(Object.values(clientErrors)[0]);
      focusFirstError(clientErrors, formRef);
      return;
    }
    setFieldErrors({});
    
    const seenSerials = new Set();
    for (const item of formData.items) {
      if (!item.product) {
        setError('Please select a product for all lines.');
        return;
      }
      if (Number(item.quantity) <= 0) {
        setError('Quantities must be greater than zero.');
        return;
      }
      const prodObj = products.find((p) => p._id === item.product);
      if (prodObj?.trackingMode === 'SERIAL' && (type === 'RECEIPT' || type === 'TRANSFER' || type === 'DELIVERY')) {
        const qty = Number(item.quantity);
        if (!Number.isInteger(qty)) {
          setError(`Serial-tracked product "${prodObj.name}" requires a whole-number quantity.`);
          return;
        }
        const cleanSerials = (item.serialNumbers || []).map((s) => String(s || '').trim()).filter(Boolean);
        if (cleanSerials.length !== qty) {
          setError(`Serial-tracked product "${prodObj.name}" requires exactly ${qty} serial number(s) (currently ${cleanSerials.length}).`);
          return;
        }
        for (const sn of cleanSerials) {
          const norm = sn.toUpperCase();
          if (seenSerials.has(norm)) {
            setError(`Duplicate serial number "${sn}" cannot appear twice in the same operation.`);
            return;
          }
          seenSerials.add(norm);
        }
      }
      if (prodObj?.trackingMode === 'LOT_BATCH' && (type === 'RECEIPT' || type === 'TRANSFER' || type === 'DELIVERY')) {
        const qty = Number(item.quantity);
        const allocs = (item.lotAllocations || []).filter((l) => Number(l.quantity) > 0);
        if (type === 'RECEIPT') {
          if (allocs.length === 0) {
            setError(`Lot-tracked product "${prodObj.name}" requires supplier lot number and expiry date.`);
            return;
          }
          for (const alloc of allocs) {
            if (!String(alloc.lotNumber || '').trim() || !alloc.expiryDate) {
              setError(`Each lot row for "${prodObj.name}" requires both supplier lot number and expiry date.`);
              return;
            }
          }
        }
        if (allocs.length > 0) {
          const allocSum = allocs.reduce((acc, l) => acc + (Number(l.quantity) || 0), 0);
          if (Math.abs(allocSum - qty) > 1e-6) {
            setError(`Lot allocation sum (${allocSum}) must match item quantity (${qty}) for "${prodObj.name}".`);
            return;
          }
        }
      }
    }

    setLoading(true);
    setError(null);

    // Verify stock availability when delivering goods
    if (type === 'DELIVERY' && deliverAndBill) {
      for (let item of formData.items) {
        const available = stockLevels[item.product] ?? 0;
        const prodObj = products.find(p => p._id === item.product);
        if (Number(item.quantity) > available) {
          setError(`Cannot deliver goods: Requested ${item.quantity} units of "${prodObj?.name || 'Product'}", but only ${available} units are available in ${warehouses.find(w => w._id === formData.sourceWarehouse)?.name || 'this warehouse'}.`);
          setLoading(false);
          return;
        }
      }
    }

    const submissionKey = pendingSubmission?.idempotencyKey || `kf-op-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const payload = {
      type,
      idempotencyKey: submissionKey,
      items: formData.items.map(i => {
        const prodObj = products.find(p => p._id === i.product);
        const cleanSerials = prodObj?.trackingMode === 'SERIAL'
          ? (i.serialNumbers || []).map(s => String(s || '').trim()).filter(Boolean)
          : [];
        const cleanLots = prodObj?.trackingMode === 'LOT_BATCH'
          ? (i.lotAllocations || [])
              .filter((l) => Number(l.quantity) > 0 && String(l.lotNumber || '').trim())
              .map((l) => ({
                lotNumber: String(l.lotNumber).trim(),
                expiryDate: l.expiryDate || null,
                quantity: Number(l.quantity),
              }))
          : [];
        return {
          product: i.product,
          quantity: Number(i.quantity),
          unitCost: Number(i.unitCost || 0),
          ...(cleanSerials.length > 0 ? { serialNumbers: cleanSerials } : {}),
          ...(cleanLots.length > 0 ? { lotAllocations: cleanLots } : {})
        };
      })
    };

    if (type === 'RECEIPT' || type === 'TRANSFER' || type === 'ADJUSTMENT') {
      payload.destinationWarehouse = formData.destinationWarehouse;
    }
    if (type === 'DELIVERY') {
      payload.sourceWarehouse = formData.sourceWarehouse;
      payload.customer = formData.customer;
    } else if (type === 'TRANSFER') {
      payload.sourceWarehouse = formData.sourceWarehouse;
    }
    if (type === 'TRANSFER' && formData.sourceWarehouse === formData.destinationWarehouse) {
      setError('Source and destination warehouses must be different.');
      setLoading(false);
      return;
    }

    let createdOpId = pendingSubmission?.operationId || null;
    try {
      if (!createdOpId) {
        const opRes = await api.post('/inventory/operations', payload);
        createdOpId = opRes.data._id;
      }

      if (type === 'DELIVERY' && deliverAndBill) {
        // Automatically dispatch goods (deduct physical warehouse stock) and generate tax invoice
        await api.post(`/invoices/from-delivery/${createdOpId}`, {
          dispatchGoods: true,
          isInterState,
          customer: formData.customer
        });
        toast.success(`Goods Dispatched & Tax Invoice Generated for #${createdOpId.slice(-6).toUpperCase()}!`);
      } else {
        toast.success(type === 'DELIVERY' ? 'Delivery draft order saved!' : 'Operation saved!');
      }

      setPendingSubmission(null);
      navigate(backLink);
    } catch (err) {
      const parsed = parseApiError(err, { fallback: 'Failed to process operation.' });
      setFieldErrors(parsed.fieldErrors || {});
      setError(parsed.message);
      if (parsed.isTimeout || createdOpId) {
        setPendingSubmission({ idempotencyKey: submissionKey, operationId: createdOpId, timedOut: parsed.isTimeout });
      }
      focusFirstError(parsed.fieldErrors, formRef);
      setLoading(false);
    }
  };

  if (fetching) return <div className="p-8 text-center text-gray-500">Loading form...</div>;
  if (loadError) {
    return (
      <LoadErrorState
        title="Unable to load warehouses and products"
        message={loadError.message}
        requestId={loadError.requestId}
        onRetry={loadDependencies}
      />
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-espresso-900 tracking-tight">
          New {title}
        </h1>
        <button
          onClick={() => navigate(backLink)}
          className="text-espresso-600 hover:text-espresso-900 font-semibold text-sm"
        >
          Cancel
        </button>
      </div>

      {error && (
        <div className="bg-red-50 text-red-700 p-4 rounded-2xl border border-red-200 space-y-2">
          <p className="text-sm font-medium">{error}</p>
          {pendingSubmission && (
            <button
              type="button"
              disabled={checkingStatus}
              onClick={checkPendingSubmissionStatus}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-red-300 text-red-700 text-xs font-bold hover:bg-red-50"
            >
              <RefreshCw size={13} className={checkingStatus ? 'animate-spin' : ''} />
              {checkingStatus ? 'Checking Status...' : 'Check Submission Status'}
            </button>
          )}
        </div>
      )}

      <form ref={formRef} noValidate onSubmit={handleSubmit} className="bg-[#FFFDF9] rounded-3xl shadow-editorial border border-espresso-200 overflow-hidden">
        <div className="p-6 sm:p-8 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {(type === 'DELIVERY' || type === 'TRANSFER') && (
              <div>
                <label className="block text-sm font-semibold text-espresso-800 mb-1.5">Source Warehouse *</label>
                <select
                  name="sourceWarehouse"
                  required
                  className={`w-full border rounded-xl bg-white shadow-2xs focus:outline-none focus:ring-2 p-2.5 text-espresso-900 ${fieldErrors.sourceWarehouse ? 'border-red-400 focus:ring-red-100' : 'border-espresso-200 focus:border-brand-600 focus:ring-brand-100'}`}
                  value={formData.sourceWarehouse}
                  onChange={(e) => { setFieldErrors((p) => ({ ...p, sourceWarehouse: undefined })); setFormData({...formData, sourceWarehouse: e.target.value}); }}
                >
                  <option value="">Select Source</option>
                  {warehouses.map(w => (
                    <option key={w._id} value={w._id}>{w.name}</option>
                  ))}
                </select>
                {fieldErrors.sourceWarehouse && <p className="mt-1 text-xs font-medium text-red-600">{fieldErrors.sourceWarehouse}</p>}
              </div>
            )}

            {(type === 'RECEIPT' || type === 'TRANSFER' || type === 'ADJUSTMENT') && (
              <div>
                <label className="block text-sm font-semibold text-espresso-800 mb-1.5">Destination Warehouse *</label>
                <select
                  name="destinationWarehouse"
                  required
                  className={`w-full border rounded-xl bg-white shadow-2xs focus:outline-none focus:ring-2 p-2.5 text-espresso-900 ${fieldErrors.destinationWarehouse ? 'border-red-400 focus:ring-red-100' : 'border-espresso-200 focus:border-brand-600 focus:ring-brand-100'}`}
                  value={formData.destinationWarehouse}
                  onChange={(e) => { setFieldErrors((p) => ({ ...p, destinationWarehouse: undefined })); setFormData({...formData, destinationWarehouse: e.target.value}); }}
                >
                  <option value="">Select Destination</option>
                  {warehouses.map(w => (
                    <option key={w._id} value={w._id}>{w.name}</option>
                  ))}
                </select>
                {fieldErrors.destinationWarehouse && <p className="mt-1 text-xs font-medium text-red-600">{fieldErrors.destinationWarehouse}</p>}
              </div>
            )}
          </div>

          {/* Recipient Company Details for Outbound Deliveries */}
          {type === 'DELIVERY' && (
            <div className="bg-espresso-50/80 p-5 rounded-2xl border border-espresso-200 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-espresso-900 flex items-center gap-2">
                  <Building2 size={16} className="text-brand-600" />
                  Recipient / Client Company Details (Billed To)
                </h3>
                <span className="text-[11px] text-espresso-500 font-medium">* Required for GST Bill Generation</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-espresso-700 mb-1">Client Company Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Tata Motors Ltd or Reliance Retail"
                    value={formData.customer.companyName}
                    onChange={(e) => setFormData({
                      ...formData,
                      customer: { ...formData.customer, companyName: e.target.value }
                    })}
                    className="w-full border border-espresso-200 bg-white rounded-xl p-2 text-xs focus:outline-none focus:ring-2 focus:ring-brand-100 focus:border-brand-600 font-semibold text-espresso-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-espresso-700 mb-1">Contact Person / Attn</label>
                  <input
                    type="text"
                    placeholder="e.g. Rajesh Sharma"
                    value={formData.customer.name}
                    onChange={(e) => setFormData({
                      ...formData,
                      customer: { ...formData.customer, name: e.target.value }
                    })}
                    className="w-full border border-espresso-200 bg-white rounded-xl p-2 text-xs focus:outline-none focus:ring-2 focus:ring-brand-100 focus:border-brand-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-espresso-700 mb-1">Company GSTIN</label>
                  <input
                    type="text"
                    placeholder="e.g. 27ABCDE1234F1Z5"
                    value={formData.customer.gstin}
                    onChange={(e) => setFormData({
                      ...formData,
                      customer: { ...formData.customer, gstin: e.target.value.toUpperCase() }
                    })}
                    className="w-full border border-espresso-200 bg-white rounded-xl p-2 text-xs font-mono uppercase focus:outline-none focus:ring-2 focus:ring-brand-100 focus:border-brand-600 text-brand-700 font-bold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number</label>
                  <input
                    type="text"
                    placeholder="e.g. +91 98765 43210"
                    value={formData.customer.phone}
                    onChange={(e) => setFormData({
                      ...formData,
                      customer: { ...formData.customer, phone: e.target.value }
                    })}
                    className="w-full border border-slate-300 rounded-lg p-2 text-xs focus:ring-indigo-500 focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Email Address</label>
                  <input
                    type="email"
                    placeholder="e.g. accounts@client.com"
                    value={formData.customer.email}
                    onChange={(e) => setFormData({
                      ...formData,
                      customer: { ...formData.customer, email: e.target.value }
                    })}
                    className="w-full border border-slate-300 rounded-lg p-2 text-xs focus:ring-indigo-500 focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">City & State</label>
                  <input
                    type="text"
                    placeholder="e.g. Mumbai, Maharashtra"
                    value={formData.customer.address.city}
                    onChange={(e) => setFormData({
                      ...formData,
                      customer: {
                        ...formData.customer,
                        address: {
                          ...formData.customer.address,
                          city: e.target.value,
                          state: e.target.value
                        }
                      }
                    })}
                    className="w-full border border-slate-300 rounded-lg p-2 text-xs focus:ring-indigo-500 focus:border-indigo-500"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Delivery / Street Address</label>
                  <input
                    type="text"
                    placeholder="e.g. Plot 14, MIDC Industrial Area, Phase 1"
                    value={formData.customer.address.street}
                    onChange={(e) => setFormData({
                      ...formData,
                      customer: {
                        ...formData.customer,
                        address: {
                          ...formData.customer.address,
                          street: e.target.value
                        }
                      }
                    })}
                    className="w-full border border-slate-300 rounded-lg p-2 text-xs focus:ring-indigo-500 focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Pincode</label>
                  <input
                    type="text"
                    placeholder="e.g. 400001"
                    value={formData.customer.address.pincode}
                    onChange={(e) => setFormData({
                      ...formData,
                      customer: {
                        ...formData.customer,
                        address: {
                          ...formData.customer.address,
                          pincode: e.target.value
                        }
                      }
                    })}
                    className="w-full border border-slate-300 rounded-lg p-2 text-xs font-mono focus:ring-indigo-500 focus:border-indigo-500"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Fulfillment & Invoicing Mode for Outbound Deliveries */}
          {type === 'DELIVERY' && (
            <div className="bg-indigo-50/70 p-4 sm:p-5 rounded-2xl border border-indigo-200/80 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Truck size={17} className="text-indigo-600" />
                  <h4 className="text-xs font-black uppercase tracking-wider text-indigo-950">
                    Delivery Fulfillment & Invoicing Mode
                  </h4>
                </div>
                <span className="text-[11px] font-bold text-indigo-700 bg-indigo-100/70 px-2 py-0.5 rounded-full">
                  Real-Time Dispatch
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className={`p-3 rounded-xl border cursor-pointer transition-all flex items-start gap-2.5 ${
                  deliverAndBill 
                    ? 'bg-white border-indigo-500 shadow-sm ring-1 ring-indigo-500' 
                    : 'bg-white/60 border-slate-200 hover:bg-white'
                }`}>
                  <input
                    type="radio"
                    name="deliveryMode"
                    checked={deliverAndBill}
                    onChange={() => setDeliverAndBill(true)}
                    className="mt-0.5 text-indigo-600 focus:ring-indigo-500"
                  />
                  <div>
                    <strong className="text-slate-900 block flex items-center gap-1 font-bold">
                      <Receipt size={13} className="text-indigo-600" /> Deliver Goods & Generate Bill (Recommended)
                    </strong>
                    <span className="text-[11px] text-slate-500 leading-snug block mt-0.5">
                      Verifies available on-hand inventory, immediately deducts warehouse stock, and issues the official GST Tax Invoice.
                    </span>
                  </div>
                </label>

                <label className={`p-3 rounded-xl border cursor-pointer transition-all flex items-start gap-2.5 ${
                  !deliverAndBill 
                    ? 'bg-white border-slate-500 shadow-sm ring-1 ring-slate-500' 
                    : 'bg-white/60 border-slate-200 hover:bg-white'
                }`}>
                  <input
                    type="radio"
                    name="deliveryMode"
                    checked={!deliverAndBill}
                    onChange={() => setDeliverAndBill(false)}
                    className="mt-0.5 text-slate-600 focus:ring-slate-500"
                  />
                  <div>
                    <strong className="text-slate-900 block font-bold">Save as Delivery Order Draft</strong>
                    <span className="text-[11px] text-slate-500 leading-snug block mt-0.5">
                      Logs the delivery schedule without deducting physical stock or generating customer bills yet.
                    </span>
                  </div>
                </label>
              </div>

              {deliverAndBill && (
                <div className="pt-2 border-t border-indigo-100 flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="isInterStateDelivery"
                    checked={isInterState}
                    onChange={(e) => setIsInterState(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 h-4 w-4"
                  />
                  <label htmlFor="isInterStateDelivery" className="text-xs font-semibold text-slate-700 cursor-pointer">
                    Inter-State Supply (Apply IGST 18% instead of Intra-State CGST+SGST)
                  </label>
                </div>
              )}
            </div>
          )}

          <div className="mt-8">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h3 className="text-lg font-medium text-gray-900">Line Items</h3>
              <div className="flex items-center gap-2 w-full sm:w-96">
                <div className="relative flex-1">
                  <Barcode size={16} className="absolute left-3 top-2.5 text-gray-400" />
                  <input
                    type="text"
                    data-testid="operation-barcode-input"
                    placeholder="Scan or enter barcode / SKU..."
                    value={barcodeScan}
                    onChange={(e) => setBarcodeScan(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleBarcodeScanAdd();
                      }
                    }}
                    className="w-full pl-9 pr-3 py-2 text-xs border border-indigo-200 rounded-lg bg-indigo-50/40 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleBarcodeScanAdd}
                  className="px-3 py-2 text-xs font-bold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 shrink-0"
                >
                  Scan Add
                </button>
              </div>
            </div>
            <div className="space-y-4">
              {formData.items.map((item, index) => {
                const selectedProd = products.find((p) => p._id === item.product);
                const isSerial = selectedProd?.trackingMode === 'SERIAL';
                const isLotBatch = selectedProd?.trackingMode === 'LOT_BATCH';
                const isFractional = !isSerial && isFractionalUnit(selectedProd?.unitOfMeasure);
                const qtyStep = isSerial ? '1' : isFractional ? '0.001' : '1';
                const sourceSerialOptions = availableSerials[item.product] || [];
                const lineFefo = fefoSuggestions[index];
                const targetQty = Math.max(1, Math.floor(Number(item.quantity) || 0));

                return (
                <div key={index} className="p-4 border rounded-lg bg-gray-50 space-y-3">
                  <div className="flex flex-wrap items-end gap-4">
                  <div className="flex-1 min-w-[200px]">
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Product
                      {isSerial && <span className="ml-1 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700">Serial Tracked</span>}
                      {isLotBatch && <span className="ml-1 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-purple-100 text-purple-700">Lot / Expiry (FEFO)</span>}
                    </label>
                    <select
                      required
                      className="w-full border border-gray-300 rounded-lg shadow-sm focus:ring-indigo-500 focus:border-indigo-500 p-2 bg-white"
                      value={item.product}
                      onChange={(e) => handleProductChange(index, e.target.value)}
                    >
                      <option value="">Select Product</option>
                      {products.map(p => (
                        <option key={p._id} value={p._id}>
                          {p.name}
                          {p.variantAttributes?.length ? ` (${p.variantAttributes.map(a => `${a.name}: ${a.value}`).join(', ')})` : ''}
                          {` — ${p.sku}`}
                          {p.barcode ? ` [${p.barcode}]` : ''}
                          {p.trackingMode === 'SERIAL' ? ' [Serial]' : p.trackingMode === 'LOT_BATCH' ? ' [Lot/Expiry]' : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  {(type === 'DELIVERY' || type === 'TRANSFER') && item.product && (
                    <div className="w-32">
                      <label className="block text-sm font-medium text-gray-700 mb-1">Available</label>
                      <div className={`p-2 rounded-lg text-xs font-mono font-bold text-center border ${
                        (stockLevels[item.product] || 0) >= Number(item.quantity)
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-rose-50 text-rose-800 border-rose-200 animate-pulse'
                      }`}>
                        {stockLevels[item.product] ?? 0} units
                      </div>
                    </div>
                  )}

                  {(type === 'DELIVERY' || type === 'RECEIPT') && (
                    <div className="w-32">
                      <label className="block text-sm font-medium text-gray-700 mb-1">Unit Cost/Rate (₹)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        className="w-full border border-gray-300 rounded-lg shadow-sm focus:ring-indigo-500 focus:border-indigo-500 p-2 font-mono bg-white"
                        value={item.unitCost || 0}
                        onChange={(e) => {
                          const newItems = [...formData.items];
                          newItems[index].unitCost = Number(e.target.value);
                          setFormData({ ...formData, items: newItems });
                        }}
                      />
                    </div>
                  )}
                  
                  {type === 'ADJUSTMENT' && (
                    <div className="w-32">
                      <label className="block text-sm font-medium text-gray-700 mb-1">System Qty</label>
                      <input
                        type="number"
                        disabled
                        className="w-full border border-gray-300 rounded-lg shadow-sm bg-gray-100 p-2"
                        value={item.currentQty}
                      />
                    </div>
                  )}

                  <div className="w-32">
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      {type === 'ADJUSTMENT' ? 'Counted Qty' : 'Quantity'}
                      {selectedProd?.unitOfMeasure ? ` (${selectedProd.unitOfMeasure})` : ''}
                    </label>
                    <input
                      type="number"
                      min={type === 'ADJUSTMENT' ? '0' : (isFractional ? '0.001' : '1')}
                      step={qtyStep}
                      required
                      className="w-full border border-gray-300 rounded-lg shadow-sm focus:ring-indigo-500 focus:border-indigo-500 p-2 bg-white"
                      value={item.quantity}
                      onChange={(e) => handleQuantityChange(index, e.target.value)}
                    />
                  </div>

                  {type === 'ADJUSTMENT' && (
                    <div className="w-32">
                      <label className="block text-sm font-medium text-gray-700 mb-1">Delta</label>
                      <input
                        type="number"
                        disabled
                        className="w-full border border-gray-300 rounded-lg shadow-sm bg-gray-100 p-2"
                        value={Number(item.quantity) - item.currentQty}
                      />
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => removeItem(index)}
                    className="p-2 text-red-600 hover:text-red-900 bg-white border border-red-200 rounded-lg hover:bg-red-50"
                  >
                    <Trash2 size={20} />
                  </button>
                  </div>

                  {/* Serial Number Capture on Receipt */}
                  {isSerial && type === 'RECEIPT' && (
                    <div className="bg-white border border-indigo-200 rounded-lg p-3 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-indigo-900 flex items-center gap-1.5">
                          <Hash size={13} /> Enter {targetQty} unique serial number(s)
                        </span>
                        <span className="font-mono text-gray-500">
                          {(item.serialNumbers || []).filter((s) => String(s || '').trim()).length} / {targetQty} entered
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                        {Array.from({ length: targetQty }).map((_, sIdx) => (
                          <input
                            key={sIdx}
                            type="text"
                            required
                            placeholder={`Serial #${sIdx + 1} (e.g. PHN-00${sIdx + 1})`}
                            value={(item.serialNumbers || [])[sIdx] || ''}
                            onChange={(e) => handleReceiptSerialChange(index, sIdx, e.target.value)}
                            className="border border-gray-300 rounded px-2.5 py-1.5 text-xs font-mono focus:ring-2 focus:ring-indigo-500"
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Serial Number Selection on Transfer / Delivery */}
                  {isSerial && (type === 'TRANSFER' || type === 'DELIVERY') && (
                    <div className="bg-white border border-indigo-200 rounded-lg p-3 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-indigo-900 flex items-center gap-1.5">
                          <Hash size={13} /> Select {targetQty} available serial(s) at source warehouse
                        </span>
                        <span className={`font-mono font-bold ${
                          (item.serialNumbers || []).length === targetQty ? 'text-emerald-700' : 'text-amber-700'
                        }`}>
                          {(item.serialNumbers || []).length} / {targetQty} selected
                        </span>
                      </div>

                      {!formData.sourceWarehouse ? (
                        <p className="text-xs text-gray-500 italic">Select a source warehouse first to load available serials.</p>
                      ) : sourceSerialOptions.length === 0 ? (
                        <p className="text-xs text-rose-600 font-semibold">No available in-stock serial numbers found at this source warehouse.</p>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {sourceSerialOptions.map((unit) => {
                            const checked = (item.serialNumbers || []).includes(unit.serialNumber);
                            return (
                              <label
                                key={unit._id}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-mono cursor-pointer transition-all ${
                                  checked
                                    ? 'bg-indigo-600 text-white border-indigo-600 font-bold'
                                    : 'bg-gray-50 text-gray-800 border-gray-300 hover:border-indigo-400'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => handleToggleAvailableSerial(index, unit.serialNumber)}
                                  className="sr-only"
                                />
                                {unit.serialNumber}
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Lot & Expiry Capture on Receipt */}
                  {isLotBatch && type === 'RECEIPT' && (
                    <div className="bg-white border border-purple-200 rounded-lg p-3 space-y-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-purple-900 flex items-center gap-1.5">
                          <Layers size={13} /> Supplier Lot Number(s) & Expiry Date(s)
                        </span>
                        <button
                          type="button"
                          onClick={() => handleAddReceiptLot(index)}
                          className="text-[11px] font-bold bg-purple-50 text-purple-700 border border-purple-200 px-2.5 py-1 rounded-md hover:bg-purple-100"
                        >
                          + Add Another Lot in This Order
                        </button>
                      </div>
                      <div className="space-y-2">
                        {(item.lotAllocations || []).map((alloc, lIdx) => (
                          <div key={lIdx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                            <div className="sm:col-span-5">
                              <input
                                type="text"
                                required
                                placeholder="Supplier Lot # (e.g. LOT-2026-A)"
                                value={alloc.lotNumber}
                                onChange={(e) => handleReceiptLotChange(index, lIdx, 'lotNumber', e.target.value)}
                                className="w-full border border-gray-300 rounded px-2.5 py-1.5 text-xs font-mono"
                              />
                            </div>
                            <div className="sm:col-span-4">
                              <input
                                type="date"
                                required
                                value={alloc.expiryDate ? String(alloc.expiryDate).slice(0, 10) : ''}
                                onChange={(e) => handleReceiptLotChange(index, lIdx, 'expiryDate', e.target.value)}
                                className="w-full border border-gray-300 rounded px-2.5 py-1.5 text-xs"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <input
                                type="number"
                                min={isFractional ? '0.001' : '1'}
                                step={qtyStep}
                                required
                                placeholder="Qty"
                                value={alloc.quantity}
                                onChange={(e) => handleReceiptLotChange(index, lIdx, 'quantity', e.target.value)}
                                className="w-full border border-gray-300 rounded px-2.5 py-1.5 text-xs font-mono"
                              />
                            </div>
                            <div className="sm:col-span-1 text-right">
                              {(item.lotAllocations || []).length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveReceiptLot(index, lIdx)}
                                  className="text-red-500 hover:text-red-700 p-1"
                                >
                                  <Trash2 size={15} />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* FEFO Suggestion & Lot Picking on Transfer / Delivery */}
                  {isLotBatch && (type === 'TRANSFER' || type === 'DELIVERY') && (
                    <div className="bg-white border border-purple-200 rounded-lg p-3 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-purple-900 flex items-center gap-1.5">
                          <Calendar size={13} /> FEFO Physical Lot Picking (Earliest Eligible Expiry First)
                        </span>
                        {formData.sourceWarehouse && (
                          <button
                            type="button"
                            onClick={() => fetchFefoSuggestion(index, item.product, item.quantity, formData.sourceWarehouse)}
                            className="text-[11px] font-bold bg-purple-50 text-purple-700 border border-purple-200 px-2.5 py-1 rounded-md hover:bg-purple-100"
                          >
                            Apply FEFO Suggestion
                          </button>
                        )}
                      </div>

                      {!formData.sourceWarehouse ? (
                        <p className="text-gray-500 italic">Select a source warehouse first to calculate earliest-expiry FEFO picks.</p>
                      ) : !lineFefo ? (
                        <p className="text-gray-400">Checking available lots...</p>
                      ) : (
                        <>
                          <div className="p-2.5 rounded-lg bg-purple-50/70 border border-purple-100 text-[11px] text-purple-950">
                            {lineFefo.explanation}
                          </div>
                          {lineFefo.eligibleLots?.length > 0 && (
                            <div className="space-y-1.5">
                              {lineFefo.eligibleLots.map((lot, idxLot) => {
                                const allocated = (item.lotAllocations || []).find(
                                  (a) => a.lotNumber.toUpperCase() === lot.lotNumber.toUpperCase()
                                );
                                return (
                                  <div key={lot._id} className="flex items-center justify-between gap-2 p-2 rounded border border-gray-200 bg-gray-50/60">
                                    <div>
                                      <span className="font-mono font-bold text-gray-900">{lot.lotNumber}</span>
                                      {idxLot === 0 && (
                                        <span className="ml-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                                          FEFO #1 Earliest Expiry
                                        </span>
                                      )}
                                      <span className="ml-2 text-gray-500">
                                        Exp: {lot.expiryDate ? new Date(lot.expiryDate).toISOString().slice(0, 10) : 'None'} • Avail: <b>{lot.quantity}</b>
                                      </span>
                                    </div>
                                    <input
                                      type="number"
                                      min="0"
                                      max={lot.quantity}
                                      value={allocated?.quantity || 0}
                                      onChange={(e) => handleOutboundLotQtyChange(index, lot, e.target.value)}
                                      className="w-20 border border-gray-300 rounded px-2 py-1 font-mono bg-white text-right"
                                    />
                                  </div>
                                );
                              })}
                            </div>
                          )}
                          {lineFefo.expiredLots?.length > 0 && (
                            <div className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded p-2">
                              Excluded Expired Lots: {lineFefo.expiredLots.map((l) => `${l.lotNumber} (exp ${new Date(l.expiryDate).toISOString().slice(0, 10)})`).join(', ')}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
                );
              })}
            </div>
            
            <button
              type="button"
              onClick={addItem}
              className="mt-4 flex items-center gap-2 text-brand-600 font-bold hover:text-brand-700"
            >
              <Plus size={20} /> Add Line Item
            </button>
          </div>
        </div>

        <div className="bg-espresso-50/70 px-6 sm:px-8 py-4 flex justify-end gap-3 border-t border-espresso-200">
          <button
            type="button"
            onClick={() => navigate(backLink)}
            className="px-4 py-2 border border-espresso-200 rounded-xl text-espresso-700 bg-white hover:bg-espresso-50 font-semibold text-sm transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={loading}
            className={`px-6 py-2 rounded-xl text-cream font-bold text-sm transition-all shadow-sm flex items-center gap-2 disabled:opacity-70 ${
              type === 'DELIVERY' && deliverAndBill
                ? 'bg-brand-600 hover:bg-brand-700 shadow-terracotta'
                : 'bg-espresso-900 hover:bg-espresso-800'
            }`}
          >
            {loading ? 'Processing...' : (
              type === 'DELIVERY' && deliverAndBill ? (
                <>
                  <Truck size={16} /> Deliver Goods & Generate Bill
                </>
              ) : (
                'Save Draft'
              )
            )}
          </button>
        </div>
      </form>
    </div>
  );
};

export default OperationForm;
