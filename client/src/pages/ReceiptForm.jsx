import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useParams, useSearchParams, Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowDownToLine,
  ClipboardList,
  PackageCheck,
  Save,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api, { parseApiError, isFractionalUnit } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import LoadErrorState from '../components/LoadErrorState';
import SupplierSelector from '../components/purchase/SupplierSelector';
import SupplierFormModal from '../components/SupplierFormModal';
import PurchaseOrderSelector from '../components/receipt/PurchaseOrderSelector';
import ReceiptLineItems from '../components/receipt/ReceiptLineItems';

const buildLinesFromPo = (po) =>
  (po?.items || [])
    .filter((l) => {
      const rem =
        l.outstandingQuantity ??
        Math.max(0, (l.orderedQuantity || 0) - (l.receivedQuantity || 0) - (l.cancelledQuantity || 0));
      return rem > 0;
    })
    .map((line) => {
      const tracking = line.product?.trackingMode || 'QUANTITY';
      const rem =
        line.outstandingQuantity ??
        Math.max(0, (line.orderedQuantity || 0) - (line.receivedQuantity || 0) - (line.cancelledQuantity || 0));
      return {
        purchaseOrderItemId: line._id,
        product: line.product?._id,
        productName: line.product?.name || 'Product',
        sku: line.product?.sku || '',
        unitOfMeasure: line.product?.unitOfMeasure || 'Units',
        trackingMode: tracking,
        orderedQuantity: line.orderedQuantity,
        previouslyReceived: line.receivedQuantity || 0,
        outstandingQuantity: rem,
        quantity: rem,
        unitCost: Number(line.unitCost ?? line.product?.costPrice ?? 0),
        serialNumbers: tracking === 'SERIAL' ? Array.from({ length: Math.floor(rem) }, () => '') : [],
        lotAllocations: tracking === 'LOT_BATCH' ? [{ lotNumber: '', expiryDate: '', quantity: rem }] : [],
      };
    });

