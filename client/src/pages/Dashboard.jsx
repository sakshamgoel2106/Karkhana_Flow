import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { 
  Package, AlertTriangle, AlertCircle, Clock, DollarSign, 
  Building2, CheckCircle2, BarChart3, ChevronRight, ClipboardList, Receipt, Boxes
} from 'lucide-react';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  ResponsiveContainer
} from 'recharts';
import api, { parseApiError } from '../lib/api';
import { getInvoiceFinancialSummary, formatINR } from '../lib/invoiceUtils';
import { usePermissions } from '../hooks/usePermissions';
import { useRevision } from '../hooks/useRevision';
import FeatureGuide from '../components/FeatureGuide';

const Dashboard = () => {
  const { company, membership, role, permissions, can } = usePermissions();
  const revision = useRevision('any');
  const prevScopeRef = useRef('');
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const requestSeqRef = useRef(0);

  const canViewPurchases = can('purchases.view');
  const canViewInvoices = can('invoices.view');
  const canViewLedger = can('ledger.view');
  const canViewValuation = can('valuation.view');
  const isManager = canViewLedger || canViewValuation;

  const fetchDashboardData = async (signal, background = false) => {
    const seq = ++requestSeqRef.current;
    try {
      if (!background) setLoading(true);

      const coreRequests = [
        can('products.view') ? api.get('/products', { signal }) : Promise.resolve({ data: [] }),
        can('inventory.view') ? api.get('/inventory/stock', { signal }) : Promise.resolve({ data: [] }),
        can('deliveries.view') || can('receipts.view') || can('transfers.view')
          ? api.get('/inventory/operations', { signal })
          : Promise.resolve({ data: [] }),
        can('warehouses.view') ? api.get('/warehouses', { signal }) : Promise.resolve({ data: [] }),
      ];

      const [prodRes, stockRes, opRes, whRes] = await Promise.all(coreRequests);
      if (seq !== requestSeqRef.current || signal?.aborted) return;

      const products = prodRes.data || [];
      const stock = stockRes.data || [];
      const operations = opRes.data || [];
      const warehouses = whRes.data || [];

      let ledger = [];
      let valuation = [];
      let purchaseOrders = [];
      let invoices = [];

      const [poResult, invResult, invStatsResult, ledgerResult, valResult] = await Promise.allSettled([
        canViewPurchases ? api.get('/purchase-orders', { signal }) : Promise.resolve({ data: [] }),
        canViewInvoices ? api.get('/invoices', { signal }) : Promise.resolve({ data: [] }),
        canViewInvoices ? api.get('/invoices/stats', { signal }) : Promise.resolve({ data: null }),
        canViewLedger ? api.get('/inventory/ledger', { signal }) : Promise.resolve({ data: [] }),
        canViewValuation ? api.get('/inventory/valuation', { signal }) : Promise.resolve({ data: [] }),
      ]);
      if (seq !== requestSeqRef.current || signal?.aborted) return;

      const purchaseOrdersUnavailable = canViewPurchases && poResult.status === 'rejected';
      const invoicesUnavailable =
        canViewInvoices && (invResult.status === 'rejected' || invStatsResult.status === 'rejected');
      const valuationUnavailable = canViewValuation && valResult.status === 'rejected';

      if (poResult.status === 'fulfilled') {
        const poData = poResult.value.data;
        purchaseOrders = Array.isArray(poData) ? poData : (poData?.purchaseOrders || []);
      }
      if (invResult.status === 'fulfilled') {
        const invData = invResult.value.data;
        invoices = Array.isArray(invData) ? invData : (invData?.invoices || []);
      }
      const invStats = invStatsResult.status === 'fulfilled' ? invStatsResult.value.data : null;
      if (ledgerResult.status === 'fulfilled') ledger = ledgerResult.value.data || [];
      if (valResult.status === 'fulfilled') valuation = valResult.value.data || [];

      // KPI Calculations
      const totalPortfolioValue = valuationUnavailable
        ? null
        : valuation.reduce((acc, curr) => acc + (curr.totalValue || 0), 0);
      const totalProducts = products.length;
      
      let totalStockQuantity = 0;
      const stockByProduct = {};
      const stockByWarehouse = {};
      
      warehouses.forEach(w => stockByWarehouse[w.name] = 0);

      stock.forEach(s => {
        totalStockQuantity += (s.quantity || 0);
        if (s.product?._id) {
          stockByProduct[s.product._id] = (stockByProduct[s.product._id] || 0) + s.quantity;
        }
        if (s.warehouse?.name) {
          stockByWarehouse[s.warehouse.name] = (stockByWarehouse[s.warehouse.name] || 0) + s.quantity;
        }
      });

      let lowStockCount = 0;
      let outOfStockCount = 0;
      const lowStockItems = [];

      products.forEach(p => {
        const qty = stockByProduct[p._id] || 0;
        const threshold = Number(p.reorderLevel ?? 10);
        if (qty <= 0) {
          outOfStockCount++;
        } else if (threshold > 0 && qty <= threshold) {
          lowStockCount++;
          lowStockItems.push({ ...p, currentStock: qty });
        }
      });

      const pendingOperations = operations.filter(op => op.status === 'DRAFT');
      const openPurchaseOrders = purchaseOrders.filter((po) =>
        ['DRAFT', 'APPROVED', 'PARTIALLY_RECEIVED'].includes(po.status)
      );
      const unpaidInvoices = invoices.filter((inv) => {
        if (!['SENT', 'PARTIALLY_PAID', 'OVERDUE'].includes(inv.status)) return false;
        const fin = getInvoiceFinancialSummary(inv);
        return !fin.isFullyPaid && fin.outstandingAmount > 0;
      });
      const outstandingReceivable =
        invStats && typeof invStats.totalOutstanding === 'number'
          ? invStats.totalOutstanding
          : unpaidInvoices.reduce(
              (sum, inv) => sum + getInvoiceFinancialSummary(inv).outstandingAmount,
              0
            );
      const unpaidInvoicesCount =
        invStats && typeof invStats.pendingCount === 'number'
          ? invStats.pendingCount
          : unpaidInvoices.length;

      // Historical movement summary across real validated operations (Receipts vs Deliveries)
      const movementBuckets = {};
      operations
        .filter((op) => op.status === 'VALIDATED' && ['RECEIPT', 'DELIVERY', 'TRANSFER'].includes(op.type))
        .forEach((op) => {
          const dayKey = new Date(op.validatedAt || op.updatedAt || op.createdAt).toLocaleDateString('en-IN', {
            month: 'short',
            day: 'numeric',
          });
          if (!movementBuckets[dayKey]) {
            movementBuckets[dayKey] = { date: dayKey, receipts: 0, deliveries: 0, transfers: 0 };
          }
          const lineQty = (op.items || []).reduce((sum, item) => sum + Number(item.quantity || 0), 0);
          if (op.type === 'RECEIPT') movementBuckets[dayKey].receipts += lineQty;
          if (op.type === 'DELIVERY') movementBuckets[dayKey].deliveries += lineQty;
          if (op.type === 'TRANSFER') movementBuckets[dayKey].transfers += lineQty;
        });

      const movementChartData = Object.values(movementBuckets).slice(-7);

      // Chart Data
      const warehouseChartData = Object.keys(stockByWarehouse).map(name => ({
        name: name.split(' ')[0], // Short name for clean axis
        fullName: name,
        quantity: stockByWarehouse[name]
      }));

      setStats({
        totalProducts,
        totalStockQuantity,
        totalPortfolioValue,
        lowStockCount,
        outOfStockCount,
        pendingOperationsCount: pendingOperations.length,
        openPurchaseOrdersCount: purchaseOrdersUnavailable ? null : openPurchaseOrders.length,
        unpaidInvoicesCount: invoicesUnavailable ? null : unpaidInvoicesCount,
        outstandingReceivable: invoicesUnavailable ? null : outstandingReceivable,
        valuationUnavailable,
        invoicesUnavailable,
        purchaseOrdersUnavailable,
        warehouseChartData,
        movementChartData,
        recentOperations: operations.slice(0, 5),
        lowStockItems: lowStockItems.slice(0, 5),
        recentLedger: ledger.slice(0, 5),
        totalWarehouses: warehouses.length
      });
      setError(null);
    } catch (err) {
      if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError' || err?.name === 'AbortError' || signal?.aborted) {
        return;
      }
      if (seq !== requestSeqRef.current) return;
      const parsed = parseApiError(err, { fallback: 'Failed to load dashboard overview' });
      setError(parsed.message);
    } finally {
      if (seq === requestSeqRef.current && !signal?.aborted) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    const scopeSig = `${company?._id || ''}:${membership?._id || ''}:${membership?.warehouseIds?.length || 0}:${role}:${permissions.length}`;
    const scopeChanged = prevScopeRef.current !== scopeSig;
    prevScopeRef.current = scopeSig;

    const controller = new AbortController();
    if (scopeChanged) {
      setStats(null);
    }
    fetchDashboardData(controller.signal, !scopeChanged && revision > 0);
    return () => controller.abort();
  }, [company?._id, membership?._id, membership?.warehouseIds?.length, role, permissions.length, revision]);

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-32 bg-espresso-200/70 rounded-3xl w-full"></div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="h-28 bg-espresso-200/60 rounded-2xl"></div>
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-80 bg-espresso-200/60 rounded-3xl"></div>
          <div className="h-80 bg-espresso-200/60 rounded-3xl"></div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 bg-red-50 text-red-700 rounded-3xl border border-red-200 flex items-center justify-between shadow-editorial">
        <div className="flex items-center gap-3">
          <AlertCircle size={22} className="text-red-600" />
          <span className="font-bold text-sm">{error}</span>
        </div>
        <button
          type="button"
          onClick={() => fetchDashboardData()}
          className="px-4 py-2 bg-white text-red-700 font-bold text-xs rounded-xl border border-red-200 shadow-2xs hover:bg-red-100 transition-colors"
        >
          Retry Connection
        </button>
      </div>
    );
  }

  if (!stats) {
    return null;
  }

  return (
    <div className="space-y-7">
      {/* Executive Welcome Hero Banner (Espresso & Terracotta Editorial) */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-espresso-950 via-espresso-900 to-[#3D1D14] text-cream p-6 sm:p-8 shadow-editorial-lg border border-white/10">
        <div className="absolute top-0 right-0 w-96 h-96 bg-brand-600/20 rounded-full blur-3xl -mr-20 -mt-20 pointer-events-none"></div>
        <div className="absolute bottom-0 left-1/3 w-64 h-64 bg-brand-400/10 rounded-full blur-3xl pointer-events-none"></div>
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-brand-500/20 text-brand-300 border border-brand-400/30 text-xs font-bold tracking-wide">
                <span className="h-2 w-2 rounded-full bg-brand-400 animate-pulse"></span>
                Live Telemetry Active
              </span>
              <span className="text-cream/60 text-xs font-medium">
                • {new Date().toLocaleDateString('en-IN', { weekday: 'long', year: 'numeric', month: 'short', day: 'numeric' })}
              </span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-cream">
              KarkhanaFlow Command Center
            </h1>
            <p className="text-cream/75 text-xs sm:text-sm max-w-2xl leading-relaxed">
              Inventory for shops, distributors, wholesalers, and warehouses. Live multi-location stock balances, purchasing, GST billing, and FIFO asset valuation.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <FeatureGuide
              title="Inventory & Billing Command Center"
              subtitle="Multi-warehouse stock, purchasing & billing overview"
              category="Operations Dashboard"
              whatItIs="The central overview for your multi-warehouse business. It summarizes actual stock balances, FIFO asset valuation in INR (₹), low-stock alerts, pending purchase orders, and outstanding invoices from database records."
              whyItMatters="Gives owners, managers, and floor staff immediate visibility into available stock, open orders, and receivables without guesswork."
              howToUse={[
                "Check Catalog SKUs, FIFO Assets, and Low Stock cards at the top.",
                "Monitor Open Purchase Orders and Outstanding Invoices directly below.",
                "Review Warehouse Stock Distribution and Historical Stock Movements charts.",
                "Inspect Low Stock items and recent ledger movements to verify receipts and dispatches."
              ]}
              proTip="Warehouse-restricted workers automatically see balances scoped to their assigned warehouses only."
            />

            <Link
              to="/stock-overview"
              className="inline-flex items-center gap-2 bg-gradient-to-r from-brand-600 to-brand-500 hover:from-brand-700 hover:to-brand-600 text-cream font-bold text-xs sm:text-sm px-4 py-2.5 rounded-xl shadow-terracotta transition-all"
            >
              <BarChart3 size={16} />
              <span>Stock Overview</span>
            </Link>
          </div>
        </div>
      </div>

      {/* 6 Key Performance Indicator (KPI) Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        {/* Total Products */}
        <div className="bg-[#FFFDF9] p-5 rounded-2xl shadow-editorial border border-espresso-200 hover:shadow-editorial-lg hover:-translate-y-0.5 transition-all duration-200">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold text-espresso-500 uppercase tracking-wider">Catalog SKUs</span>
            <div className="p-2 bg-brand-50 text-brand-600 border border-brand-200/60 rounded-xl">
              <Package size={18} />
            </div>
          </div>
          <div className="mt-3">
            <p className="text-2xl font-extrabold text-espresso-900 tracking-tight tabular-nums">{stats.totalProducts}</p>
            <p className="text-[11px] font-medium text-espresso-400 mt-0.5">Active Master Items</p>
          </div>
        </div>

        {/* Portfolio Valuation (Managers/Admin only) */}
        {isManager ? (
          <div className="bg-[#FFFDF9] p-5 rounded-2xl shadow-editorial border border-espresso-200 hover:shadow-editorial-lg hover:-translate-y-0.5 transition-all duration-200">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-extrabold text-espresso-500 uppercase tracking-wider">FIFO Assets</span>
              <div className="p-2 bg-emerald-50 text-emerald-700 border border-emerald-200/60 rounded-xl">
                <DollarSign size={18} />
              </div>
            </div>
            <div className="mt-3">
              <p className="text-2xl font-extrabold text-espresso-900 tracking-tight truncate tabular-nums">
                {stats.valuationUnavailable || stats.totalPortfolioValue === null
                  ? 'Unavailable'
                  : stats.totalPortfolioValue >= 10000000
                    ? `₹${(stats.totalPortfolioValue / 10000000).toFixed(2)} Cr`
                    : stats.totalPortfolioValue >= 100000
                      ? `₹${(stats.totalPortfolioValue / 100000).toFixed(2)} L`
                      : formatINR(stats.totalPortfolioValue || 0)}
              </p>
              <p className="text-[11px] text-emerald-700 mt-0.5 flex items-center gap-1 font-semibold">
                GAAP Balance Sheet
              </p>
            </div>
          </div>
        ) : (
          <div className="bg-[#FFFDF9] p-5 rounded-2xl shadow-editorial border border-espresso-200 hover:shadow-editorial-lg hover:-translate-y-0.5 transition-all duration-200">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-extrabold text-espresso-500 uppercase tracking-wider">Hub Network</span>
              <div className="p-2 bg-brand-50 text-brand-600 border border-brand-200/60 rounded-xl">
                <Building2 size={18} />
              </div>
            </div>
            <div className="mt-3">
              <p className="text-2xl font-extrabold text-espresso-900 tracking-tight tabular-nums">{stats.totalWarehouses}</p>
              <p className="text-[11px] font-medium text-espresso-400 mt-0.5">Assigned Facilities</p>
            </div>
          </div>
        )}

        {/* Total Stock Units */}
        <div className="bg-[#FFFDF9] p-5 rounded-2xl shadow-editorial border border-espresso-200 hover:shadow-editorial-lg hover:-translate-y-0.5 transition-all duration-200">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold text-espresso-500 uppercase tracking-wider">On-Hand Units</span>
            <div className="p-2 bg-espresso-100 text-espresso-800 border border-espresso-200 rounded-xl">
              <Boxes size={18} />
            </div>
          </div>
          <div className="mt-3">
            <p className="text-2xl font-extrabold text-espresso-900 tracking-tight tabular-nums">
              {stats.totalStockQuantity.toLocaleString()}
            </p>
            <p className="text-[11px] font-medium text-espresso-400 mt-0.5">Physical Inventory</p>
          </div>
        </div>

        {/* Low Stock Alerts */}
        <div className="bg-[#FFFDF9] p-5 rounded-2xl shadow-editorial border border-espresso-200 hover:shadow-editorial-lg hover:-translate-y-0.5 transition-all duration-200">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold text-espresso-500 uppercase tracking-wider">Low Stock</span>
            <div className={`p-2 rounded-xl border ${stats.lowStockCount > 0 ? 'bg-amber-50 text-amber-700 border-amber-200/70' : 'bg-espresso-50 text-espresso-400 border-espresso-200'}`}>
              <AlertTriangle size={18} />
            </div>
          </div>
          <div className="mt-3">
            <p className={`text-2xl font-extrabold tracking-tight tabular-nums ${stats.lowStockCount > 0 ? 'text-amber-700' : 'text-espresso-900'}`}>
              {stats.lowStockCount}
            </p>
            <p className="text-[11px] font-medium text-espresso-400 mt-0.5">At / Below Threshold</p>
          </div>
        </div>

        {/* Out of Stock Items */}
        <div className="bg-[#FFFDF9] p-5 rounded-2xl shadow-editorial border border-espresso-200 hover:shadow-editorial-lg hover:-translate-y-0.5 transition-all duration-200">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold text-espresso-500 uppercase tracking-wider">Depleted</span>
            <div className={`p-2 rounded-xl border ${stats.outOfStockCount > 0 ? 'bg-red-50 text-red-600 border-red-200/70' : 'bg-espresso-50 text-espresso-400 border-espresso-200'}`}>
              <AlertCircle size={18} />
            </div>
          </div>
          <div className="mt-3">
            <p className={`text-2xl font-extrabold tracking-tight tabular-nums ${stats.outOfStockCount > 0 ? 'text-red-600' : 'text-espresso-900'}`}>
              {stats.outOfStockCount}
            </p>
            <p className="text-[11px] font-medium text-espresso-400 mt-0.5">Zero Balance Stockouts</p>
          </div>
        </div>

        {/* Pending Operations */}
        <div className="bg-[#FFFDF9] p-5 rounded-2xl shadow-editorial border border-espresso-200 hover:shadow-editorial-lg hover:-translate-y-0.5 transition-all duration-200">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold text-espresso-500 uppercase tracking-wider">Pending Ops</span>
            <div className="p-2 bg-brand-50 text-brand-600 border border-brand-200/60 rounded-xl">
              <Clock size={18} />
            </div>
          </div>
          <div className="mt-3">
            <p className="text-2xl font-extrabold text-espresso-900 tracking-tight tabular-nums">
              {stats.pendingOperationsCount}
            </p>
            <p className="text-[11px] font-medium text-espresso-400 mt-0.5">Draft / Authorization</p>
          </div>
        </div>
      </div>

      {/* Main Charts & Alert Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Warehouse Stock Distribution Chart (7 Cols) */}
        <div className="lg:col-span-7 bg-[#FFFDF9] p-6 sm:p-7 rounded-3xl shadow-editorial border border-espresso-200 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="text-base font-extrabold text-espresso-900 tracking-tight">Facility Distribution Matrix</h2>
              <p className="text-xs text-espresso-500 mt-0.5">Inventory unit allocation across regional warehouse hubs</p>
            </div>
            <Link to="/stock-overview" className="text-xs font-bold text-brand-600 hover:text-brand-700 flex items-center gap-1">
              View Matrix <ChevronRight size={14} />
            </Link>
          </div>

          <div className="h-72 w-full">
            {stats.warehouseChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats.warehouseChartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#EFE8DF" />
                  <XAxis dataKey="name" stroke="#7E6F63" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis stroke="#7E6F63" fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip
                    formatter={(val, name, item) => [`${val} Units`, item.payload.fullName]}
                    contentStyle={{ backgroundColor: '#282320', borderColor: '#453B35', borderRadius: '14px', color: '#FFF2E6', fontSize: '12px' }}
                    itemStyle={{ color: '#FF784E', fontWeight: 700 }}
                  />
                  <Bar dataKey="quantity" fill="#DE4C27" radius={[10, 10, 0, 0]} maxBarSize={52} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-espresso-400 text-xs">
                No active stock reported across facilities
              </div>
            )}
          </div>
        </div>

        {/* Low Stock Alerts & Urgent Actions (5 Cols) */}
        <div className="lg:col-span-5 bg-[#FFFDF9] p-6 sm:p-7 rounded-3xl shadow-editorial border border-espresso-200 flex flex-col">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="text-base font-extrabold text-espresso-900 tracking-tight flex items-center gap-2">
                <AlertTriangle size={18} className="text-amber-600" />
                Low Stock Threshold Alerts
              </h2>
              <p className="text-xs text-espresso-500 mt-0.5">Products at or below configured low-stock threshold</p>
            </div>
            <Link to="/products" className="text-xs font-bold text-brand-600 hover:text-brand-700 flex items-center gap-1">
              All SKUs <ChevronRight size={14} />
            </Link>
          </div>

          <div className="flex-1 overflow-y-auto custom-scrollbar">
            {stats.lowStockItems.length > 0 ? (
              <div className="space-y-2.5">
                {stats.lowStockItems.map((item) => (
                  <div
                    key={item._id}
                    className="p-3.5 rounded-2xl bg-espresso-50/70 hover:bg-espresso-100/70 border border-espresso-200/70 transition-colors flex items-center justify-between"
                  >
                    <div className="min-w-0 pr-3">
                      <p className="text-xs font-bold text-espresso-900 truncate">{item.name}</p>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="text-[10px] font-mono bg-white border border-espresso-200 text-espresso-700 px-1.5 py-0.2 rounded font-semibold">
                          {item.sku}
                        </span>
                        <span className="text-[10px] text-espresso-500">
                          Reorder Point: {item.reorderLevel || 10}
                        </span>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="text-xs font-extrabold text-brand-700 bg-brand-50 border border-brand-200 px-2.5 py-1 rounded-full tabular-nums">
                        {item.currentStock} left
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="h-48 flex flex-col items-center justify-center text-center p-4">
                <CheckCircle2 size={36} className="text-emerald-600 mb-2" />
                <p className="text-sm font-bold text-espresso-900">Healthy Stock Levels</p>
                <p className="text-xs text-espresso-500 max-w-xs mt-0.5">
                  All active catalog products are above zero and above their configured low-stock thresholds.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Purchasing, Billing & Historical Movement Overview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-4">
          <Link
            to="/purchase-orders"
            className="bg-[#FFFDF9] p-5 rounded-2xl shadow-editorial border border-espresso-200 hover:shadow-editorial-lg transition-all flex items-center justify-between"
          >
            <div>
              <p className="text-[11px] font-extrabold text-espresso-500 uppercase tracking-wider">Open Purchase Orders</p>
              <p className="text-2xl font-extrabold text-espresso-900 mt-1 tabular-nums">
                {stats.purchaseOrdersUnavailable || stats.openPurchaseOrdersCount === null
                  ? 'Unavailable'
                  : stats.openPurchaseOrdersCount}
              </p>
              <p className="text-[11px] text-espresso-500 mt-0.5">Draft, Approved, or Partial POs</p>
            </div>
            <div className="p-2.5 rounded-xl bg-brand-50 text-brand-600 border border-brand-200/70">
              <ClipboardList size={20} />
            </div>
          </Link>

          <Link
            to="/invoices"
            className="bg-[#FFFDF9] p-5 rounded-2xl shadow-editorial border border-espresso-200 hover:shadow-editorial-lg transition-all flex items-center justify-between"
          >
            <div>
              <p className="text-[11px] font-extrabold text-espresso-500 uppercase tracking-wider">Outstanding Invoices</p>
              <p className="text-2xl font-extrabold text-espresso-900 mt-1 tabular-nums">
                {stats.invoicesUnavailable || stats.unpaidInvoicesCount === null
                  ? 'Unavailable'
                  : stats.unpaidInvoicesCount}
              </p>
              <p className="text-[11px] text-espresso-500 mt-0.5">
                Due:{' '}
                {stats.invoicesUnavailable || stats.outstandingReceivable === null
                  ? 'Unavailable'
                  : formatINR(stats.outstandingReceivable || 0)}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200/70">
              <Receipt size={20} />
            </div>
          </Link>
        </div>

        <div className="lg:col-span-8 bg-[#FFFDF9] p-6 sm:p-7 rounded-3xl shadow-editorial border border-espresso-200">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-extrabold text-espresso-900 tracking-tight">Historical Stock Movement Summary</h2>
              <p className="text-xs text-espresso-500 mt-0.5">Actual validated inbound receipts vs outbound deliveries</p>
            </div>
            <Link to="/ledger" className="text-xs font-bold text-brand-600 hover:text-brand-700 flex items-center gap-1">
              View Ledger <ChevronRight size={14} />
            </Link>
          </div>
          <div className="h-56 w-full">
            {stats.movementChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats.movementChartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#EFE8DF" />
                  <XAxis dataKey="date" stroke="#7E6F63" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis stroke="#7E6F63" fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#282320', borderColor: '#453B35', borderRadius: '14px', color: '#FFF2E6', fontSize: '12px' }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="receipts" name="Receipts" fill="#10B981" radius={[6, 6, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="deliveries" name="Deliveries" fill="#DE4C27" radius={[6, 6, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="transfers" name="Transfers" fill="#D97706" radius={[6, 6, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-espresso-400 text-xs">
                No validated receipt, delivery, or transfer movements recorded yet.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Recent Movements Ledger */}
      {isManager && (
        <div className="bg-[#FFFDF9] p-6 sm:p-7 rounded-3xl shadow-editorial border border-espresso-200">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="text-base font-extrabold text-espresso-900 tracking-tight">Recent Real-Time Ledger Movements</h2>
              <p className="text-xs text-espresso-500 mt-0.5">Granular audit trail of physical inbound, outbound, and inter-hub transfers</p>
            </div>
            <Link to="/ledger" className="text-xs font-bold text-brand-600 hover:text-brand-700 flex items-center gap-1">
              Full Ledger <ChevronRight size={14} />
            </Link>
          </div>

          {stats.recentLedger.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-espresso-200 text-espresso-500 uppercase tracking-wider font-extrabold">
                    <th className="pb-3 px-3">Timestamp</th>
                    <th className="pb-3 px-3">Operation</th>
                    <th className="pb-3 px-3">Product Name</th>
                    <th className="pb-3 px-3">Facility Hub</th>
                    <th className="pb-3 px-3 text-right">Quantity Delta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-espresso-100">
                  {stats.recentLedger.map((entry) => {
                    const isPositive = entry.quantityChange > 0;
                    return (
                      <tr key={entry._id} className="hover:bg-espresso-50/70 transition-colors">
                        <td className="py-3.5 px-3 text-espresso-500 whitespace-nowrap tabular-nums">
                          {new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} • {new Date(entry.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <span className={`px-2.5 py-0.5 rounded-md font-extrabold text-[10px] ${
                            entry.operation?.type === 'RECEIPT' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                            entry.operation?.type === 'DELIVERY' ? 'bg-brand-50 text-brand-700 border border-brand-200' :
                            entry.operation?.type === 'TRANSFER' ? 'bg-amber-50 text-amber-800 border border-amber-200' :
                            'bg-espresso-100 text-espresso-700 border border-espresso-200'
                          }`}>
                            {entry.operation?.type || 'ADJUSTMENT'}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 font-bold text-espresso-900 whitespace-nowrap">
                          {entry.product?.name || '-'}
                        </td>
                        <td className="py-3.5 px-3 text-espresso-600 whitespace-nowrap">
                          {entry.warehouse?.name || '-'}
                        </td>
                        <td className={`py-3.5 px-3 text-right font-extrabold whitespace-nowrap tabular-nums ${
                          isPositive ? 'text-emerald-700' : entry.quantityChange < 0 ? 'text-red-600' : 'text-espresso-500'
                        }`}>
                          {isPositive ? `+${entry.quantityChange}` : entry.quantityChange}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="h-32 flex items-center justify-center text-espresso-400 text-xs">
              No recent stock transactions recorded today
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default Dashboard;
