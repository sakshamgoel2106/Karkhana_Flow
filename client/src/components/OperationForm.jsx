import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Plus, Trash2, Truck, Receipt, Hash, Layers, Calendar,
  RefreshCw, ClipboardList, FileCheck2, Save, Package
} from 'lucide-react';
import toast from 'react-hot-toast';
import api, { parseApiError, focusFirstError, isFractionalUnit } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import LoadErrorState from './LoadErrorState';
import CustomerAddressSection from './sales/CustomerAddressSection';
import BarcodeScanInput from './sales/BarcodeScanInput';
import {
  calculateInvoiceLine,
  calculateInvoiceTotals,
  computePlaceOfSupply,
  formatINR,
  validateCustomerForm,
} from '../lib/invoiceUtils';

const createEmptyCustomer = () => ({
  customerType: 'BUSINESS',
  gstRegistrationStatus: 'UNREGISTERED',
  companyName: '',
  name: '',
  contactName: '',
  gstin: '',
  phone: '',
  email: '',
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

const OperationForm = ({ type, title, backLink }) => {
  const navigate = useNavigate();
  const { company } = useAuth();
  const isDelivery = type === 'DELIVERY';

  const [formData, setFormData] = useState({
    sourceWarehouse: '',
    destinationWarehouse: '',
    deliveryDate: new Date().toISOString().slice(0, 10),
    expectedDeliveryDate: '',
    deliveryType: 'SALES',
    deliveryMode: 'SHIPPING',
    customerReference: '',
    notes: '',
    dispatchDetails: {
      vehicleNumber: '',
      lrNumber: '',
      transporterName: '',
      ewayBillNumber: '',
    },
    items: [],
    customer: createEmptyCustomer(),
  });

  const [isInterStateOverride, setIsInterStateOverride] = useState(null);
  const [shippingCharge, setShippingCharge] = useState(0);
  const [otherCharges, setOtherCharges] = useState(0);
  const [discountTotal, setDiscountTotal] = useState(0);
  const [autoRoundOff, setAutoRoundOff] = useState(false);

  const [warehouses, setWarehouses] = useState([]);
  const [products, setProducts] = useState([]);
  const [stockMap, setStockMap] = useState({}); // productId -> { quantity, reservedQuantity, available }
  const [availableSerials, setAvailableSerials] = useState({});
  const [fefoSuggestions, setFefoSuggestions] = useState({});
  const [loadingAction, setLoadingAction] = useState(null); // 'DRAFT' | 'CONFIRM' | 'CONFIRM_BILL'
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
        api.get('/warehouses?activeOnly=true'),
        api.get('/products'),
      ]);
      const whList = whRes.data || [];
      setWarehouses(whList);
      setProducts(prodRes.data || []);
      if (isDelivery && whList.length > 0 && !formData.sourceWarehouse) {
        setFormData((prev) => ({ ...prev, sourceWarehouse: whList[0]._id }));
      }
    } catch (err) {
      setLoadError(parseApiError(err, { fallback: 'Failed to load warehouses and product catalog.' }));
    } finally {
      setFetching(false);
    }
  };

  useEffect(() => {
    loadDependencies();
  }, []);

  // Fetch stock levels (on-hand, reserved, available) & available serials on warehouse change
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
              const onHand = Number(s.quantity) || 0;
              const reserved = Number(s.reservedQuantity) || 0;
              map[s.product._id] = {
                onHand,
                reserved,
                available: Math.max(0, onHand - reserved),
              };
            }
          });
          setStockMap(map);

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
              currentQty: map[item.product]?.available ?? 0,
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
      setStockMap({});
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
      // ignore transient error
    }
  };

  const handleProductChange = (index, productId) => {
    const newItems = [...formData.items];
    const selectedProd = products.find((p) => p._id === productId);
    const isSerial = selectedProd?.trackingMode === 'SERIAL';
    const isLot = selectedProd?.trackingMode === 'LOT_BATCH';
    const qty = Math.max(1, Number(newItems[index].quantity) || 1);

    // IMPORTANT: Selling rate for DELIVERY must use product selling price (prices[0].amount), NEVER costPrice
    const sellingPrice = selectedProd?.prices?.[0]?.amount ?? 0;
    const receiptCost = selectedProd?.costPrice || selectedProd?.prices?.[0]?.amount || 0;

    newItems[index] = {
      ...newItems[index],
      product: productId,
      name: selectedProd?.name || '',
      sku: selectedProd?.sku || '',
      hsnCode: selectedProd?.hsnCode || '',
      unitOfMeasure: selectedProd?.unitOfMeasure || 'Units',
      currentQty: stockMap[productId]?.available ?? 0,
      unitPrice: isDelivery ? sellingPrice : newItems[index].unitPrice,
      unitCost: isDelivery ? 0 : receiptCost,
      taxRate: newItems[index].taxRate ?? 18,
      discount: newItems[index].discount ?? 0,
      serialNumbers: isSerial && type === 'RECEIPT' ? Array.from({ length: qty }, () => '') : [],
      lotAllocations: isLot && type === 'RECEIPT' ? [{ lotNumber: '', expiryDate: '', quantity: qty }] : [],
    };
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

  const handleBarcodeMatchProduct = (matched) => {
    const available = stockMap[matched._id]?.available ?? 0;
    const existingIdx = formData.items.findIndex((i) => i.product === matched._id);

    if (isDelivery && formData.sourceWarehouse) {
      const plannedNext = existingIdx !== -1 ? Number(formData.items[existingIdx].quantity || 0) + 1 : 1;
      if (plannedNext > available) {
        toast.error(`Only ${available} unit(s) available for ${matched.name} at this warehouse.`);
        return false;
      }
    }

    if (existingIdx !== -1) {
      if (matched.trackingMode === 'QUANTITY') {
        const updated = [...formData.items];
        updated[existingIdx] = {
          ...updated[existingIdx],
          quantity: Number(updated[existingIdx].quantity || 0) + 1,
        };
        setFormData({ ...formData, items: updated });
        toast.success(`Incremented ${matched.name} (${matched.sku})`);
        return true;
      }
      toast(`${matched.name} is already listed. Select serial/lot quantities directly on its row.`);
      return true;
    }

    const isSerial = matched.trackingMode === 'SERIAL';
    const isLot = matched.trackingMode === 'LOT_BATCH';
    const nextIdx = formData.items.length;
    const sellingPrice = matched.prices?.[0]?.amount ?? 0;
    const newLine = {
      product: matched._id,
      name: matched.name,
      sku: matched.sku || '',
      hsnCode: matched.hsnCode || '',
      unitOfMeasure: matched.unitOfMeasure || 'Units',
      quantity: 1,
      currentQty: available,
      unitPrice: isDelivery ? sellingPrice : 0,
      unitCost: isDelivery ? 0 : (matched.costPrice || sellingPrice),
      taxRate: 18,
      discount: 0,
      serialNumbers: isSerial && type === 'RECEIPT' ? [''] : [],
      lotAllocations: isLot && type === 'RECEIPT' ? [{ lotNumber: '', expiryDate: '', quantity: 1 }] : [],
    };
    setFormData((prev) => ({ ...prev, items: [...prev.items, newLine] }));
    if (isLot && (type === 'DELIVERY' || type === 'TRANSFER') && formData.sourceWarehouse) {
      fetchFefoSuggestion(nextIdx, matched._id, 1, formData.sourceWarehouse);
    }

    const attrLabel = matched.variantAttributes?.length
      ? ` (${matched.variantAttributes.map((a) => `${a.name}: ${a.value}`).join(', ')})`
      : '';
    toast.success(`Added ${matched.name}${attrLabel} [${matched.sku}]`);
    return true;
  };

  const addItem = () => {
    setFormData({
      ...formData,
      items: [
        ...formData.items,
        {
          product: '',
          quantity: 1,
          currentQty: 0,
          unitPrice: 0,
          unitCost: 0,
          taxRate: 18,
          discount: 0,
          hsnCode: '',
          serialNumbers: [],
        },
      ],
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

  const placeOfSupply = useMemo(
    () =>
      computePlaceOfSupply({
        company: company || {},
        customer: formData.customer,
        isInterState: isInterStateOverride,
      }),
    [company, formData.customer, isInterStateOverride]
  );

  const orderTotals = useMemo(
    () =>
      calculateInvoiceTotals(formData.items, placeOfSupply.isInterState, shippingCharge, discountTotal, {
        otherCharges,
        useUtgst: placeOfSupply.useUtgst,
        autoRoundOff,
      }),
    [formData.items, placeOfSupply.isInterState, placeOfSupply.useUtgst, shippingCharge, discountTotal, otherCharges, autoRoundOff]
  );

  const unitQuantityGroups = useMemo(() => {
    const groups = new Map();
    for (const item of formData.items) {
      if (!item.product) continue;
      const prod = products.find((p) => p._id === item.product);
      const uom = item.unitOfMeasure || prod?.unitOfMeasure || 'Units';
      groups.set(uom, (groups.get(uom) || 0) + (Number(item.quantity) || 0));
    }
    return Array.from(groups.entries());
  }, [formData.items, products]);

  const executeSubmission = async (actionMode) => {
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

    if (isDelivery) {
      const custErrors = validateCustomerForm(formData.customer, {
        requireShippingAddress: actionMode !== 'DRAFT' && formData.deliveryMode !== 'PICKUP',
      });
      Object.assign(clientErrors, custErrors);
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
      const prodObj = products.find((p) => p._id === item.product);
      if (type !== 'ADJUSTMENT' && Number(item.quantity) <= 0) {
        setError(`Quantity must be greater than zero for "${prodObj?.name || 'item'}".`);
        return;
      }
      if (isDelivery && Number(item.unitPrice) < 0) {
        setError(`Selling rate cannot be negative for "${prodObj?.name || 'item'}".`);
        return;
      }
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

    if (isDelivery && actionMode !== 'DRAFT') {
      for (const item of formData.items) {
        const available = stockMap[item.product]?.available ?? 0;
        const prodObj = products.find((p) => p._id === item.product);
        if (Number(item.quantity) > available) {
          setError(
            `Only ${available} unit(s) of "${prodObj?.name || 'Product'}" are available to dispatch (requested ${item.quantity}).`
          );
          return;
        }
      }
    }

    setLoadingAction(actionMode);
    setError(null);

    const submissionKey = pendingSubmission?.idempotencyKey || `kf-op-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const payload = {
      type,
      idempotencyKey: submissionKey,
      ...(isDelivery
        ? {
            validateDeliveryCustomer: actionMode !== 'DRAFT',
            deliveryDate: formData.deliveryDate || undefined,
            expectedDeliveryDate: formData.expectedDeliveryDate || undefined,
            deliveryType: formData.deliveryType,
            deliveryMode: formData.deliveryMode,
            customerReference: formData.customerReference,
            notes: formData.notes,
            isInterState: placeOfSupply.isInterState,
            shippingCharge: Number(shippingCharge) || 0,
            otherCharges: Number(otherCharges) || 0,
            discountTotal: Number(discountTotal) || 0,
            dispatchDetails: formData.dispatchDetails,
            customer: formData.customer,
          }
        : {}),
      items: formData.items.map((i) => {
        const prodObj = products.find((p) => p._id === i.product);
        const cleanSerials =
          prodObj?.trackingMode === 'SERIAL'
            ? (i.serialNumbers || []).map((s) => String(s || '').trim()).filter(Boolean)
            : [];
        const cleanLots =
          prodObj?.trackingMode === 'LOT_BATCH'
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
          ...(isDelivery
            ? {
                unitPrice: Number(i.unitPrice || 0),
                taxRate: Number(i.taxRate ?? 18),
                discount: Number(i.discount || 0),
                hsnCode: i.hsnCode || prodObj?.hsnCode || '',
                sku: i.sku || prodObj?.sku || '',
              }
            : {
                unitCost: Number(i.unitCost || 0),
              }),
          ...(cleanSerials.length > 0 ? { serialNumbers: cleanSerials } : {}),
          ...(cleanLots.length > 0 ? { lotAllocations: cleanLots } : {}),
        };
      }),
    };

    if (type === 'RECEIPT' || type === 'TRANSFER' || type === 'ADJUSTMENT') {
      payload.destinationWarehouse = formData.destinationWarehouse;
    }
    if (type === 'DELIVERY') {
      payload.sourceWarehouse = formData.sourceWarehouse;
    } else if (type === 'TRANSFER') {
      payload.sourceWarehouse = formData.sourceWarehouse;
    }

    let createdOpId = pendingSubmission?.operationId || null;
    try {
      if (!createdOpId) {
        const opRes = await api.post('/inventory/operations', payload);
        createdOpId = opRes.data._id;
      }

      if (isDelivery && actionMode === 'CONFIRM_BILL') {
        const invRes = await api.post(`/invoices/from-delivery/${createdOpId}`, {
          dispatchGoods: true,
          isInterState: placeOfSupply.isInterState,
          shippingCharge: Number(shippingCharge) || 0,
          otherCharges: Number(otherCharges) || 0,
          discountTotal: Number(discountTotal) || 0,
          autoRoundOff,
          customer: formData.customer,
        });
        toast.success(`Delivery confirmed & Invoice ${invRes.data?.invoiceNumber || ''} issued!`);
      } else if (isDelivery && actionMode === 'CONFIRM') {
        await api.post(`/inventory/operations/${createdOpId}/validate`);
        toast.success('Delivery confirmed & stock deducted!');
      } else {
        toast.success(isDelivery ? 'Delivery Order saved as draft (stock unchanged).' : 'Operation saved!');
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
      setLoadingAction(null);
    }
  };

  if (fetching) return <div className="p-8 text-center text-espresso-500">Loading form...</div>;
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
    <div className="max-w-5xl mx-auto space-y-6 pb-12">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-espresso-900 tracking-tight">
            {isDelivery ? 'New Delivery Order' : `New ${title}`}
          </h1>
          {isDelivery && (
            <p className="text-xs text-espresso-500 mt-0.5">
              Prepare customer fulfillment, verify available stock, and optionally issue an invoice.
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => navigate(backLink)}
          className="text-espresso-600 hover:text-espresso-900 font-semibold text-sm"
        >
          Back
        </button>
      </div>

      {error && (
        <div className="bg-red-50 text-red-700 p-4 rounded-2xl border border-red-200 space-y-2">
          <p className="text-sm font-semibold">{error}</p>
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

      <form
        ref={formRef}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          executeSubmission(isDelivery ? 'CONFIRM_BILL' : 'DRAFT');
        }}
        className="bg-[#FFFDF9] rounded-3xl shadow-editorial border border-espresso-200 overflow-hidden"
      >
        <div className="p-6 sm:p-8 space-y-6">
          {/* SECTION A — DELIVERY INFORMATION (OR STANDARD WAREHOUSE SELECTOR) */}
          {isDelivery ? (
            <div className="bg-espresso-50/70 p-4 sm:p-5 rounded-2xl border border-espresso-200 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-black uppercase tracking-wider text-espresso-800 flex items-center gap-2">
                  <ClipboardList size={15} className="text-brand-600" />
                  Delivery Information
                </h3>
                <span className="text-[11px] font-mono font-bold text-espresso-500 bg-white px-2.5 py-0.5 rounded-lg border border-espresso-200">
                  Delivery Ref: Auto-generated on save (DO/FY)
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs">
                <div>
                  <label className="block text-[11px] font-bold text-espresso-700 mb-1">Source Warehouse *</label>
                  <select
                    name="sourceWarehouse"
                    required
                    value={formData.sourceWarehouse}
                    onChange={(e) => {
                      setFieldErrors((p) => ({ ...p, sourceWarehouse: undefined }));
                      setFormData({ ...formData, sourceWarehouse: e.target.value });
                    }}
                    className={`w-full border rounded-xl bg-white p-2 text-xs font-semibold text-espresso-900 ${
                      fieldErrors.sourceWarehouse ? 'border-red-400' : 'border-espresso-200'
                    }`}
                  >
                    <option value="">Select Source Warehouse</option>
                    {warehouses.map((w) => (
                      <option key={w._id} value={w._id}>
                        {w.name} ({w.code})
                      </option>
                    ))}
                  </select>
                  {fieldErrors.sourceWarehouse && (
                    <p className="mt-1 text-[11px] font-semibold text-red-600">{fieldErrors.sourceWarehouse}</p>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-espresso-700 mb-1">Delivery Date *</label>
                  <input
                    type="date"
                    value={formData.deliveryDate}
                    onChange={(e) => setFormData({ ...formData, deliveryDate: e.target.value })}
                    className="w-full border border-espresso-200 rounded-xl bg-white p-2 text-xs font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-espresso-700 mb-1">Expected Delivery Date</label>
                  <input
                    type="date"
                    value={formData.expectedDeliveryDate}
                    onChange={(e) => setFormData({ ...formData, expectedDeliveryDate: e.target.value })}
                    className="w-full border border-espresso-200 rounded-xl bg-white p-2 text-xs font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-espresso-700 mb-1">Delivery Mode *</label>
                  <select
                    value={formData.deliveryMode}
                    onChange={(e) => setFormData({ ...formData, deliveryMode: e.target.value })}
                    className="w-full border border-espresso-200 rounded-xl bg-white p-2 text-xs font-semibold text-espresso-900"
                  >
                    <option value="SHIPPING">Road / Transport Shipping</option>
                    <option value="COURIER">Courier / Parcel Dispatch</option>
                    <option value="SELF_TRANSPORT">Own Fleet Delivery</option>
                    <option value="PICKUP">Customer Counter Pickup</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-espresso-700 mb-1">Delivery Type</label>
                  <select
                    value={formData.deliveryType}
                    onChange={(e) => setFormData({ ...formData, deliveryType: e.target.value })}
                    className="w-full border border-espresso-200 rounded-xl bg-white p-2 text-xs font-semibold text-espresso-900"
                  >
                    <option value="SALES">Standard Sales Order</option>
                    <option value="REPLACEMENT">Replacement / Exchange</option>
                    <option value="SAMPLE">Sample Dispatch</option>
                    <option value="WARRANTY">Warranty Replacement</option>
                    <option value="OTHER">Other Commercial Dispatch</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-espresso-700 mb-1">Customer PO / Reference</label>
                  <input
                    type="text"
                    placeholder="e.g. PO-MTR-2026-41"
                    value={formData.customerReference}
                    onChange={(e) => setFormData({ ...formData, customerReference: e.target.value })}
                    className="w-full border border-espresso-200 rounded-xl bg-white p-2 text-xs font-mono"
                  />
                </div>

                {formData.deliveryMode !== 'PICKUP' && (
                  <>
                    <div>
                      <label className="block text-[11px] font-bold text-espresso-700 mb-1">Transporter / Carrier</label>
                      <input
                        type="text"
                        placeholder="e.g. VRL Logistics"
                        value={formData.dispatchDetails.transporterName}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            dispatchDetails: { ...formData.dispatchDetails, transporterName: e.target.value },
                          })
                        }
                        className="w-full border border-espresso-200 rounded-xl bg-white p-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-espresso-700 mb-1">Vehicle / LR Number</label>
                      <input
                        type="text"
                        placeholder="e.g. DL-01-AB-1234"
                        value={formData.dispatchDetails.vehicleNumber}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            dispatchDetails: { ...formData.dispatchDetails, vehicleNumber: e.target.value.toUpperCase() },
                          })
                        }
                        className="w-full border border-espresso-200 rounded-xl bg-white p-2 text-xs font-mono uppercase"
                      />
                    </div>
                  </>
                )}

                <div className="sm:col-span-2 lg:col-span-4">
                  <label className="block text-[11px] font-bold text-espresso-700 mb-1">Internal Delivery Notes (Optional)</label>
                  <input
                    type="text"
                    placeholder="Packing instructions, gate timings, special handling..."
                    value={formData.notes}
                    onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                    className="w-full border border-espresso-200 rounded-xl bg-white p-2 text-xs"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {type === 'TRANSFER' && (
                <div>
                  <label className="block text-sm font-semibold text-espresso-800 mb-1.5">Source Warehouse *</label>
                  <select
                    name="sourceWarehouse"
                    required
                    className={`w-full border rounded-xl bg-white shadow-2xs focus:outline-none focus:ring-2 p-2.5 text-espresso-900 ${
                      fieldErrors.sourceWarehouse ? 'border-red-400 focus:ring-red-100' : 'border-espresso-200 focus:border-brand-600 focus:ring-brand-100'
                    }`}
                    value={formData.sourceWarehouse}
                    onChange={(e) => {
                      setFieldErrors((p) => ({ ...p, sourceWarehouse: undefined }));
                      setFormData({ ...formData, sourceWarehouse: e.target.value });
                    }}
                  >
                    <option value="">Select Source</option>
                    {warehouses.map((w) => (
                      <option key={w._id} value={w._id}>
                        {w.name}
                      </option>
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
                    className={`w-full border rounded-xl bg-white shadow-2xs focus:outline-none focus:ring-2 p-2.5 text-espresso-900 ${
                      fieldErrors.destinationWarehouse ? 'border-red-400 focus:ring-red-100' : 'border-espresso-200 focus:border-brand-600 focus:ring-brand-100'
                    }`}
                    value={formData.destinationWarehouse}
                    onChange={(e) => {
                      setFieldErrors((p) => ({ ...p, destinationWarehouse: undefined }));
                      setFormData({ ...formData, destinationWarehouse: e.target.value });
                    }}
                  >
                    <option value="">Select Destination</option>
                    {warehouses.map((w) => (
                      <option key={w._id} value={w._id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.destinationWarehouse && <p className="mt-1 text-xs font-medium text-red-600">{fieldErrors.destinationWarehouse}</p>}
                </div>
              )}
            </div>
          )}

          {/* SECTIONS B, C, D — CUSTOMER, BILLING & SHIPPING FOR DELIVERIES */}
          {isDelivery && (
            <CustomerAddressSection
              customer={formData.customer}
              onChange={(nextCust) => setFormData({ ...formData, customer: nextCust })}
              fieldErrors={fieldErrors}
              setFieldErrors={setFieldErrors}
              showShipping
              deliveryMode={formData.deliveryMode}
            />
          )}

          {/* SECTION E — LINE ITEMS */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-black uppercase tracking-wider text-espresso-800 flex items-center gap-2">
                <Package size={16} className="text-brand-600" />
                {isDelivery ? 'Product Line Items & Commercial Rates' : 'Line Items'}
              </h3>
              <BarcodeScanInput
                products={products}
                onMatchProduct={handleBarcodeMatchProduct}
                placeholder="Scan barcode or enter exact SKU..."
              />
            </div>

            {fieldErrors.items && <p className="text-xs font-semibold text-red-600">{fieldErrors.items}</p>}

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
                const stockInfo = stockMap[item.product] || { onHand: 0, reserved: 0, available: 0 };
                const lineCalc = isDelivery ? calculateInvoiceLine(item) : null;

                return (
                  <div key={index} className="p-4 border border-espresso-200 rounded-2xl bg-espresso-50/40 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                      <div className={isDelivery ? 'sm:col-span-4' : 'sm:col-span-5'}>
                        <label className="block text-[11px] font-bold text-espresso-700 mb-1">
                          Product *
                          {isSerial && (
                            <span className="ml-1 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-brand-100 text-brand-700">
                              Serial
                            </span>
                          )}
                          {isLotBatch && (
                            <span className="ml-1 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-purple-100 text-purple-700">
                              Lot / FEFO
                            </span>
                          )}
                        </label>
                        <select
                          required
                          className="w-full border border-espresso-200 rounded-xl p-2 text-xs bg-white font-semibold text-espresso-900"
                          value={item.product}
                          onChange={(e) => handleProductChange(index, e.target.value)}
                        >
                          <option value="">Select Product</option>
                          {products.map((p) => (
                            <option key={p._id} value={p._id}>
                              {p.name}
                              {p.variantAttributes?.length
                                ? ` (${p.variantAttributes.map((a) => `${a.name}: ${a.value}`).join(', ')})`
                                : ''}
                              {` — ${p.sku}`}
                              {isDelivery ? ` • ₹${p.prices?.[0]?.amount || 0}` : ''}
                            </option>
                          ))}
                        </select>
                        {isDelivery && selectedProd && (
                          <div className="mt-1 flex flex-wrap gap-2 text-[10px] font-mono text-espresso-500">
                            <span>SKU: {selectedProd.sku}</span>
                            {selectedProd.barcode && <span>Barcode: {selectedProd.barcode}</span>}
                            {selectedProd.hsnCode && <span>HSN: {selectedProd.hsnCode}</span>}
                          </div>
                        )}
                      </div>

                      {(type === 'DELIVERY' || type === 'TRANSFER') && item.product && (
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-bold text-espresso-700 mb-1">Available Stock</label>
                          <div
                            className={`p-2 rounded-xl text-[11px] font-mono font-bold text-center border ${
                              stockInfo.available >= Number(item.quantity)
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-rose-50 text-rose-800 border-rose-200'
                            }`}
                          >
                            {stockInfo.available} {selectedProd?.unitOfMeasure || 'Units'}
                            {stockInfo.reserved > 0 && (
                              <span className="block text-[9px] font-normal text-espresso-500">
                                ({stockInfo.reserved} reserved)
                              </span>
                            )}
                          </div>
                        </div>
                      )}

                      {isDelivery ? (
                        <>
                          <div className="sm:col-span-1">
                            <label className="block text-[11px] font-bold text-espresso-700 mb-1">Qty</label>
                            <input
                              type="number"
                              min={isFractional ? '0.001' : '1'}
                              step={qtyStep}
                              required
                              className="w-full border border-espresso-200 rounded-xl p-2 text-xs font-mono bg-white text-center font-bold"
                              value={item.quantity}
                              onChange={(e) => handleQuantityChange(index, e.target.value)}
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-bold text-espresso-700 mb-1">Selling Rate (₹)</label>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              required
                              className="w-full border border-espresso-200 rounded-xl p-2 text-xs font-mono bg-white text-right font-bold"
                              value={item.unitPrice ?? 0}
                              onChange={(e) => {
                                const newItems = [...formData.items];
                                newItems[index].unitPrice = Number(e.target.value);
                                setFormData({ ...formData, items: newItems });
                              }}
                            />
                          </div>
                          <div className="sm:col-span-1">
                            <label className="block text-[11px] font-bold text-espresso-700 mb-1">Disc %</label>
                            <input
                              type="number"
                              min="0"
                              max="100"
                              step="0.01"
                              className="w-full border border-espresso-200 rounded-xl p-2 text-xs font-mono bg-white text-right"
                              value={item.discount ?? 0}
                              onChange={(e) => {
                                const newItems = [...formData.items];
                                newItems[index].discount = Number(e.target.value);
                                setFormData({ ...formData, items: newItems });
                              }}
                            />
                          </div>
                          <div className="sm:col-span-1">
                            <label className="block text-[11px] font-bold text-espresso-700 mb-1">GST %</label>
                            <select
                              value={item.taxRate ?? 18}
                              onChange={(e) => {
                                const newItems = [...formData.items];
                                newItems[index].taxRate = Number(e.target.value);
                                setFormData({ ...formData, items: newItems });
                              }}
                              className="w-full border border-espresso-200 rounded-xl p-2 text-xs font-mono bg-white"
                            >
                              {[0, 5, 12, 18, 28].map((r) => (
                                <option key={r} value={r}>
                                  {r}%
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-1 flex items-center justify-between gap-2 pb-1">
                            <div className="text-right font-mono font-bold text-xs text-espresso-900">
                              <span className="block text-[9px] font-sans text-espresso-400">Total</span>
                              {formatINR(lineCalc?.lineTotal || 0)}
                            </div>
                            <button
                              type="button"
                              onClick={() => removeItem(index)}
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg"
                              aria-label="Remove item"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </>
                      ) : (
                        <>
                          {type === 'RECEIPT' && (
                            <div className="sm:col-span-2">
                              <label className="block text-[11px] font-bold text-espresso-700 mb-1">Unit Cost (₹)</label>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                className="w-full border border-espresso-200 rounded-xl p-2 text-xs font-mono bg-white"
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
                            <div className="sm:col-span-2">
                              <label className="block text-[11px] font-bold text-espresso-700 mb-1">System Qty</label>
                              <input
                                type="number"
                                disabled
                                className="w-full border border-espresso-200 rounded-xl bg-espresso-100 p-2 text-xs font-mono"
                                value={item.currentQty}
                              />
                            </div>
                          )}

                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-bold text-espresso-700 mb-1">
                              {type === 'ADJUSTMENT' ? 'Counted Qty' : 'Quantity'}
                              {selectedProd?.unitOfMeasure ? ` (${selectedProd.unitOfMeasure})` : ''}
                            </label>
                            <input
                              type="number"
                              min={type === 'ADJUSTMENT' ? '0' : isFractional ? '0.001' : '1'}
                              step={qtyStep}
                              required
                              className="w-full border border-espresso-200 rounded-xl p-2 text-xs font-mono bg-white"
                              value={item.quantity}
                              onChange={(e) => handleQuantityChange(index, e.target.value)}
                            />
                          </div>

                          {type === 'ADJUSTMENT' && (
                            <div className="sm:col-span-2">
                              <label className="block text-[11px] font-bold text-espresso-700 mb-1">Delta</label>
                              <input
                                type="number"
                                disabled
                                className="w-full border border-espresso-200 rounded-xl bg-espresso-100 p-2 text-xs font-mono"
                                value={Number(item.quantity) - item.currentQty}
                              />
                            </div>
                          )}

                          <div className="sm:col-span-1 flex justify-end">
                            <button
                              type="button"
                              onClick={() => removeItem(index)}
                              className="p-2 text-red-600 hover:bg-red-50 bg-white border border-red-200 rounded-xl"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </>
                      )}
                    </div>

                    {/* Serial Number Capture on Receipt */}
                    {isSerial && type === 'RECEIPT' && (
                      <div className="bg-white border border-indigo-200 rounded-xl p-3 space-y-2">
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
                              placeholder={`Serial #${sIdx + 1}`}
                              value={(item.serialNumbers || [])[sIdx] || ''}
                              onChange={(e) => handleReceiptSerialChange(index, sIdx, e.target.value)}
                              className="border border-gray-300 rounded-lg px-2.5 py-1.5 text-xs font-mono"
                            />
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Serial Number Selection on Transfer / Delivery */}
                    {isSerial && (type === 'TRANSFER' || type === 'DELIVERY') && (
                      <div className="bg-white border border-espresso-200 rounded-xl p-3 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-espresso-900 flex items-center gap-1.5">
                            <Hash size={13} /> Select {targetQty} available serial(s) at source warehouse
                          </span>
                          <span
                            className={`font-mono font-bold ${
                              (item.serialNumbers || []).length === targetQty ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {(item.serialNumbers || []).length} / {targetQty} selected
                          </span>
                        </div>
                        {!formData.sourceWarehouse ? (
                          <p className="text-xs text-espresso-500 italic">Select a source warehouse first.</p>
                        ) : sourceSerialOptions.length === 0 ? (
                          <p className="text-xs text-rose-600 font-semibold">No in-stock serial numbers found at this warehouse.</p>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {sourceSerialOptions.map((unit) => {
                              const checked = (item.serialNumbers || []).includes(unit.serialNumber);
                              return (
                                <label
                                  key={unit._id}
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-mono cursor-pointer transition-all ${
                                    checked
                                      ? 'bg-brand-600 text-cream border-brand-600 font-bold'
                                      : 'bg-espresso-50 text-espresso-800 border-espresso-200'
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
                      <div className="bg-white border border-purple-200 rounded-xl p-3 space-y-2.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-purple-900 flex items-center gap-1.5">
                            <Layers size={13} /> Supplier Lot Number(s) & Expiry Date(s)
                          </span>
                          <button
                            type="button"
                            onClick={() => handleAddReceiptLot(index)}
                            className="text-[11px] font-bold bg-purple-50 text-purple-700 border border-purple-200 px-2.5 py-1 rounded-md hover:bg-purple-100"
                          >
                            + Add Lot
                          </button>
                        </div>
                        <div className="space-y-2">
                          {(item.lotAllocations || []).map((alloc, lIdx) => (
                            <div key={lIdx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                              <div className="sm:col-span-5">
                                <input
                                  type="text"
                                  required
                                  placeholder="Supplier Lot #"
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

                    {/* FEFO Lot Picking */}
                    {isLotBatch && (type === 'TRANSFER' || type === 'DELIVERY') && (
                      <div className="bg-white border border-purple-200 rounded-xl p-3 space-y-2.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-purple-900 flex items-center gap-1.5">
                            <Calendar size={13} /> FEFO Physical Lot Picking (Earliest Eligible Expiry First)
                          </span>
                          {formData.sourceWarehouse && (
                            <button
                              type="button"
                              onClick={() => fetchFefoSuggestion(index, item.product, item.quantity, formData.sourceWarehouse)}
                              className="text-[11px] font-bold bg-purple-50 text-purple-700 border border-purple-200 px-2.5 py-1 rounded-md"
                            >
                              Apply FEFO Suggestion
                            </button>
                          )}
                        </div>
                        {!formData.sourceWarehouse ? (
                          <p className="text-gray-500 italic">Select a source warehouse first.</p>
                        ) : !lineFefo ? (
                          <p className="text-gray-400">Checking available lots...</p>
                        ) : (
                          <>
                            <div className="p-2.5 rounded-lg bg-purple-50/70 border border-purple-100 text-[11px] text-purple-950">
                              {lineFefo.explanation}
                            </div>
                            {lineFefo.eligibleLots?.map((lot, idxLot) => {
                              const allocated = (item.lotAllocations || []).find(
                                (a) => a.lotNumber.toUpperCase() === lot.lotNumber.toUpperCase()
                              );
                              return (
                                <div key={lot._id} className="flex items-center justify-between gap-2 p-2 rounded border border-gray-200 bg-gray-50/60">
                                  <div>
                                    <span className="font-mono font-bold text-gray-900">{lot.lotNumber}</span>
                                    {idxLot === 0 && (
                                      <span className="ml-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                                        FEFO #1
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
              className="inline-flex items-center gap-2 text-xs font-bold text-brand-700 bg-brand-50 hover:bg-brand-100 px-3.5 py-2 rounded-xl border border-brand-200"
            >
              <Plus size={15} /> Add Product Row
            </button>
          </div>

          {/* SECTION F — DYNAMIC ORDER SUMMARY FOR DELIVERIES */}
          {isDelivery && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2 border-t border-espresso-200">
              <div className="bg-espresso-50/60 p-4 sm:p-5 rounded-2xl border border-espresso-200 space-y-3 text-xs">
                <h4 className="text-xs font-black uppercase tracking-wider text-espresso-800">
                  Tax Mode & Order Charges
                </h4>
                <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-xl border border-espresso-200">
                  <div>
                    <div className="font-bold text-espresso-900">
                      Place of Supply: {placeOfSupply.placeOfSupplyName || 'Intra-State'}
                      {placeOfSupply.placeOfSupplyCode ? ` (${placeOfSupply.placeOfSupplyCode})` : ''}
                    </div>
                    <div className="text-[11px] text-espresso-500">
                      {placeOfSupply.isInterState
                        ? 'Inter-State GST (IGST applied)'
                        : placeOfSupply.useUtgst
                        ? 'Union Territory Supply (CGST + UTGST applied)'
                        : 'Intra-State Supply (CGST + SGST applied)'}
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-2 font-bold text-espresso-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={placeOfSupply.isInterState}
                      onChange={(e) => setIsInterStateOverride(e.target.checked)}
                      className="rounded border-espresso-300 text-brand-600 focus:ring-brand-500"
                    />
                    Force IGST
                  </label>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-espresso-700 mb-1">Shipping (₹)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={shippingCharge}
                      onChange={(e) => setShippingCharge(e.target.value)}
                      className="w-full px-3 py-1.5 border border-espresso-200 rounded-xl bg-white font-mono text-right"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-espresso-700 mb-1">Other Charges (₹)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={otherCharges}
                      onChange={(e) => setOtherCharges(e.target.value)}
                      className="w-full px-3 py-1.5 border border-espresso-200 rounded-xl bg-white font-mono text-right"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-espresso-700 mb-1">Extra Discount (₹)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={discountTotal}
                      onChange={(e) => setDiscountTotal(e.target.value)}
                      className="w-full px-3 py-1.5 border border-espresso-200 rounded-xl bg-white font-mono text-right"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs font-semibold text-espresso-700 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={autoRoundOff}
                    onChange={(e) => setAutoRoundOff(e.target.checked)}
                    className="rounded border-espresso-300 text-brand-600 focus:ring-brand-500"
                  />
                  Auto round-off Grand Total to nearest Rupee
                </label>
              </div>

              <div className="bg-espresso-50 p-5 rounded-2xl border border-espresso-200 space-y-2 text-xs">
                <div className="flex justify-between text-espresso-600">
                  <span>Selected Lines / Quantities:</span>
                  <span className="font-mono font-bold text-espresso-900">
                    {formData.items.filter((i) => i.product).length} line(s)
                    {unitQuantityGroups.length > 0
                      ? ` • ${unitQuantityGroups.map(([u, q]) => `${q} ${u}`).join(', ')}`
                      : ''}
                  </span>
                </div>
                <div className="flex justify-between text-espresso-700">
                  <span>Taxable Subtotal:</span>
                  <span className="font-mono font-bold">{formatINR(orderTotals.subtotal)}</span>
                </div>
                {placeOfSupply.isInterState ? (
                  <div className="flex justify-between text-espresso-700">
                    <span>IGST:</span>
                    <span className="font-mono font-bold">{formatINR(orderTotals.igst)}</span>
                  </div>
                ) : (
                  <>
                    <div className="flex justify-between text-espresso-700">
                      <span>CGST:</span>
                      <span className="font-mono font-bold">{formatINR(orderTotals.cgst)}</span>
                    </div>
                    <div className="flex justify-between text-espresso-700">
                      <span>{placeOfSupply.useUtgst ? 'UTGST' : 'SGST'}:</span>
                      <span className="font-mono font-bold">
                        {formatINR(placeOfSupply.useUtgst ? orderTotals.utgst : orderTotals.sgst)}
                      </span>
                    </div>
                  </>
                )}
                {orderTotals.shippingCharge > 0 && (
                  <div className="flex justify-between text-espresso-700">
                    <span>Shipping Charges:</span>
                    <span className="font-mono">{formatINR(orderTotals.shippingCharge)}</span>
                  </div>
                )}
                {orderTotals.otherCharges > 0 && (
                  <div className="flex justify-between text-espresso-700">
                    <span>Other Charges:</span>
                    <span className="font-mono">{formatINR(orderTotals.otherCharges)}</span>
                  </div>
                )}
                {orderTotals.discountTotal > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Order Discount:</span>
                    <span className="font-mono">- {formatINR(orderTotals.discountTotal)}</span>
                  </div>
                )}
                {orderTotals.roundOff !== 0 && (
                  <div className="flex justify-between text-espresso-500">
                    <span>Round-off:</span>
                    <span className="font-mono">{orderTotals.roundOff > 0 ? '+' : ''}{formatINR(orderTotals.roundOff)}</span>
                  </div>
                )}
                <div className="border-t-2 border-espresso-900 pt-2.5 flex justify-between items-baseline">
                  <span className="text-sm font-black text-espresso-900">Grand Total:</span>
                  <span className="text-xl font-black text-brand-700 font-mono">
                    {formatINR(orderTotals.grandTotal)}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* SECTION G — ACTIONS */}
        <div className="bg-espresso-50/80 px-6 sm:px-8 py-4 border-t border-espresso-200 space-y-3">
          {isDelivery ? (
            <>
              <div className="flex flex-wrap items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => navigate(backLink)}
                  className="px-4 py-2 border border-espresso-200 rounded-xl text-espresso-700 bg-white hover:bg-espresso-50 font-semibold text-xs sm:text-sm"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={Boolean(loadingAction)}
                  onClick={() => executeSubmission('DRAFT')}
                  className="px-4 py-2 border border-espresso-300 rounded-xl text-espresso-900 bg-white hover:bg-espresso-100 font-bold text-xs sm:text-sm inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  <Save size={15} />
                  {loadingAction === 'DRAFT' ? 'Saving Draft...' : 'Save as Draft'}
                </button>
                <button
                  type="button"
                  disabled={Boolean(loadingAction)}
                  onClick={() => executeSubmission('CONFIRM')}
                  className="px-4 py-2 rounded-xl bg-espresso-900 hover:bg-espresso-800 text-cream font-bold text-xs sm:text-sm inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  <FileCheck2 size={15} />
                  {loadingAction === 'CONFIRM' ? 'Confirming...' : 'Confirm Delivery'}
                </button>
                <button
                  type="submit"
                  disabled={Boolean(loadingAction)}
                  className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-cream font-bold text-xs sm:text-sm shadow-terracotta inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  <Receipt size={15} />
                  {loadingAction === 'CONFIRM_BILL'
                    ? 'Confirming & Billing...'
                    : 'Confirm Delivery & Generate Invoice'}
                </button>
              </div>
              <p className="text-[11px] text-espresso-500 text-right">
                <b>Save as Draft:</b> Does not deduct stock.{' '}
                <b>Confirm Delivery:</b> Deducts stock once without issuing an invoice.{' '}
                <b>Confirm Delivery & Generate Invoice:</b> Deducts stock once and creates the invoice atomically.
              </p>
            </>
          ) : (
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => navigate(backLink)}
                className="px-4 py-2 border border-espresso-200 rounded-xl text-espresso-700 bg-white hover:bg-espresso-50 font-semibold text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={Boolean(loadingAction)}
                className="px-6 py-2 rounded-xl bg-espresso-900 hover:bg-espresso-800 text-cream font-bold text-sm disabled:opacity-70"
              >
                {loadingAction ? 'Saving...' : 'Save Draft'}
              </button>
            </div>
          )}
        </div>
      </form>
    </div>
  );
};

export default OperationForm;