export default function ReceiptForm() {
  const { id } = useParams(); // defined when editing DRAFT /receipts/:id/edit
  const isEditDraft = Boolean(id);
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, role } = useAuth();
  const isCompanyAdmin =
    role === 'COMPANY_ADMIN' ||
    role === 'ADMIN' ||
    user?.role === 'COMPANY_ADMIN' ||
    user?.role === 'ADMIN';
  const isManager = role === 'MANAGER' || user?.role === 'MANAGER' || isCompanyAdmin;

  const urlPoId = searchParams.get('purchaseOrderId') || '';
  const urlMode = searchParams.get('mode');
  const urlWarehouse = searchParams.get('warehouse') || '';

  const [receiptMode, setReceiptMode] = useState(
    urlPoId || urlMode === 'po' ? 'po' : 'direct'
  );

  const [eligibleOrders, setEligibleOrders] = useState([]);
  const [selectedPo, setSelectedPo] = useState(null);
  const [activeSuppliers, setActiveSuppliers] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [products, setProducts] = useState([]);

  const [supplierId, setSupplierId] = useState('');
  const [destinationWarehouse, setDestinationWarehouse] = useState(urlWarehouse);
  const [supplierReference, setSupplierReference] = useState('');
  const [receiptDate, setReceiptDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState([]);
  const [barcodeScan, setBarcodeScan] = useState('');

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [pendingKey, setPendingKey] = useState(null);
  const [checkingStatus, setCheckingStatus] = useState(false);

  const [quickSupplierOpen, setQuickSupplierOpen] = useState(false);
  const [quickSupplierName, setQuickSupplierName] = useState('');
  const supplierTriggerRef = useRef(null);

  const loadInitialData = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);

      const requests = [
        api.get('/purchase-orders?eligibleForReceipt=true'),
        api.get('/suppliers?activeOnly=true'),
        api.get('/warehouses?activeOnly=true'),
        api.get('/products'),
      ];
      if (urlPoId) requests.push(api.get(`/purchase-orders/${urlPoId}`));
      if (isEditDraft) requests.push(api.get(`/inventory/operations/${id}`));

      const responses = await Promise.all(requests);
      const poList = responses[0].data || [];
      const supList = responses[1].data || [];
      const whList = responses[2].data || [];
      const prodList = responses[3].data || [];

      setEligibleOrders(poList);
      setActiveSuppliers(supList);
      setWarehouses(whList);
      setProducts(prodList);

      let cursor = 4;
      if (urlPoId) {
        const fetchedPo = responses[cursor].data;
        cursor += 1;
        if (!['APPROVED', 'PARTIALLY_RECEIVED'].includes(fetchedPo.status)) {
          setFormError(
            `Purchase order ${fetchedPo.poNumber} is '${fetchedPo.status}' and cannot receive more stock.`
          );
          setSelectedPo(fetchedPo);
          setReceiptMode('po');
        } else {
          setReceiptMode('po');
          setSelectedPo(fetchedPo);
          setSupplierId(fetchedPo.supplier?._id || '');
          setDestinationWarehouse(fetchedPo.destinationWarehouse?._id || '');
          setItems(buildLinesFromPo(fetchedPo));
        }
      } else if (isEditDraft) {
        const draft = responses[cursor].data;
        if (draft.type !== 'RECEIPT') {
          setFormError('Selected operation is not a goods receipt.');
        } else if (draft.status !== 'DRAFT') {
          setFormError(
            `Receipt in '${draft.status}' status is already posted and cannot be edited.`
          );
        } else {
          setDestinationWarehouse(draft.destinationWarehouse?._id || draft.destinationWarehouse || '');
          setSupplierId(draft.supplier?._id || draft.supplier || '');
          setSupplierReference(draft.supplierReference || '');
          setReceiptDate(
            draft.receiptDate
              ? new Date(draft.receiptDate).toISOString().slice(0, 10)
              : new Date(draft.createdAt).toISOString().slice(0, 10)
          );
          setNotes(draft.notes || '');

          let fetchedDraftPo = null;
          if (draft.purchaseOrder?._id) {
            setReceiptMode('po');
            const poRes = await api.get(`/purchase-orders/${draft.purchaseOrder._id}`);
            fetchedDraftPo = poRes.data;
            setSelectedPo(fetchedDraftPo);
          } else {
            setReceiptMode('direct');
          }

          setItems(
            (draft.items || []).map((l) => {
              const pObj = l.product?._id
                ? l.product
                : prodList.find((p) => p._id === l.product);
              const matchedPoLine = fetchedDraftPo?.items?.find(
                (pl) =>
                  String(pl._id) === String(l.purchaseOrderItemId) ||
                  String(pl.product?._id || pl.product) === String(l.product?._id || l.product)
              );
              return {
                purchaseOrderItemId: l.purchaseOrderItemId || matchedPoLine?._id || null,
                product: l.product?._id || l.product,
                productName: pObj?.name || 'Product',
                sku: pObj?.sku || '',
                unitOfMeasure: pObj?.unitOfMeasure || 'Units',
                trackingMode: pObj?.trackingMode || 'QUANTITY',
                orderedQuantity: matchedPoLine ? matchedPoLine.orderedQuantity : l.quantity,
                previouslyReceived: matchedPoLine ? matchedPoLine.receivedQuantity || 0 : 0,
                outstandingQuantity: matchedPoLine
                  ? matchedPoLine.outstandingQuantity ??
                    Math.max(
                      0,
                      (matchedPoLine.orderedQuantity || 0) -
                        (matchedPoLine.receivedQuantity || 0) -
                        (matchedPoLine.cancelledQuantity || 0)
                    )
                  : l.quantity,
                quantity: l.quantity,
                unitCost: l.unitCost ?? 0,
                serialNumbers: l.serialNumbers || [],
                lotAllocations: l.lotAllocations || [],
              };
            })
          );
        }
      } else {
        setItems([{ product: '', quantity: 1, unitCost: 0, trackingMode: 'QUANTITY' }]);
      }
    } catch (err) {
      setLoadError(parseApiError(err, { fallback: 'Could not load goods receipt workspace.' }));
    } finally {
      setLoading(false);
    }
  }, [id, isEditDraft, urlPoId]);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  const handleModeSwitch = (nextMode) => {
    if (isEditDraft) return;
    setFormError('');
    setReceiptMode(nextMode);
    if (nextMode === 'direct') {
      setSelectedPo(null);
      setItems([{ product: '', quantity: 1, unitCost: 0, trackingMode: 'QUANTITY' }]);
    } else {
      setItems(selectedPo ? buildLinesFromPo(selectedPo) : []);
    }
  };

  const handleSelectPo = (po) => {
    setFormError('');
    setSelectedPo(po);
    setSupplierId(po.supplier?._id || '');
    setDestinationWarehouse(po.destinationWarehouse?._id || '');
    setItems(buildLinesFromPo(po));
  };

  const handleScanBarcode = () => {
    const code = barcodeScan.trim();
    if (!code) return;
    const lower = code.toLowerCase();
    const matched = products.find(
      (p) =>
        (p.barcode && p.barcode.toLowerCase() === lower) ||
        (p.sku && p.sku.toLowerCase() === lower)
    );
    if (!matched) {
      toast.error(`No product found for code "${code}".`);
      return;
    }
    const existingIdx = items.findIndex((i) => i.product === matched._id);
    if (existingIdx !== -1) {
      const next = [...items];
      next[existingIdx].quantity = (Number(next[existingIdx].quantity) || 0) + 1;
      setItems(next);
    } else {
      setItems((prev) => [
        ...prev.filter((i) => i.product),
        {
          product: matched._id,
          trackingMode: matched.trackingMode || 'QUANTITY',
          unitOfMeasure: matched.unitOfMeasure || 'Units',
          quantity: 1,
          unitCost: matched.costPrice ?? 0,
          serialNumbers: matched.trackingMode === 'SERIAL' ? [''] : [],
          lotAllocations:
            matched.trackingMode === 'LOT_BATCH'
              ? [{ lotNumber: '', expiryDate: '', quantity: 1 }]
              : [],
        },
      ]);
    }
    toast.success(`Added ${matched.name} (${matched.sku})`);
    setBarcodeScan('');
  };

  const validateAndBuildItemsPayload = () => {
    const built = [];
    const seenSerials = new Set();

    for (const line of items) {
      const qty = Number(line.quantity) || 0;
      if (receiptMode === 'po' && qty === 0) {
        continue; // Allowed in PO partial receiving as long as >= 1 positive line exists
      }
      if (!line.product) {
        return { error: 'Select a product on every line item.' };
      }
      if (qty <= 0) {
        return { error: 'Receipt quantity must be greater than zero.' };
      }
      if (receiptMode === 'po' && line.outstandingQuantity !== undefined && qty > line.outstandingQuantity) {
        return {
          error: `Cannot receive more than ${line.outstandingQuantity} remaining units for ${line.productName}.`,
        };
      }

      const prodObj = products.find((p) => p._id === line.product);
      const tracking = line.trackingMode || prodObj?.trackingMode || 'QUANTITY';
      const uom = line.unitOfMeasure || prodObj?.unitOfMeasure || 'Units';

      if (tracking !== 'SERIAL' && !isFractionalUnit(uom) && !Number.isInteger(qty)) {
        return {
          error: `${prodObj?.name || 'Item'} measured in ${uom} requires a whole number quantity.`,
        };
      }

      const cost = Number(line.unitCost);
      if (!Number.isFinite(cost) || cost < 0) {
        return { error: 'Unit cost must be 0 or greater.' };
      }

      const entry = {
        product: line.product,
        quantity: qty,
        unitCost: cost,
        ...(line.purchaseOrderItemId ? { purchaseOrderItemId: line.purchaseOrderItemId } : {}),
      };

      if (tracking === 'SERIAL') {
        if (!Number.isInteger(qty)) {
          return { error: `Serial-tracked item "${prodObj?.name || line.productName}" requires whole numbers.` };
        }
        const cleanSerials = (line.serialNumbers || [])
          .map((s) => String(s || '').trim())
          .filter(Boolean);
        if (cleanSerials.length !== qty) {
          return {
            error: `Enter exactly ${qty} serial number(s) for "${prodObj?.name || line.productName}".`,
          };
        }
        for (const sn of cleanSerials) {
          const upper = sn.toUpperCase();
          if (seenSerials.has(upper)) {
            return { error: `Duplicate serial number "${sn}" cannot be used twice.` };
          }
          seenSerials.add(upper);
        }
        entry.serialNumbers = cleanSerials;
      } else if (tracking === 'LOT_BATCH') {
        const cleanLots = (line.lotAllocations || [])
          .map((l) => ({
            lotNumber: String(l.lotNumber || '').trim(),
            expiryDate: l.expiryDate || null,
            quantity: Number(l.quantity) || 0,
          }))
          .filter((l) => l.quantity > 0);
        if (cleanLots.length === 0 || cleanLots.some((l) => !l.lotNumber || !l.expiryDate)) {
          return {
            error: `Enter lot number and expiry date for "${prodObj?.name || line.productName}".`,
          };
        }
        entry.lotAllocations = cleanLots;
        entry.lotNumber = cleanLots[0].lotNumber;
        entry.expiryDate = cleanLots[0].expiryDate;
      }

      built.push(entry);
    }

    if (built.length === 0) {
      return { error: 'Enter at least one positive received quantity.' };
    }
    return { items: built };
  };

  const checkPendingStatus = async () => {
    if (!pendingKey) return;
    setCheckingStatus(true);
    try {
      const res = await api.get('/inventory/operations?type=RECEIPT');
      const found = (res.data || []).find((o) => o.idempotencyKey === pendingKey);
      if (found) {
        toast.success(`Receipt ${found.receiptNumber || ''} already recorded (${found.status}).`);
        navigate('/receipts');
        return;
      }
      setFormError('No matching receipt was recorded yet. You may submit again.');
      setPendingKey(null);
    } catch (err) {
      setFormError(parseApiError(err, { fallback: 'Could not check status.' }).message);
    } finally {
      setCheckingStatus(false);
    }
  };

  const handleSubmit = async (validateNow = true) => {
    if (submitting) return;
    setFormError('');

    if (receiptMode === 'po' && !selectedPo) {
      setFormError('Select an approved or partially received purchase order.');
      return;
    }
    if (receiptMode === 'direct' && !destinationWarehouse) {
      setFormError('Select a destination warehouse.');
      return;
    }

    const { error: lineErr, items: payloadItems } = validateAndBuildItemsPayload();
    if (lineErr) {
      setFormError(lineErr);
      return;
    }

    const reqIdempotencyKey =
      pendingKey ||
      `GRN-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    try {
      setSubmitting(true);

      if (receiptMode === 'po' && validateNow && !isEditDraft) {
        // Unified atomic PO receipt via single inventory transaction core
        const res = await api.post(`/purchase-orders/${selectedPo._id}/receive`, {
          items: payloadItems,
          supplierReference: supplierReference.trim(),
          receiptDate: receiptDate || undefined,
          notes: notes.trim(),
          idempotencyKey: reqIdempotencyKey,
        });
        toast.success(
          (t) => (
            <div className="flex items-center gap-3 text-xs">
              <span>{res.data?.message || 'Purchase Order receipt posted!'}</span>
              <Link
                to={`/purchase-orders?highlight=${selectedPo._id}`}
                onClick={() => toast.dismiss(t.id)}
                className="underline font-bold text-brand-300 whitespace-nowrap"
              >
                View PO
              </Link>
            </div>
          ),
          { duration: 5000 }
        );
        navigate('/receipts');
        return;
      }

      const draftPayload = {
        type: 'RECEIPT',
        destinationWarehouse,
        purchaseOrder: receiptMode === 'po' ? selectedPo._id : null,
        supplier: receiptMode === 'direct' ? supplierId || null : selectedPo?.supplier?._id || null,
        supplierReference: supplierReference.trim(),
        receiptDate: receiptDate || undefined,
        notes: notes.trim(),
        idempotencyKey: reqIdempotencyKey,
        items: payloadItems,
      };

      const opRes = isEditDraft
        ? await api.put(`/inventory/operations/${id}`, draftPayload)
        : await api.post('/inventory/operations', draftPayload);

      const savedOp = opRes.data;

      if (validateNow) {
        await api.post(`/inventory/operations/${savedOp._id}/validate`);
        toast.success(
          `Goods Receipt ${savedOp.receiptNumber || ''} validated and added to warehouse inventory.`
        );
      } else {
        toast.success(
          `Goods Receipt ${savedOp.receiptNumber || ''} saved as DRAFT (no stock added yet).`
        );
      }
      navigate('/receipts');
    } catch (err) {
      const parsed = parseApiError(err, { fallback: 'Could not process goods receipt.' });
      if (parsed.isTimeout) {
        setPendingKey(reqIdempotencyKey);
      }
      setFormError(parsed.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto space-y-6 animate-pulse">
        <div className="h-10 w-64 bg-espresso-200/70 rounded-xl" />
        <div className="h-64 bg-white rounded-2xl border border-espresso-200" />
      </div>
    );
  }

  if (loadError) {
    return (
      <LoadErrorState
        title="Could Not Load Goods Receipt Form"
        message={loadError.message}
        requestId={loadError.requestId}
        onRetry={loadInitialData}
      />
    );
  }

  const totalReceiptValue = items.reduce(
    (s, line) => s + (Number(line.quantity) || 0) * (Number(line.unitCost) || 0),
    0
  );
  const poInvalidForReceiving =
    receiptMode === 'po' &&
    selectedPo &&
    !['APPROVED', 'PARTIALLY_RECEIVED'].includes(selectedPo.status);

  return (
    <div className="max-w-5xl mx-auto space-y-6 animate-fade-in pb-10">
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/receipts')}
            aria-label="Back to goods receipts"
            className="w-10 h-10 rounded-xl bg-white border border-espresso-200 flex items-center justify-center text-espresso-700 hover:bg-espresso-50"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="text-2xl font-extrabold text-espresso-950 tracking-tight">
              {isEditDraft ? 'Edit Draft Goods Receipt' : 'New Goods Receipt'}
            </h1>
            <p className="text-xs text-espresso-500">
              Receive against an approved Purchase Order or record a Direct Goods Receipt.
            </p>
          </div>
        </div>
      </div>

      {/* Mode Switcher */}
      {!isEditDraft && (
        <div className="bg-white rounded-2xl border border-espresso-200/80 p-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => handleModeSwitch('po')}
            className={`p-3 rounded-xl text-left transition-all flex items-center gap-3 ${
              receiptMode === 'po'
                ? 'bg-brand-600 text-white shadow-terracotta'
                : 'hover:bg-espresso-50 text-espresso-800'
            }`}
          >
            <ClipboardList className="w-5 h-5 shrink-0" />
            <div>
              <div className="text-xs font-extrabold">Receive Against Purchase Order</div>
              <div className={`text-[11px] ${receiptMode === 'po' ? 'text-white/80' : 'text-espresso-500'}`}>
                Prefills supplier, warehouse, items, and unit costs from an approved PO.
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => handleModeSwitch('direct')}
            className={`p-3 rounded-xl text-left transition-all flex items-center gap-3 ${
              receiptMode === 'direct'
                ? 'bg-brand-600 text-white shadow-terracotta'
                : 'hover:bg-espresso-50 text-espresso-800'
            }`}
          >
            <ArrowDownToLine className="w-5 h-5 shrink-0" />
            <div>
              <div className="text-xs font-extrabold">Direct Goods Receipt</div>
              <div className={`text-[11px] ${receiptMode === 'direct' ? 'text-white/80' : 'text-espresso-500'}`}>
                Emergency, local market, or unplanned stock arrivals without a PO.
              </div>
            </div>
          </button>
        </div>
      )}

      {formError && (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs font-semibold text-red-800"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{formError}</span>
          </div>
          {pendingKey && (
            <button
              type="button"
              disabled={checkingStatus}
              onClick={checkPendingStatus}
              className="px-3 py-1.5 rounded-lg bg-white border border-red-300 text-red-800 font-bold inline-flex items-center gap-1"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
              Check Submission Status
            </button>
          )}
        </div>
      )}

      {/* Step 1: PO Selection (in PO mode when creating new) */}
      {receiptMode === 'po' && !isEditDraft && (
        <section className="bg-[#FFFDF9] rounded-2xl border border-espresso-200 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-espresso-950">Select Eligible Purchase Order</h2>
            {selectedPo && (
              <span className="font-mono text-xs font-bold text-brand-700">
                Selected: {selectedPo.poNumber}
              </span>
            )}
          </div>
          <PurchaseOrderSelector
            eligibleOrders={eligibleOrders}
            selectedPoId={selectedPo?._id || ''}
            onSelectPo={handleSelectPo}
            disabled={submitting}
          />
        </section>
      )}

      {/* Header Metadata Section */}
      <section className="bg-[#FFFDF9] rounded-2xl border border-espresso-200 p-5 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        {receiptMode === 'po' ? (
          <>
            <div className="space-y-1">
              <span className="text-[11px] font-bold uppercase text-espresso-500 block">
                Linked Supplier (Locked from PO)
              </span>
              <div className="h-10 px-3 rounded-xl bg-espresso-50 border border-espresso-200 flex items-center font-bold text-espresso-900">
                {selectedPo?.supplier?.name || 'Select a PO above'}
              </div>
            </div>
            <div className="space-y-1">
              <span className="text-[11px] font-bold uppercase text-espresso-500 block">
                Destination Warehouse (Locked from PO)
              </span>
              <div className="h-10 px-3 rounded-xl bg-espresso-50 border border-espresso-200 flex items-center font-bold text-espresso-900">
                {selectedPo?.destinationWarehouse?.name
                  ? `${selectedPo.destinationWarehouse.name} (${selectedPo.destinationWarehouse.code})`
                  : 'Select a PO above'}
              </div>
            </div>
          </>
        ) : (
          <>
            <SupplierSelector
              suppliers={activeSuppliers}
              value={supplierId}
              onChange={(sup) => setSupplierId(sup?._id || '')}
              canCreateSupplier={isManager}
              onRequestAddSupplier={(prefillName) => {
                setQuickSupplierName(prefillName || '');
                setQuickSupplierOpen(true);
              }}
              triggerRef={supplierTriggerRef}
              disabled={submitting}
            />

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-espresso-800">
                Destination Warehouse <span className="text-brand-600">*</span>
              </label>
              <select
                required
                disabled={submitting}
                value={destinationWarehouse}
                onChange={(e) => setDestinationWarehouse(e.target.value)}
                className="w-full h-10 px-3 bg-white border border-espresso-200 rounded-xl text-xs text-espresso-900"
              >
                <option value="">Select active warehouse...</option>
                {warehouses.map((w) => (
                  <option key={w._id} value={w._id}>
                    {w.name} ({w.code})
                  </option>
                ))}
              </select>
            </div>
          </>
        )}

        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-espresso-800">
            Supplier Reference / Challan No.
          </label>
          <input
            type="text"
            maxLength={120}
            disabled={submitting}
            placeholder="e.g. INV-8821 / DC-094"
            value={supplierReference}
            onChange={(e) => setSupplierReference(e.target.value)}
            className="w-full h-10 px-3 bg-white border border-espresso-200 rounded-xl text-xs text-espresso-900"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-espresso-800">Receipt Date</label>
          <input
            type="date"
            disabled={submitting}
            value={receiptDate}
            onChange={(e) => setReceiptDate(e.target.value)}
            className="w-full h-10 px-3 bg-white border border-espresso-200 rounded-xl text-xs text-espresso-900"
          />
        </div>

        <div className="md:col-span-2 space-y-1.5">
          <label className="block text-xs font-bold text-espresso-800">Receiving Notes</label>
          <input
            type="text"
            maxLength={1000}
            disabled={submitting}
            placeholder="Condition remarks, vehicle number, or inspection notes..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full h-10 px-3 bg-white border border-espresso-200 rounded-xl text-xs text-espresso-900"
          />
        </div>
      </section>

      {/* Line Items Section */}
      <section className="bg-[#FFFDF9] rounded-2xl border border-espresso-200 p-5">
        <ReceiptLineItems
          mode={receiptMode}
          items={items}
          products={products}
          barcodeScan={barcodeScan}
          onChangeBarcodeScan={setBarcodeScan}
          onScanBarcode={handleScanBarcode}
          onAddLine={() =>
            setItems((prev) => [
              ...prev,
              { product: '', quantity: 1, unitCost: 0, trackingMode: 'QUANTITY' },
            ])
          }
          onRemoveLine={(idx) => setItems((prev) => prev.filter((_, i) => i !== idx))}
          onUpdateLine={(idx, patch) =>
            setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)))
          }
          disabled={submitting || poInvalidForReceiving}
        />
      </section>

      {/* Footer Actions */}
      <div className="bg-white rounded-2xl border border-espresso-200 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="text-xs text-espresso-600">
          Total Receipt Valuation:{' '}
          <strong className="text-base font-extrabold text-espresso-950">
            ₹{totalReceiptValue.toLocaleString('en-IN', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </strong>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={submitting}
            onClick={() => navigate('/receipts')}
            className="h-10 px-4 rounded-xl border border-espresso-200 text-xs font-bold text-espresso-700 hover:bg-espresso-50"
          >
            Cancel
          </button>

          {!poInvalidForReceiving && (
            <>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleSubmit(false)}
                className="h-10 px-4 rounded-xl border border-espresso-300 bg-espresso-50 hover:bg-espresso-100 text-xs font-bold text-espresso-900 inline-flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                Save as Draft
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleSubmit(true)}
                className="h-10 px-5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-terracotta inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Posting Stock...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Validate &amp; Post Stock</span>
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>

      <SupplierFormModal
        isOpen={quickSupplierOpen}
        mode="quick"
        initialName={quickSupplierName}
        returnFocusRef={supplierTriggerRef}
        onClose={() => setQuickSupplierOpen(false)}
        onSaved={(saved) => {
          if (saved?.status === 'ACTIVE') {
            setActiveSuppliers((prev) => [saved, ...prev]);
            setSupplierId(saved._id);
          }
          setQuickSupplierOpen(false);
        }}
      />
    </div>
  );
}
