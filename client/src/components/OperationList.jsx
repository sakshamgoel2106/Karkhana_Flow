import React, { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { 
  Plus, CheckCircle, Clock, Receipt, FileText, Search, 
  Filter, CheckCircle2, AlertCircle, ArrowRightLeft, 
  ArrowDownToLine, ArrowUpFromLine, Sliders, ChevronRight,
  Building2, X, MapPin, Truck, Check, RotateCcw, ShieldAlert
} from 'lucide-react';
import api from '../lib/api';
import { useAuth } from '../context/AuthContext';
import FeatureGuide from './FeatureGuide';
import InvoiceDetailModal from './InvoiceDetailModal';
import toast from 'react-hot-toast';

const OperationList = ({ title, type, newLink }) => {
  const { user, role } = useAuth();
  const isCompanyAdmin = role === 'COMPANY_ADMIN' || role === 'ADMIN' || user?.role === 'COMPANY_ADMIN' || user?.role === 'ADMIN';
  const isManager = role === 'MANAGER' || user?.role === 'MANAGER' || isCompanyAdmin;

  const [operations, setOperations] = useState([]);
  const [returnOperations, setReturnOperations] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [validating, setValidating] = useState(null);
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);
  const [billingId, setBillingId] = useState(null);

  // Customer Return Modal state (for validated deliveries)
  const [returnModalOpen, setReturnModalOpen] = useState(false);
  const [returnLoading, setReturnLoading] = useState(false);
  const [returnSubmitting, setReturnSubmitting] = useState(false);
  const [returnTargetDelivery, setReturnTargetDelivery] = useState(null);
  const [returnDestinationWarehouse, setReturnDestinationWarehouse] = useState('');
  const [returnDisposition, setReturnDisposition] = useState('INSPECTION');
  const [returnBarcodeSearch, setReturnBarcodeSearch] = useState('');
  const [returnItems, setReturnItems] = useState([]);

  // Modal to assign bill to a specific company with full company details
  const [billModalOpen, setBillModalOpen] = useState(false);
  const [billTargetOp, setBillTargetOp] = useState(null);
  const [dispatchGoodsNow, setDispatchGoodsNow] = useState(true);
  const [billCompanyForm, setBillCompanyForm] = useState({
    companyName: '',
    contactName: '',
    gstin: '',
    phone: '',
    email: '',
    street: '',
    city: '',
    state: '',
    pincode: '',
    isInterState: false
  });

  // Search & Filter
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState(
    searchParams.get('tab') === 'approvals' ? 'PENDING_APPROVAL' : 'ALL'
  );

  useEffect(() => {
    if (searchParams.get('tab') === 'approvals') {
      setStatusFilter('PENDING_APPROVAL');
    }
  }, [searchParams]);

  const handleViewInvoice = async (invoiceRef) => {
    try {
      const invId = typeof invoiceRef === 'object' ? invoiceRef._id : invoiceRef;
      const res = await api.get(`/invoices/${invId}`);
      setSelectedInvoice(res.data);
      setShowInvoiceModal(true);
    } catch (err) {
      toast.error('Failed to load invoice details');
    }
  };

  const openGenerateBillModal = (op) => {
    setBillTargetOp(op);
    setDispatchGoodsNow(true);
    const c = op.customer || {};
    const addr = c.address || {};
    setBillCompanyForm({
      companyName: c.companyName || c.name || '',
      contactName: c.name || '',
      gstin: c.gstin || '',
      phone: c.phone || '',
      email: c.email || '',
      street: addr.street || (typeof addr === 'string' ? addr : ''),
      city: addr.city || '',
      state: addr.state || '',
      pincode: addr.pincode || '',
      isInterState: false
    });
    setBillModalOpen(true);
  };

  const submitGenerateBill = async (e) => {
    e.preventDefault();
    if (!billTargetOp) return;
    if (!billCompanyForm.companyName.trim()) {
      toast.error('Recipient Company Name is required');
      return;
    }
    try {
      setBillingId(billTargetOp._id);
      const payload = {
        dispatchGoods: billTargetOp.status === 'DRAFT' ? dispatchGoodsNow : false,
        customer: {
          companyName: billCompanyForm.companyName.trim(),
          contactName: billCompanyForm.contactName.trim(),
          name: billCompanyForm.companyName.trim(),
          gstin: billCompanyForm.gstin.trim().toUpperCase(),
          phone: billCompanyForm.phone.trim(),
          email: billCompanyForm.email.trim(),
          address: {
            street: billCompanyForm.street.trim(),
            city: billCompanyForm.city.trim(),
            state: billCompanyForm.state.trim(),
            pincode: billCompanyForm.pincode.trim(),
            country: 'India'
          }
        },
        isInterState: billCompanyForm.isInterState
      };

      const res = await api.post(`/invoices/from-delivery/${billTargetOp._id}`, payload);
      toast.success(
        billTargetOp.status === 'DRAFT' && dispatchGoodsNow
          ? `Goods Delivered & Tax Invoice #${res.data?.invoice?.invoiceNumber || ''} Created!`
          : `Tax Invoice generated for Delivery #${billTargetOp._id.slice(-6).toUpperCase()}!`
      );
      setBillModalOpen(false);
      setSelectedInvoice(res.data?.invoice || res.data);
      setShowInvoiceModal(true);
      fetchOperations();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to generate invoice');
    } finally {
      setBillingId(null);
    }
  };

  const fetchOperations = async () => {
    try {
      setLoading(true);
      const res = await api.get('/inventory/operations');
      const allOps = res.data || [];
      setOperations(allOps.filter(op => op.type === type));
      if (type === 'DELIVERY') {
        setReturnOperations(allOps.filter(op => op.type === 'RETURN'));
      }
      setError(null);
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to fetch operations');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOperations();
    if (type === 'DELIVERY') {
      api.get('/warehouses').then(res => setWarehouses(res.data || [])).catch(() => {});
    }
  }, [type]);

  const openReturnModal = async (deliveryOp) => {
    try {
      setReturnLoading(true);
      setReturnTargetDelivery(deliveryOp);
      setReturnModalOpen(true);
      const res = await api.get(`/inventory/deliveries/${deliveryOp._id}/returnable`);
      const data = res.data;
      setReturnDestinationWarehouse(data.delivery?.sourceWarehouse?._id || deliveryOp.sourceWarehouse?._id || '');
      setReturnDisposition('INSPECTION');
      setReturnBarcodeSearch('');
      setReturnItems(
        (data.items || []).map((item) => ({
          productId: item.product?._id,
          name: item.product?.name || 'Product',
          sku: item.product?.sku || '',
          barcode: item.product?.barcode || '',
          variantAttributes: item.product?.variantAttributes || [],
          trackingMode: item.trackingMode || 'QUANTITY',
          remainingQuantity: item.remainingQuantity || 0,
          returnableSerials: item.returnableSerials || [],
          returnableLots: item.returnableLots || [],
          lotAllocations: [],
          quantity: 0,
          serialNumbers: [],
          unitCost: item.unitCost || 0,
        }))
      );
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to inspect returnable delivery items');
      setReturnModalOpen(false);
    } finally {
      setReturnLoading(false);
    }
  };

  const handleSubmitReturn = async (e) => {
    e.preventDefault();
    if (!returnTargetDelivery) return;
    if (!returnDestinationWarehouse) {
      toast.error('Please select the return warehouse');
      return;
    }

    const selectedLines = returnItems
      .filter((item) => Number(item.quantity) > 0)
      .map((item) => ({
        product: item.productId,
        quantity: Number(item.quantity),
        unitCost: item.unitCost,
        disposition: returnDisposition,
        ...(item.trackingMode === 'SERIAL' ? { serialNumbers: item.serialNumbers } : {}),
        ...(item.trackingMode === 'LOT_BATCH' ? { lotAllocations: item.lotAllocations.filter((l) => l.quantity > 0) } : {}),
      }));

    if (selectedLines.length === 0) {
      toast.error('Select at least one unit or serial number to return');
      return;
    }

    try {
      setReturnSubmitting(true);
      const res = await api.post('/inventory/returns', {
        originalOperation: returnTargetDelivery._id,
        destinationWarehouse: returnDestinationWarehouse,
        returnDisposition,
        items: selectedLines,
      });
      toast.success(res.data?.message || 'Customer return recorded');
      setReturnModalOpen(false);
      fetchOperations();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to record customer return');
    } finally {
      setReturnSubmitting(false);
    }
  };

  const handleValidate = async (id, isPendingTransfer = false) => {
    const confirmMsg = isPendingTransfer
      ? 'Authorize and dispatch this inter-warehouse transfer? This will move stock between hubs.'
      : 'Are you sure you want to validate this operation? This will affect physical stock balance.';
    if (!window.confirm(confirmMsg)) return;
    
    try {
      setValidating(id);
      if (isPendingTransfer) {
        await api.put(`/inventory/operations/${id}/approve`);
      }
      await api.post(`/inventory/operations/${id}/validate`);
      toast.success(isPendingTransfer ? 'Transfer authorized & stock reallocated!' : 'Operation validated successfully!');
      fetchOperations();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to validate operation');
    } finally {
      setValidating(null);
    }
  };

  const handleReject = async (id) => {
    const reason = window.prompt("Please state the reason for rejecting this inter-warehouse transfer:");
    if (reason === null) return;
    if (!reason.trim()) {
      toast.error("Rejection reason is required");
      return;
    }
    try {
      setValidating(id);
      await api.put(`/inventory/operations/${id}/reject`, { reason: reason.trim() });
      toast.success('Transfer rejected and logged in audit history');
      fetchOperations();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to reject transfer');
    } finally {
      setValidating(null);
    }
  };

  const getGuideProps = () => {
    switch (type) {
      case 'RECEIPT':
        return {
          title: "Inbound Goods Receipts (PO Receiving)",
          subtitle: "Vendor goods arrival, inspection & FIFO layer creation",
          category: "Inbound Logistics",
          icon: <ArrowDownToLine size={24} className="text-indigo-600" />,
          whatItIs: "Logs physical deliveries arriving from vendors into a specific warehouse. Each receipt generates an immutable StockLayer with procurement price and timestamp.",
          whyItMatters: "Forms the bedrock of FIFO valuation. Every batch must be received before it can be assigned to customer orders or moved between hubs.",
          howToUse: [
            "Click 'New Receipt' to record supplier arrivals.",
            "Select destination warehouse, product SKU, and verified received quantity.",
            "Click 'Validate' to finalize the receipt and credit physical on-hand stock."
          ],
          proTip: "Worker accounts can record receipts for their assigned facility."
        };
      case 'DELIVERY':
        return {
          title: "Outbound Customer Deliveries",
          subtitle: "Sales order dispatches & FIFO layer consumption",
          category: "Outbound Fulfillment",
          icon: <ArrowUpFromLine size={24} className="text-blue-600" />,
          whatItIs: "Dispatches stock from the warehouse for client delivery. Automatically burns through the oldest active FIFO layers first.",
          whyItMatters: "Calculates precise Cost of Goods Sold (COGS) and updates stock ledgers in real-time, preventing inventory discrepancies.",
          howToUse: [
            "Create a delivery operation referencing the customer order.",
            "Verify requested quantities against Available-To-Promise (ATP) balances.",
            "Validate to deduct stock and generate outbound shipping ledgers."
          ],
          proTip: "Deliveries automatically respect client reservations, locking reserved units for designated buyers."
        };
      case 'TRANSFER':
        return {
          title: "Inter-Warehouse Transfers",
          subtitle: "Domestic hub-to-hub stock rebalancing",
          category: "Network Logistics",
          icon: <ArrowRightLeft size={24} className="text-purple-600" />,
          whatItIs: "Moves physical inventory between your regional hubs to prevent emergency stockouts without spending capital on new supplier purchases.",
          whyItMatters: "Saves massive working capital and reduces lead times (1-2 days inter-hub vs 15-30 days supplier lead time).",
          howToUse: [
            "Select source warehouse (with surplus) and destination hub (in shortage).",
            "Transfer enters PENDING approval state to comply with company transfer policies.",
            "Once approved by Company Admin or Manager, validating moves stock into transit and reassigns FIFO layers."
          ],
          proTip: "Our Transfer Optimizer only recommends transfers when the source warehouse holds surplus strictly above its own safety buffer."
        };
      default:
        return {
          title: "Inventory Stock Adjustments",
          subtitle: "Shrinkage, scrap & physical count reconciliation",
          category: "Stock Assurance",
          icon: <Sliders size={24} className="text-amber-600" />,
          whatItIs: "Manually re-aligns computer records with physical warehouse quantities when goods are damaged, expired, or misplaced.",
          whyItMatters: "Maintains financial reporting integrity and prevents phantom stock from blocking orders.",
          howToUse: [
            "Choose warehouse and SKU requiring adjustment.",
            "Enter positive or negative quantity offset with an audit reason.",
            "Validate to update on-hand positions and write ledger entries."
          ],
          proTip: "Always use Smart Audits for multi-SKU cycle counts rather than individual manual adjustments."
        };
    }
  };

  const guide = getGuideProps();

  // Filtered operations
  const filteredOps = operations.filter(op => {
    const matchesStatus = 
      statusFilter === 'ALL' ? true :
      statusFilter === 'PENDING_APPROVAL' ? (op.type === 'TRANSFER' && op.approvalStatus === 'PENDING') :
      statusFilter === 'PENDING' ? (op.approvalStatus === 'PENDING' || op.status === 'DRAFT') :
      statusFilter === 'DRAFT' ? (op.status === 'DRAFT' && op.approvalStatus !== 'PENDING') :
      op.status === statusFilter;

    const searchLower = search.toLowerCase();
    const matchesSearch = 
      !search ||
      op._id.toLowerCase().includes(searchLower) ||
      op.sourceWarehouse?.name?.toLowerCase().includes(searchLower) ||
      op.destinationWarehouse?.name?.toLowerCase().includes(searchLower) ||
      op.items?.some(i => i.product?.name?.toLowerCase().includes(searchLower) || i.product?.sku?.toLowerCase().includes(searchLower));

    return matchesStatus && matchesSearch;
  });

  const totalCount = operations.length;
  const validatedCount = operations.filter(o => o.status === 'VALIDATED').length;
  const pendingCount = operations.filter(o => o.status === 'DRAFT' || o.approvalStatus === 'PENDING').length;
  const pendingApprovalCount = operations.filter(o => o.type === 'TRANSFER' && o.approvalStatus === 'PENDING').length;

  return (
    <div className="space-y-6">
      {/* Top Heading Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            {guide.icon}
            <h1 className="text-2xl sm:text-3xl font-extrabold text-espresso-900 tracking-tight">{title}</h1>
          </div>
          <p className="text-xs sm:text-sm text-espresso-500 mt-0.5">{guide.subtitle}</p>
        </div>
        <div className="flex items-center gap-2.5">
          <FeatureGuide
            title={guide.title}
            subtitle={guide.subtitle}
            category={guide.category}
            whatItIs={guide.whatItIs}
            whyItMatters={guide.whyItMatters}
            howToUse={guide.howToUse}
            proTip={guide.proTip}
          />
          <Link
            to={newLink}
            className="bg-brand-600 hover:bg-brand-700 text-cream px-4 py-2 rounded-xl text-xs sm:text-sm font-bold shadow-terracotta flex items-center gap-1.5 transition-all"
          >
            <Plus size={16} /> New {title.slice(0, -1)}
          </Link>
        </div>
      </div>

      {/* Pending Transfer Approvals Action Banner */}
      {type === 'TRANSFER' && pendingApprovalCount > 0 && isManager && (
        <div className="bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-transparent border border-amber-300 p-4 rounded-2xl flex items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-amber-100 text-amber-800 rounded-xl">
              <Clock size={20} />
            </div>
            <div>
              <h4 className="text-xs sm:text-sm font-extrabold text-amber-900">
                {pendingApprovalCount} Inter-Warehouse Transfer{pendingApprovalCount > 1 ? 's' : ''} Awaiting Executive Approval
              </h4>
              <p className="text-[11px] text-amber-800 mt-0.5">
                Physical goods cannot leave source facilities until approved by a Company Admin or Manager.
              </p>
            </div>
          </div>
          <button
            onClick={() => setStatusFilter('PENDING_APPROVAL')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition-all whitespace-nowrap shadow-xs ${
              statusFilter === 'PENDING_APPROVAL'
                ? 'bg-amber-700 text-white'
                : 'bg-amber-600 hover:bg-amber-700 text-white'
            }`}
          >
            Review Pending ({pendingApprovalCount})
          </button>
        </div>
      )}

      {/* Stats Counter Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-espresso-200 shadow-editorial flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-espresso-500">Total Recorded</p>
            <p className="text-xl font-extrabold text-espresso-900 mt-0.5 tabular-nums">{totalCount}</p>
          </div>
          <div className="h-9 w-9 rounded-xl bg-espresso-100 flex items-center justify-center text-espresso-700 font-bold text-xs tabular-nums">
            {totalCount}
          </div>
        </div>

        <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-espresso-200 shadow-editorial flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Validated & Posted</p>
            <p className="text-xl font-extrabold text-emerald-700 mt-0.5 tabular-nums">{validatedCount}</p>
          </div>
          <div className="h-9 w-9 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center">
            <CheckCircle2 size={18} />
          </div>
        </div>

        <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-espresso-200 shadow-editorial flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700">Pending Authorization</p>
            <p className="text-xl font-extrabold text-amber-700 mt-0.5 tabular-nums">{pendingCount}</p>
          </div>
          <div className="h-9 w-9 rounded-xl bg-amber-50 text-amber-600 border border-amber-200 flex items-center justify-center">
            <Clock size={18} />
          </div>
        </div>
      </div>

      {/* Filter and Search Controls */}
      <div className="bg-[#FFFDF9] p-3.5 rounded-3xl shadow-editorial border border-espresso-200 flex flex-col md:flex-row items-center justify-between gap-3">
        {/* Search */}
        <div className="relative w-full md:w-80">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-espresso-400">
            <Search size={15} />
          </div>
          <input
            type="text"
            placeholder="Search reference, hub, or product..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-xs bg-espresso-50/70 border border-espresso-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-100 focus:border-brand-600 transition-all font-medium text-espresso-900"
          />
        </div>

        {/* Status Filter Tabs */}
        <div className="flex items-center gap-1.5 w-full md:w-auto overflow-x-auto">
          {type === 'TRANSFER' ? (
            <>
              <button
                onClick={() => setStatusFilter('ALL')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                  statusFilter === 'ALL'
                    ? 'bg-brand-600 text-cream shadow-2xs'
                    : 'bg-espresso-100 hover:bg-espresso-200 text-espresso-700'
                }`}
              >
                All Transfers ({totalCount})
              </button>
              <button
                onClick={() => setStatusFilter('PENDING_APPROVAL')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap ${
                  statusFilter === 'PENDING_APPROVAL'
                    ? 'bg-amber-600 text-white shadow-2xs'
                    : pendingApprovalCount > 0
                    ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200'
                    : 'bg-espresso-100 hover:bg-espresso-200 text-espresso-700'
                }`}
              >
                <Clock size={13} />
                Pending Approvals ({pendingApprovalCount})
              </button>
              <button
                onClick={() => setStatusFilter('VALIDATED')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                  statusFilter === 'VALIDATED'
                    ? 'bg-brand-600 text-cream shadow-2xs'
                    : 'bg-espresso-100 hover:bg-espresso-200 text-espresso-700'
                }`}
              >
                Validated ({validatedCount})
              </button>
              <button
                onClick={() => setStatusFilter('DRAFT')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                  statusFilter === 'DRAFT'
                    ? 'bg-brand-600 text-cream shadow-2xs'
                    : 'bg-espresso-100 hover:bg-espresso-200 text-espresso-700'
                }`}
              >
                Drafts ({operations.filter(o => o.status === 'DRAFT' && o.approvalStatus !== 'PENDING').length})
              </button>
            </>
          ) : (
            ['ALL', 'VALIDATED', 'PENDING', ...(type === 'DELIVERY' ? ['RETURNS'] : [])].map(tab => (
              <button
                key={tab}
                onClick={() => setStatusFilter(tab)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                  statusFilter === tab
                    ? 'bg-brand-600 text-cream shadow-2xs'
                    : 'bg-espresso-100 hover:bg-espresso-200 text-espresso-700'
                }`}
              >
                {tab === 'ALL' ? 'All Operations' : tab === 'VALIDATED' ? 'Validated' : tab === 'RETURNS' ? `Customer Returns (${returnOperations.length})` : 'Draft / Pending'}
              </button>
            ))
          )}
        </div>
      </div>

      {error && (
        <div className="bg-red-50 text-red-700 p-4 rounded-2xl border border-red-200 text-xs font-bold">
          {error}
        </div>
      )}

      {/* Operations Table */}
      {loading ? (
        <div className="bg-[#FFFDF9] rounded-3xl p-12 text-center text-espresso-400 border border-espresso-200 animate-pulse text-xs">
          Loading {title.toLowerCase()} telemetry...
        </div>
      ) : statusFilter === 'RETURNS' && type === 'DELIVERY' ? (
        <div className="bg-[#FFFDF9] rounded-3xl shadow-editorial border border-espresso-200 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-espresso-100 bg-espresso-50/80 text-xs font-bold text-espresso-600">
            Customer Returns Linked to Deliveries ({returnOperations.length})
          </div>
          {returnOperations.length === 0 ? (
            <div className="p-10 text-center text-xs text-espresso-400">
              No customer returns recorded yet. Click "Record Return" on any validated delivery to process a return.
            </div>
          ) : (
            <div className="divide-y divide-espresso-100">
              {returnOperations.map((ret) => (
                <div key={ret._id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-mono font-extrabold text-espresso-900">
                      Return #{ret._id.slice(-6).toUpperCase()}
                      {ret.originalOperation && (
                        <span className="ml-2 text-brand-600 font-semibold">
                          (from Delivery #{String(ret.originalOperation._id || ret.originalOperation).slice(-6).toUpperCase()})
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-espresso-500 mt-0.5">
                      Received at: <b>{ret.destinationWarehouse?.name || '-'}</b> • {new Date(ret.createdAt).toLocaleString()}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {(ret.items || []).map((it, idx) => (
                        <span key={idx} className="bg-espresso-100 px-2 py-0.5 rounded font-semibold text-espresso-800">
                          {it.product?.name || 'Item'} × {it.quantity}
                          {it.serialNumbers?.length > 0 ? ` [${it.serialNumbers.join(', ')}]` : ''}
                          {it.lotAllocations?.length > 0 ? ` [${it.lotAllocations.map((l) => `${l.lotNumber}:${l.quantity}`).join(', ')}]` : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                  <span className={`px-3 py-1 rounded-full font-extrabold text-[11px] border ${
                    ret.returnDisposition === 'INSPECTION'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  }`}>
                    {ret.returnDisposition === 'INSPECTION' ? 'Held for Inspection' : 'Sellable Restock'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : filteredOps.length === 0 ? (
        <div className="bg-[#FFFDF9] rounded-3xl border border-espresso-200 shadow-editorial p-12 text-center flex flex-col items-center justify-center">
          <div className="h-12 w-12 rounded-2xl bg-espresso-100 flex items-center justify-center text-espresso-400 mb-3">
            <FileText size={24} />
          </div>
          <p className="text-sm font-bold text-espresso-900">No {title.toLowerCase()} found</p>
          <p className="text-xs text-espresso-500 mt-1 max-w-sm">
            {search ? 'Try adjusting your search terms or filter criteria.' : `Click 'New ${title.slice(0, -1)}' to record your first operation.`}
          </p>
        </div>
      ) : (
        <div className="bg-[#FFFDF9] rounded-3xl shadow-editorial border border-espresso-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-espresso-100 text-xs">
              <thead className="bg-espresso-50/80">
                <tr className="text-espresso-500 uppercase tracking-wider font-extrabold text-left">
                  <th className="px-5 py-3.5">Ref / Date</th>
                  {type !== 'RECEIPT' && type !== 'ADJUSTMENT' && <th className="px-5 py-3.5">Source Facility</th>}
                  {type === 'DELIVERY' && <th className="px-5 py-3.5">Recipient Company</th>}
                  {type !== 'DELIVERY' && <th className="px-5 py-3.5">Destination Hub</th>}
                  <th className="px-5 py-3.5">SKU & Quantity</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-espresso-100/70">
                {filteredOps.map((op) => (
                  <tr key={op._id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      <div className="font-extrabold text-slate-900 font-mono">
                        #{op._id.slice(-6).toUpperCase()}
                      </div>
                      {op.purchaseOrder?.poNumber && (
                        <div className="text-[10px] font-mono font-bold text-indigo-700 mt-0.5">
                          PO: {op.purchaseOrder.poNumber}
                        </div>
                      )}
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {new Date(op.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}
                      </div>
                    </td>

                    {type !== 'RECEIPT' && type !== 'ADJUSTMENT' && (
                      <td className="px-5 py-3.5 whitespace-nowrap text-slate-700 font-semibold">
                        {op.sourceWarehouse?.name || '-'}
                      </td>
                    )}

                    {type === 'DELIVERY' && (
                      <td className="px-5 py-3.5 whitespace-nowrap text-slate-700">
                        <div className="flex items-center gap-1.5 font-bold text-slate-900">
                          <Building2 size={13} className="text-indigo-600 shrink-0" />
                          <span>{op.customer?.companyName || op.customer?.name || 'Unassigned'}</span>
                        </div>
                        {op.customer?.gstin ? (
                          <div className="text-[10px] font-mono text-slate-400 pl-4.5">
                            GST: {op.customer.gstin}
                          </div>
                        ) : op.customer?.address?.city ? (
                          <div className="text-[10px] text-slate-400 pl-4.5">
                            {op.customer.address.city}
                          </div>
                        ) : null}
                      </td>
                    )}

                    {type !== 'DELIVERY' && (
                      <td className="px-5 py-3.5 whitespace-nowrap text-slate-700 font-semibold">
                        {op.destinationWarehouse?.name || '-'}
                      </td>
                    )}

                    <td className="px-5 py-3.5 text-slate-700">
                      <div className="space-y-1">
                        {op.items.map((item, idx) => (
                          <div key={idx} className="space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-slate-900">{item.product?.name || 'Item'}</span>
                              <span className="text-[11px] bg-slate-100 text-slate-600 px-1.5 py-0.2 rounded font-mono">
                                {type === 'ADJUSTMENT' ? 'Counted: ' : 'Qty: '}{item.quantity}
                              </span>
                            </div>
                            {Array.isArray(item.serialNumbers) && item.serialNumbers.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {item.serialNumbers.map((sn) => (
                                  <span key={sn} className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                                    {sn}
                                  </span>
                                ))}
                              </div>
                            )}
                            {Array.isArray(item.lotAllocations) && item.lotAllocations.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {item.lotAllocations.map((la, lIdx) => (
                                  <span key={lIdx} className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-purple-50 text-purple-800 border border-purple-200">
                                    {la.lotNumber} × {la.quantity}
                                    {la.expiryDate ? ` (Exp ${new Date(la.expiryDate).toISOString().slice(0, 10)})` : ''}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </td>

                    <td className="px-5 py-3.5 whitespace-nowrap">
                      {op.type === 'TRANSFER' && op.approvalStatus === 'PENDING' ? (
                        <span className="px-2.5 py-1 inline-flex items-center gap-1 text-[11px] font-extrabold rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                          <Clock size={12} /> Pending Approval
                        </span>
                      ) : item.trackingMode === 'LOT_BATCH' ? (
                        <div className="space-y-2">
                          {(item.returnableLots || []).filter((l) => l.remainingQuantity > 0).length === 0 ? (
                            <p className="text-[11px] text-slate-400 italic">All delivered lots for this item have already been returned.</p>
                          ) : (
                            item.returnableLots.filter((l) => l.remainingQuantity > 0).map((lot) => {
                              const currentEntry = (item.lotAllocations || []).find((a) => a.lotNumber === lot.lotNumber);
                              return (
                                <div key={lot.lotNumber} className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-slate-200">
                                  <div>
                                    <span className="font-mono font-bold text-slate-900">{lot.lotNumber}</span>
                                    <span className="ml-2 text-[11px] text-slate-500">
                                      {lot.expiryDate ? `Exp ${new Date(lot.expiryDate).toISOString().slice(0, 10)}` : ''} • Remaining: {lot.remainingQuantity}
                                    </span>
                                  </div>
                                  <input
                                    type="number"
                                    min="0"
                                    max={lot.remainingQuantity}
                                    value={currentEntry?.quantity || 0}
                                    onChange={(e) => {
                                      const val = Math.max(0, Math.min(lot.remainingQuantity, Number(e.target.value) || 0));
                                      const updated = [...returnItems];
                                      const rest = (updated[idx].lotAllocations || []).filter((a) => a.lotNumber !== lot.lotNumber);
                                      const nextLots = val > 0 ? [...rest, { lotNumber: lot.lotNumber, expiryDate: lot.expiryDate, quantity: val }] : rest;
                                      updated[idx].lotAllocations = nextLots;
                                      updated[idx].quantity = nextLots.reduce((acc, a) => acc + a.quantity, 0);
                                      setReturnItems(updated);
                                    }}
                                    className="w-20 border border-slate-300 rounded px-2 py-1 font-mono text-right"
                                  />
                                </div>
                              );
                            })
                          )}
                        </div>
                      ) : (
                        <span className={`px-2.5 py-1 inline-flex items-center gap-1 text-[11px] font-extrabold rounded-full ${
                          op.status === 'VALIDATED' 
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' 
                            : 'bg-amber-50 text-amber-700 border border-amber-200'
                        }`}>
                          {op.status === 'VALIDATED' ? <CheckCircle size={12} /> : <Clock size={12} />}
                          {op.status}
                        </span>
                      )}
                    </td>

                    <td className="px-5 py-3.5 whitespace-nowrap text-right space-x-2">
                      {/* Customer Delivery Return Action */}
                      {op.type === 'DELIVERY' && op.status === 'VALIDATED' && (
                        <button
                          type="button"
                          onClick={() => openReturnModal(op)}
                          className="bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 px-2.5 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1 shadow-2xs transition-colors"
                          title="Record Customer Return (Sellable or Inspection)"
                        >
                          <RotateCcw size={13} />
                          Record Return
                        </button>
                      )}

                      {/* Customer Delivery Invoicing */}
                      {op.type === 'DELIVERY' && (
                        op.invoice ? (
                          <button
                            onClick={() => handleViewInvoice(op.invoice)}
                            className="bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 px-2.5 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1 shadow-2xs transition-colors"
                            title="View & Print Customer GST Tax Invoice"
                          >
                            <Receipt size={13} className="text-emerald-600" />
                            Bill: {op.invoice.invoiceNumber || 'View'}
                          </button>
                        ) : item.trackingMode === 'LOT_BATCH' ? (
                        <div className="space-y-2">
                          {(item.returnableLots || []).filter((l) => l.remainingQuantity > 0).length === 0 ? (
                            <p className="text-[11px] text-slate-400 italic">All delivered lots for this item have already been returned.</p>
                          ) : (
                            item.returnableLots.filter((l) => l.remainingQuantity > 0).map((lot) => {
                              const currentEntry = (item.lotAllocations || []).find((a) => a.lotNumber === lot.lotNumber);
                              return (
                                <div key={lot.lotNumber} className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-slate-200">
                                  <div>
                                    <span className="font-mono font-bold text-slate-900">{lot.lotNumber}</span>
                                    <span className="ml-2 text-[11px] text-slate-500">
                                      {lot.expiryDate ? `Exp ${new Date(lot.expiryDate).toISOString().slice(0, 10)}` : ''} • Remaining: {lot.remainingQuantity}
                                    </span>
                                  </div>
                                  <input
                                    type="number"
                                    min="0"
                                    max={lot.remainingQuantity}
                                    value={currentEntry?.quantity || 0}
                                    onChange={(e) => {
                                      const val = Math.max(0, Math.min(lot.remainingQuantity, Number(e.target.value) || 0));
                                      const updated = [...returnItems];
                                      const rest = (updated[idx].lotAllocations || []).filter((a) => a.lotNumber !== lot.lotNumber);
                                      const nextLots = val > 0 ? [...rest, { lotNumber: lot.lotNumber, expiryDate: lot.expiryDate, quantity: val }] : rest;
                                      updated[idx].lotAllocations = nextLots;
                                      updated[idx].quantity = nextLots.reduce((acc, a) => acc + a.quantity, 0);
                                      setReturnItems(updated);
                                    }}
                                    className="w-20 border border-slate-300 rounded px-2 py-1 font-mono text-right"
                                  />
                                </div>
                              );
                            })
                          )}
                        </div>
                      ) : (
                          <button
                            onClick={() => openGenerateBillModal(op)}
                            disabled={billingId === op._id}
                            className="bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 px-2.5 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1 shadow-2xs transition-colors disabled:opacity-50"
                            title={op.status === 'DRAFT' ? "Deliver physical goods and generate GST tax bill" : "Generate Customer GST Tax Invoice"}
                          >
                            {op.status === 'DRAFT' ? <Truck size={13} className="text-indigo-600" /> : <Receipt size={13} />}
                            {billingId === op._id ? 'Processing...' : (op.status === 'DRAFT' ? 'Deliver & Bill' : 'Generate Bill')}
                          </button>
                        )
                      )}

                      {op.status === 'DRAFT' && (
                        op.type === 'TRANSFER' && op.approvalStatus === 'PENDING' ? (
                          isManager ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                onClick={() => handleValidate(op._id, true)}
                                disabled={validating === op._id}
                                className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold px-3 py-1.5 rounded-xl shadow-xs transition-all disabled:opacity-50 flex items-center gap-1"
                                title="Authorize inter-hub stock reallocation"
                              >
                                <Check size={13} />
                                {validating === op._id ? 'Processing...' : 'Approve'}
                              </button>
                              <button
                                onClick={() => handleReject(op._id)}
                                disabled={validating === op._id}
                                className="bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold px-2.5 py-1.5 rounded-xl shadow-2xs transition-all disabled:opacity-50 flex items-center gap-1"
                                title="Reject transfer and document reason"
                              >
                                <X size={13} />
                                Reject
                              </button>
                            </div>
                          ) : item.trackingMode === 'LOT_BATCH' ? (
                        <div className="space-y-2">
                          {(item.returnableLots || []).filter((l) => l.remainingQuantity > 0).length === 0 ? (
                            <p className="text-[11px] text-slate-400 italic">All delivered lots for this item have already been returned.</p>
                          ) : (
                            item.returnableLots.filter((l) => l.remainingQuantity > 0).map((lot) => {
                              const currentEntry = (item.lotAllocations || []).find((a) => a.lotNumber === lot.lotNumber);
                              return (
                                <div key={lot.lotNumber} className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-slate-200">
                                  <div>
                                    <span className="font-mono font-bold text-slate-900">{lot.lotNumber}</span>
                                    <span className="ml-2 text-[11px] text-slate-500">
                                      {lot.expiryDate ? `Exp ${new Date(lot.expiryDate).toISOString().slice(0, 10)}` : ''} • Remaining: {lot.remainingQuantity}
                                    </span>
                                  </div>
                                  <input
                                    type="number"
                                    min="0"
                                    max={lot.remainingQuantity}
                                    value={currentEntry?.quantity || 0}
                                    onChange={(e) => {
                                      const val = Math.max(0, Math.min(lot.remainingQuantity, Number(e.target.value) || 0));
                                      const updated = [...returnItems];
                                      const rest = (updated[idx].lotAllocations || []).filter((a) => a.lotNumber !== lot.lotNumber);
                                      const nextLots = val > 0 ? [...rest, { lotNumber: lot.lotNumber, expiryDate: lot.expiryDate, quantity: val }] : rest;
                                      updated[idx].lotAllocations = nextLots;
                                      updated[idx].quantity = nextLots.reduce((acc, a) => acc + a.quantity, 0);
                                      setReturnItems(updated);
                                    }}
                                    className="w-20 border border-slate-300 rounded px-2 py-1 font-mono text-right"
                                  />
                                </div>
                              );
                            })
                          )}
                        </div>
                      ) : (
                            <span className="text-xs text-amber-700 font-bold bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-xl inline-flex items-center gap-1">
                              <Clock size={12} /> Awaiting Approval
                            </span>
                          )
                        ) : item.trackingMode === 'LOT_BATCH' ? (
                        <div className="space-y-2">
                          {(item.returnableLots || []).filter((l) => l.remainingQuantity > 0).length === 0 ? (
                            <p className="text-[11px] text-slate-400 italic">All delivered lots for this item have already been returned.</p>
                          ) : (
                            item.returnableLots.filter((l) => l.remainingQuantity > 0).map((lot) => {
                              const currentEntry = (item.lotAllocations || []).find((a) => a.lotNumber === lot.lotNumber);
                              return (
                                <div key={lot.lotNumber} className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-slate-200">
                                  <div>
                                    <span className="font-mono font-bold text-slate-900">{lot.lotNumber}</span>
                                    <span className="ml-2 text-[11px] text-slate-500">
                                      {lot.expiryDate ? `Exp ${new Date(lot.expiryDate).toISOString().slice(0, 10)}` : ''} • Remaining: {lot.remainingQuantity}
                                    </span>
                                  </div>
                                  <input
                                    type="number"
                                    min="0"
                                    max={lot.remainingQuantity}
                                    value={currentEntry?.quantity || 0}
                                    onChange={(e) => {
                                      const val = Math.max(0, Math.min(lot.remainingQuantity, Number(e.target.value) || 0));
                                      const updated = [...returnItems];
                                      const rest = (updated[idx].lotAllocations || []).filter((a) => a.lotNumber !== lot.lotNumber);
                                      const nextLots = val > 0 ? [...rest, { lotNumber: lot.lotNumber, expiryDate: lot.expiryDate, quantity: val }] : rest;
                                      updated[idx].lotAllocations = nextLots;
                                      updated[idx].quantity = nextLots.reduce((acc, a) => acc + a.quantity, 0);
                                      setReturnItems(updated);
                                    }}
                                    className="w-20 border border-slate-300 rounded px-2 py-1 font-mono text-right"
                                  />
                                </div>
                              );
                            })
                          )}
                        </div>
                      ) : (
                          <button
                            onClick={() => handleValidate(op._id, false)}
                            disabled={validating === op._id}
                            className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold px-3 py-1.5 rounded-xl shadow-sm transition-all disabled:opacity-50"
                          >
                            {validating === op._id ? 'Validating...' : 'Validate'}
                          </button>
                        )
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Assign Company & Generate Tax Invoice Modal */}
      {billModalOpen && billTargetOp && (
        <div className="fixed inset-0 z-50 bg-espresso-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] rounded-3xl shadow-editorial-lg border border-espresso-200 w-full max-w-xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-gradient-to-r from-espresso-950 via-espresso-900 to-[#3D1D14] text-cream p-5 flex items-center justify-between border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-brand-500/20 border border-brand-400/30">
                  <Building2 size={18} className="text-brand-300" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold tracking-tight">Assign Company & Generate Bill</h3>
                  <p className="text-[11px] text-cream/70 font-mono">
                    Delivery Order #{billTargetOp._id.slice(-6).toUpperCase()}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setBillModalOpen(false)}
                className="p-1.5 rounded-xl hover:bg-white/10 text-cream/70 hover:text-cream transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={submitGenerateBill} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              <div className="bg-indigo-50/70 p-3 rounded-2xl border border-indigo-100/80 flex items-center justify-between text-xs">
                <div>
                  <span className="text-slate-500 font-medium">Source Facility: </span>
                  <strong className="text-slate-900">{billTargetOp.sourceWarehouse?.name || 'Regional Hub'}</strong>
                </div>
                <div>
                  <span className="text-slate-500 font-medium">Items to Bill: </span>
                  <strong className="text-indigo-700 font-mono">{billTargetOp.items?.length || 0} Products</strong>
                </div>
              </div>

              <div className="space-y-3">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <Building2 size={14} className="text-indigo-600" />
                  Billed-To Company Details
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Company / Entity Name *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Tata Motors Commercial Vehicles Ltd"
                      value={billCompanyForm.companyName}
                      onChange={(e) => setBillCompanyForm({ ...billCompanyForm, companyName: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white text-xs font-bold text-slate-900 focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Contact Person / Attn</label>
                    <input
                      type="text"
                      placeholder="e.g. Ramesh Kulkarni"
                      value={billCompanyForm.contactName}
                      onChange={(e) => setBillCompanyForm({ ...billCompanyForm, contactName: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white text-xs text-slate-800 focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Company GSTIN</label>
                    <input
                      type="text"
                      placeholder="e.g. 27AAACT1234A1Z5"
                      value={billCompanyForm.gstin}
                      onChange={(e) => setBillCompanyForm({ ...billCompanyForm, gstin: e.target.value.toUpperCase() })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white text-xs font-mono font-bold uppercase text-indigo-700 focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Phone Number</label>
                    <input
                      type="text"
                      placeholder="e.g. +91 98201 23456"
                      value={billCompanyForm.phone}
                      onChange={(e) => setBillCompanyForm({ ...billCompanyForm, phone: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white text-xs text-slate-800 focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Email Address</label>
                    <input
                      type="email"
                      placeholder="e.g. accounts@tatamotors.com"
                      value={billCompanyForm.email}
                      onChange={(e) => setBillCompanyForm({ ...billCompanyForm, email: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white text-xs text-slate-800 focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Street Address</label>
                    <input
                      type="text"
                      placeholder="e.g. Pune-Nashik Highway, Chakan Industrial Area"
                      value={billCompanyForm.street}
                      onChange={(e) => setBillCompanyForm({ ...billCompanyForm, street: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white text-xs text-slate-800 focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">City & State</label>
                    <input
                      type="text"
                      placeholder="e.g. Pune, Maharashtra"
                      value={billCompanyForm.city}
                      onChange={(e) => setBillCompanyForm({ ...billCompanyForm, city: e.target.value, state: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white text-xs text-slate-800 focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Pincode</label>
                    <input
                      type="text"
                      placeholder="e.g. 410501"
                      value={billCompanyForm.pincode}
                      onChange={(e) => setBillCompanyForm({ ...billCompanyForm, pincode: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white text-xs font-mono text-slate-800 focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="sm:col-span-2 pt-1">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={billCompanyForm.isInterState}
                        onChange={(e) => setBillCompanyForm({ ...billCompanyForm, isInterState: e.target.checked })}
                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 h-4 w-4"
                      />
                      <span className="text-[11px] font-bold text-slate-700">
                        Inter-State Supply (IGST 18% instead of CGST 9% + SGST 9%)
                      </span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Dispatch & Delivery physical stock toggle if order is DRAFT */}
              {billTargetOp.status === 'DRAFT' && (
                <div className="p-3.5 rounded-2xl border border-emerald-200 bg-emerald-50/80">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dispatchGoodsNow}
                      onChange={(e) => setDispatchGoodsNow(e.target.checked)}
                      className="rounded border-emerald-300 text-emerald-600 focus:ring-emerald-500 h-4 w-4 mt-0.5"
                    />
                    <div>
                      <span className="text-xs font-black text-emerald-950 flex items-center gap-1.5">
                        <Truck size={14} className="text-emerald-700" />
                        Dispatch & Deliver Physical Goods Now (Stock Verification)
                      </span>
                      <p className="text-[11px] text-emerald-800 leading-snug mt-0.5">
                        Verifies warehouse inventory in <strong>{billTargetOp.sourceWarehouse?.name || 'facility'}</strong>, deducts physical stock layers, marks order as completed, and generates legal tax invoice.
                      </p>
                    </div>
                  </label>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setBillModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={billingId === billTargetOp._id}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2 rounded-xl text-xs font-extrabold shadow-md shadow-indigo-600/20 transition-all flex items-center gap-1.5 disabled:opacity-50"
                >
                  {billingId === billTargetOp._id ? (
                    'Processing...'
                  ) : billTargetOp.status === 'DRAFT' && dispatchGoodsNow ? (
                    <>
                      <Truck size={14} />
                      Deliver Goods & Generate Bill
                    </>
                  ) : (
                    <>
                      <Receipt size={14} />
                      Confirm & Generate Tax Invoice
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Linked Invoice Modal */}
      <InvoiceDetailModal
        isOpen={showInvoiceModal}
        onClose={() => setShowInvoiceModal(false)}
        invoice={selectedInvoice}
        onPaymentSuccess={fetchOperations}
      />

      {/* Customer Return Modal (Linked to Original Delivery) */}
      {returnModalOpen && returnTargetDelivery && (
        <div className="fixed inset-0 z-50 bg-espresso-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] rounded-3xl shadow-editorial-lg border border-espresso-200 w-full max-w-xl overflow-hidden">
            <div className="bg-gradient-to-r from-espresso-950 via-espresso-900 to-[#4B2014] text-cream p-5 flex items-center justify-between border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-amber-500/20 border border-amber-400/30">
                  <RotateCcw size={18} className="text-amber-300" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold tracking-tight">Record Customer Return</h3>
                  <p className="text-[11px] text-cream/70 font-mono">
                    Linked Delivery #{returnTargetDelivery._id.slice(-6).toUpperCase()}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReturnModalOpen(false)}
                className="p-1.5 rounded-xl hover:bg-white/10 text-cream/70 hover:text-cream"
              >
                <X size={16} />
              </button>
            </div>

            {returnLoading ? (
              <div className="p-8 text-center text-xs text-slate-500">Loading returnable items and serials...</div>
            ) : (
              <form onSubmit={handleSubmitReturn} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Receiving Warehouse *</label>
                    <select
                      required
                      value={returnDestinationWarehouse}
                      onChange={(e) => setReturnDestinationWarehouse(e.target.value)}
                      className="w-full border border-slate-300 rounded-xl p-2 bg-slate-50"
                    >
                      <option value="">Select Warehouse</option>
                      {warehouses.map((w) => (
                        <option key={w._id} value={w._id}>{w.name} ({w.code})</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Return Stock Disposition *</label>
                    <div className="grid grid-cols-2 gap-2">
                      <label className={`p-2 rounded-xl border cursor-pointer text-center font-bold ${
                        returnDisposition === 'INSPECTION'
                          ? 'bg-amber-50 border-amber-500 text-amber-900 ring-1 ring-amber-400'
                          : 'bg-slate-50 border-slate-200 text-slate-600'
                      }`}>
                        <input
                          type="radio"
                          name="returnDisposition"
                          value="INSPECTION"
                          checked={returnDisposition === 'INSPECTION'}
                          onChange={() => setReturnDisposition('INSPECTION')}
                          className="sr-only"
                        />
                        <ShieldAlert size={13} className="inline mr-1" /> Hold for Inspection
                      </label>
                      <label className={`p-2 rounded-xl border cursor-pointer text-center font-bold ${
                        returnDisposition === 'SELLABLE'
                          ? 'bg-emerald-50 border-emerald-500 text-emerald-900 ring-1 ring-emerald-400'
                          : 'bg-slate-50 border-slate-200 text-slate-600'
                      }`}>
                        <input
                          type="radio"
                          name="returnDisposition"
                          value="SELLABLE"
                          checked={returnDisposition === 'SELLABLE'}
                          onChange={() => setReturnDisposition('SELLABLE')}
                          className="sr-only"
                        />
                        <CheckCircle2 size={13} className="inline mr-1" /> Sellable Stock
                      </label>
                    </div>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-bold text-slate-700">Delivered Items Eligible for Return</div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        placeholder="Scan barcode / SKU to select..."
                        value={returnBarcodeSearch}
                        onChange={(e) => setReturnBarcodeSearch(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const q = returnBarcodeSearch.trim().toLowerCase();
                            if (!q) return;
                            const idx = returnItems.findIndex(
                              (it) => it.barcode?.toLowerCase() === q || it.sku?.toLowerCase() === q
                            );
                            if (idx !== -1) {
                              const item = returnItems[idx];
                              if (item.trackingMode === 'QUANTITY' && item.quantity < item.remainingQuantity) {
                                const updated = [...returnItems];
                                updated[idx].quantity += 1;
                                setReturnItems(updated);
                              }
                              toast.success(`Matched return item: ${item.name} (${item.sku})`);
                              setReturnBarcodeSearch('');
                            } else {
                              toast.error(`No delivered item matched barcode/SKU "${returnBarcodeSearch}"`);
                            }
                          }
                        }}
                        className="border border-slate-300 rounded-lg px-2.5 py-1 text-xs font-mono bg-slate-50 w-52"
                      />
                    </div>
                  </div>
                  {returnItems
                    .filter((it) => {
                      const q = returnBarcodeSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        it.name?.toLowerCase().includes(q) ||
                        it.sku?.toLowerCase().includes(q) ||
                        it.barcode?.toLowerCase().includes(q)
                      );
                    })
                    .map((item) => {
                      const idx = returnItems.findIndex((r) => r.productId === item.productId);
                      return (
                    <div key={item.productId || idx} className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-2">
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="font-bold text-slate-900">{item.name}</span>
                          <span className="ml-2 font-mono text-[11px] text-slate-500">({item.sku})</span>
                          {item.barcode && (
                            <span className="ml-2 font-mono text-[10px] bg-white px-1.5 py-0.5 rounded border border-slate-200 text-slate-600">
                              Barcode: {item.barcode}
                            </span>
                          )}
                          {item.variantAttributes?.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1">
                              {item.variantAttributes.map((a, aIdx) => (
                                <span key={aIdx} className="text-[10px] bg-indigo-50 text-indigo-700 px-1.5 py-0.5 rounded font-semibold">
                                  {a.name}: {a.value}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                        <span className="text-[11px] font-semibold text-slate-600">
                          Remaining returnable: <b>{item.remainingQuantity}</b>
                        </span>
                      </div>

                      {item.trackingMode === 'SERIAL' ? (
                        item.returnableSerials.length === 0 ? (
                          <p className="text-[11px] text-slate-400 italic">All delivered serials for this item have already been returned.</p>
                        ) : item.trackingMode === 'LOT_BATCH' ? (
                        <div className="space-y-2">
                          {(item.returnableLots || []).filter((l) => l.remainingQuantity > 0).length === 0 ? (
                            <p className="text-[11px] text-slate-400 italic">All delivered lots for this item have already been returned.</p>
                          ) : (
                            item.returnableLots.filter((l) => l.remainingQuantity > 0).map((lot) => {
                              const currentEntry = (item.lotAllocations || []).find((a) => a.lotNumber === lot.lotNumber);
                              return (
                                <div key={lot.lotNumber} className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-slate-200">
                                  <div>
                                    <span className="font-mono font-bold text-slate-900">{lot.lotNumber}</span>
                                    <span className="ml-2 text-[11px] text-slate-500">
                                      {lot.expiryDate ? `Exp ${new Date(lot.expiryDate).toISOString().slice(0, 10)}` : ''} • Remaining: {lot.remainingQuantity}
                                    </span>
                                  </div>
                                  <input
                                    type="number"
                                    min="0"
                                    max={lot.remainingQuantity}
                                    value={currentEntry?.quantity || 0}
                                    onChange={(e) => {
                                      const val = Math.max(0, Math.min(lot.remainingQuantity, Number(e.target.value) || 0));
                                      const updated = [...returnItems];
                                      const rest = (updated[idx].lotAllocations || []).filter((a) => a.lotNumber !== lot.lotNumber);
                                      const nextLots = val > 0 ? [...rest, { lotNumber: lot.lotNumber, expiryDate: lot.expiryDate, quantity: val }] : rest;
                                      updated[idx].lotAllocations = nextLots;
                                      updated[idx].quantity = nextLots.reduce((acc, a) => acc + a.quantity, 0);
                                      setReturnItems(updated);
                                    }}
                                    className="w-20 border border-slate-300 rounded px-2 py-1 font-mono text-right"
                                  />
                                </div>
                              );
                            })
                          )}
                        </div>
                      ) : (
                          <div className="flex flex-wrap gap-2">
                            {item.returnableSerials.map((sn) => {
                              const checked = item.serialNumbers.includes(sn);
                              return (
                                <label
                                  key={sn}
                                  className={`px-2.5 py-1 rounded-lg border font-mono cursor-pointer transition-all ${
                                    checked
                                      ? 'bg-indigo-600 text-white border-indigo-600 font-bold'
                                      : 'bg-white text-slate-800 border-slate-300'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {
                                      const updated = [...returnItems];
                                      const nextSerials = checked
                                        ? updated[idx].serialNumbers.filter((s) => s !== sn)
                                        : [...updated[idx].serialNumbers, sn];
                                      updated[idx].serialNumbers = nextSerials;
                                      updated[idx].quantity = nextSerials.length;
                                      setReturnItems(updated);
                                    }}
                                    className="sr-only"
                                  />
                                  {sn}
                                </label>
                              );
                            })}
                          </div>
                        )
                      ) : item.trackingMode === 'LOT_BATCH' ? (
                        <div className="space-y-2">
                          {(item.returnableLots || []).filter((l) => l.remainingQuantity > 0).length === 0 ? (
                            <p className="text-[11px] text-slate-400 italic">All delivered lots for this item have already been returned.</p>
                          ) : (
                            item.returnableLots.filter((l) => l.remainingQuantity > 0).map((lot) => {
                              const currentEntry = (item.lotAllocations || []).find((a) => a.lotNumber === lot.lotNumber);
                              return (
                                <div key={lot.lotNumber} className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-slate-200">
                                  <div>
                                    <span className="font-mono font-bold text-slate-900">{lot.lotNumber}</span>
                                    <span className="ml-2 text-[11px] text-slate-500">
                                      {lot.expiryDate ? `Exp ${new Date(lot.expiryDate).toISOString().slice(0, 10)}` : ''} • Remaining: {lot.remainingQuantity}
                                    </span>
                                  </div>
                                  <input
                                    type="number"
                                    min="0"
                                    max={lot.remainingQuantity}
                                    value={currentEntry?.quantity || 0}
                                    onChange={(e) => {
                                      const val = Math.max(0, Math.min(lot.remainingQuantity, Number(e.target.value) || 0));
                                      const updated = [...returnItems];
                                      const rest = (updated[idx].lotAllocations || []).filter((a) => a.lotNumber !== lot.lotNumber);
                                      const nextLots = val > 0 ? [...rest, { lotNumber: lot.lotNumber, expiryDate: lot.expiryDate, quantity: val }] : rest;
                                      updated[idx].lotAllocations = nextLots;
                                      updated[idx].quantity = nextLots.reduce((acc, a) => acc + a.quantity, 0);
                                      setReturnItems(updated);
                                    }}
                                    className="w-20 border border-slate-300 rounded px-2 py-1 font-mono text-right"
                                  />
                                </div>
                              );
                            })
                          )}
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <label className="text-[11px] font-semibold text-slate-600">Return Quantity:</label>
                          <input
                            type="number"
                            min="0"
                            max={item.remainingQuantity}
                            value={item.quantity}
                            onChange={(e) => {
                              const updated = [...returnItems];
                              updated[idx].quantity = Math.max(0, Math.min(item.remainingQuantity, Number(e.target.value) || 0));
                              setReturnItems(updated);
                            }}
                            className="w-24 border border-slate-300 rounded-lg px-2 py-1 font-mono bg-white"
                          />
                        </div>
                      )}
                    </div>
                      );
                    })}
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setReturnModalOpen(false)}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 font-bold hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={returnSubmitting}
                    className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold disabled:opacity-50"
                  >
                    {returnSubmitting ? 'Recording Return...' : 'Confirm Customer Return'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default OperationList;
