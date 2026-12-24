import React, { useState, useEffect, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, CheckCircle, TrendingUp, ArrowRightLeft,
  ShieldAlert, DollarSign, Clock, RefreshCw, ChevronDown,
  ChevronUp, HelpCircle, Play, PackageCheck,
  Building2, Layers, AlertCircle, ArrowUpRight, Search, Zap,
  SlidersHorizontal, Info, Box, BarChart3
} from 'lucide-react';
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, Legend, ResponsiveContainer
} from 'recharts';
import api, { parseApiError } from '../lib/api';
import toast from 'react-hot-toast';
import FeatureGuide from '../components/FeatureGuide';
import LoadErrorState from '../components/LoadErrorState';

const VALID_TABS = new Set(['replenishment', 'transfers', 'forecast', 'simulation']);

const StockForecasting = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = VALID_TABS.has(searchParams.get('tab')) ? searchParams.get('tab') : 'replenishment';
  const [activeTab, setActiveTab] = useState(initialTab);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [cacheInfo, setCacheInfo] = useState(null);
  const [showGlossary, setShowGlossary] = useState(false);

  const [overview, setOverview] = useState(null);
  const [recommendations, setRecommendations] = useState([]);
  const [transfers, setTransfers] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [catalogProducts, setCatalogProducts] = useState([]);
  const [velocityRows, setVelocityRows] = useState([]);
  const [velocityWindow, setVelocityWindow] = useState('30');

  // Search & Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedWarehouse, setSelectedWarehouse] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [sortBy, setSortBy] = useState('URGENCY');
  const [expandedRecId, setExpandedRecId] = useState(null);

  // Simulator State
  const [simProduct, setSimProduct] = useState('');
  const [simWarehouse, setSimWarehouse] = useState('');
  const [simHorizon, setSimHorizon] = useState(14);
  const [simCustomQty, setSimCustomQty] = useState('');
  const [simData, setSimData] = useState(null);
  const [simLoading, setSimLoading] = useState(false);

  // Forecast Deep-Dive State
  const [forecastProduct, setForecastProduct] = useState('');
  const [forecastWarehouse, setForecastWarehouse] = useState('');
  const [forecastData, setForecastData] = useState(null);
  const [forecastLoading, setForecastLoading] = useState(false);

  // Deduplicated product list so SKUs in multiple warehouses never appear more than once
  const uniqueProducts = useMemo(() => {
    const map = new Map();
    for (const p of catalogProducts) {
      if (p?._id && !map.has(p._id)) {
        map.set(p._id, { _id: p._id, name: p.name, sku: p.sku });
      }
    }
    for (const r of recommendations) {
      if (r?.product?._id && !map.has(r.product._id)) {
        map.set(r.product._id, { _id: r.product._id, name: r.product.name, sku: r.product.sku });
      }
    }
    return Array.from(map.values()).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }, [catalogProducts, recommendations]);

  const handleTabChange = (nextTab) => {
    setActiveTab(nextTab);
    setSearchParams(nextTab === 'replenishment' ? {} : { tab: nextTab }, { replace: true });
  };

  const fetchData = async (forceRefresh = false, windowArg = velocityWindow) => {
    try {
      if (forceRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setLoadError(null);

      const params = forceRefresh ? { refresh: 'true' } : {};
      const [overviewRes, recsRes, transfersRes, whRes, prodRes, velocityRes] = await Promise.all([
        api.get('/planning/overview', { params }),
        api.get('/planning/recommendations', { params }),
        api.get('/planning/transfers', { params }),
        api.get('/warehouses'),
        api.get('/products'),
        api.get(`/inventory/forecast?window=${windowArg}`),
      ]);

      const recs = recsRes.data || [];
      const whList = whRes.data || [];
      const prodList = prodRes.data || [];

      setOverview(overviewRes.data);
      setRecommendations(recs);
      setTransfers(transfersRes.data || []);
      setWarehouses(whList);
      setCatalogProducts(prodList);
      setVelocityRows(velocityRes.data || []);

      if (overviewRes.data?.meta) {
        setCacheInfo({
          fromCache: overviewRes.data.meta.fromCache,
          cachedAt: overviewRes.data.meta.cachedAt,
          fetchedAt: Date.now()
        });
      } else {
        setCacheInfo({
          fromCache: false,
          cachedAt: Date.now(),
          fetchedAt: Date.now()
        });
      }

      const defaultProductId = recs[0]?.product?._id || prodList[0]?._id || '';
      const defaultWarehouseId = recs[0]?.warehouse?._id || whList[0]?._id || '';
      if (defaultProductId) {
        setSimProduct((prev) => prev || defaultProductId);
        setForecastProduct((prev) => prev || defaultProductId);
      }
      if (defaultWarehouseId) {
        setSimWarehouse((prev) => prev || defaultWarehouseId);
        setForecastWarehouse((prev) => prev || defaultWarehouseId);
      }

      if (forceRefresh) {
        toast.success('Stock planning telemetry recomputed fresh.');
      }
    } catch (err) {
      const parsed = parseApiError(err, { fallback: 'Failed to load stock planning data' });
      setLoadError(parsed.message);
      if (forceRefresh) toast.error(parsed.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData(false, velocityWindow);
  }, []);

  const handleVelocityWindowChange = async (nextWindow) => {
    setVelocityWindow(nextWindow);
    try {
      const res = await api.get(`/inventory/forecast?window=${nextWindow}`);
      setVelocityRows(res.data || []);
      if (forecastProduct) {
        await handleLoadForecast(forecastProduct, forecastWarehouse, nextWindow);
      }
    } catch (err) {
      toast.error(parseApiError(err, { fallback: 'Failed to refresh velocity window' }).message);
    }
  };

  const handleRunSimulation = async () => {
    if (!simProduct || !simWarehouse) return;
    try {
      setSimLoading(true);
      const res = await api.post('/planning/simulate', {
        productId: simProduct,
        warehouseId: simWarehouse,
        horizonDays: simHorizon,
        customQuantity: simCustomQty ? parseInt(simCustomQty, 10) : null
      });
      setSimData(res.data);
    } catch (err) {
      toast.error(parseApiError(err, { fallback: 'Simulation failed' }).message);
    } finally {
      setSimLoading(false);
    }
  };

  const handleLoadForecast = async (productId, warehouseId, windowArg = velocityWindow) => {
    if (!productId) return;
    try {
      setForecastLoading(true);
      const res = await api.get(`/planning/forecast/${productId}`, {
        params: {
          warehouseId: warehouseId || undefined,
          window: windowArg || 30
        }
      });
      setForecastData(res.data.forecast);
    } catch (err) {
      toast.error(parseApiError(err, { fallback: 'Failed to load forecast details' }).message);
    } finally {
      setForecastLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'simulation' && !simData && simProduct && simWarehouse) {
      handleRunSimulation();
    }
    if (activeTab === 'forecast' && !forecastData && forecastProduct) {
      handleLoadForecast(forecastProduct, forecastWarehouse, velocityWindow);
    }
  }, [activeTab, simProduct, simWarehouse, forecastProduct]);

  const handleProposeTransfer = async (option) => {
    try {
      await api.post('/planning/transfers/propose', {
        productId: option.product._id,
        sourceWarehouseId: option.sourceWarehouse._id,
        destinationWarehouseId: option.destinationWarehouse._id,
        quantity: option.recommendedTransferQty,
        reason: option.recommendationReason
      });
      toast.success('Transfer proposal submitted for Admin / Manager approval.');
      fetchData(true, velocityWindow);
    } catch (err) {
      toast.error(parseApiError(err, { fallback: 'Failed to submit transfer proposal' }).message);
    }
  };

  const filteredRecs = useMemo(() => {
    const result = recommendations.filter((rec) => {
      if (selectedWarehouse && rec.warehouse?._id !== selectedWarehouse) return false;
      if (selectedCategory !== 'ALL' && rec.riskCategory !== selectedCategory) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const pName = (rec.product?.name || '').toLowerCase();
        const pSku = (rec.product?.sku || '').toLowerCase();
        const pCat = (rec.product?.category || '').toLowerCase();
        const wName = (rec.warehouse?.name || '').toLowerCase();
        return pName.includes(q) || pSku.includes(q) || pCat.includes(q) || wName.includes(q);
      }
      return true;
    });

    if (sortBy === 'LOW_RUNWAY') {
      result.sort((a, b) => (a.metrics.daysUntilStockout ?? 999) - (b.metrics.daysUntilStockout ?? 999));
    } else if (sortBy === 'HIGH_VALUE') {
      result.sort((a, b) => (b.metrics.estimatedFinancialImpact || 0) - (a.metrics.estimatedFinancialImpact || 0));
    } else if (sortBy === 'HIGH_STOCK') {
      result.sort((a, b) => (b.metrics.availableToPromise || 0) - (a.metrics.availableToPromise || 0));
    }

    return result;
  }, [recommendations, selectedWarehouse, selectedCategory, searchQuery, sortBy]);

  const getRiskBadge = (category) => {
    switch (category) {
      case 'CRITICAL':
        return <span className="bg-red-100 text-red-700 px-2.5 py-1 rounded-full text-xs font-bold flex items-center gap-1 shadow-2xs"><AlertTriangle size={12} /> Critical Shortage</span>;
      case 'HIGH_RISK':
        return <span className="bg-amber-100 text-amber-700 px-2.5 py-1 rounded-full text-xs font-semibold flex items-center gap-1 shadow-2xs"><AlertCircle size={12} /> High Risk</span>;
      case 'REORDER_SOON':
        return <span className="bg-blue-100 text-blue-700 px-2.5 py-1 rounded-full text-xs font-semibold flex items-center gap-1 shadow-2xs"><Clock size={12} /> Reorder Soon</span>;
      case 'EXCESS':
        return <span className="bg-amber-50 text-brand-700 border border-brand-200 px-2.5 py-1 rounded-full text-xs font-semibold flex items-center gap-1 shadow-2xs"><Layers size={12} /> Excess Stock</span>;
      case 'INSUFFICIENT_DATA':
        return <span className="bg-espresso-100 text-espresso-700 px-2.5 py-1 rounded-full text-xs font-semibold flex items-center gap-1 shadow-2xs"><HelpCircle size={12} /> Low Data</span>;
      default:
        return <span className="bg-emerald-100 text-emerald-700 px-2.5 py-1 rounded-full text-xs font-semibold flex items-center gap-1 shadow-2xs"><CheckCircle size={12} /> Healthy</span>;
    }
  };

  const getVelocityStatusBadge = (status, days) => {
    if (status === 'Critical' || status === 'Stock out' || (days !== null && days <= 7)) {
      return { label: 'Urgent Reorder', bg: 'bg-rose-50 text-rose-700 border-rose-200', dot: 'bg-rose-500' };
    }
    if (status === 'Warning' || (days !== null && days <= 14)) {
      return { label: 'Replenishment Warning', bg: 'bg-amber-50 text-amber-700 border-amber-200', dot: 'bg-amber-500' };
    }
    return { label: 'Adequate Runway', bg: 'bg-emerald-50 text-emerald-700 border-emerald-200', dot: 'bg-emerald-500' };
  };

  if (loading && !overview) {
    return (
      <div className="bg-[#FFFDF9] rounded-3xl p-12 text-center text-espresso-500 border border-espresso-200 shadow-editorial text-xs font-semibold">
        Computing stock planning projections across warehouses...
      </div>
    );
  }

  if (loadError && !overview) {
    return (
      <LoadErrorState
        title="Unable to load stock planning & forecasting"
        message={loadError}
        onRetry={() => fetchData(false, velocityWindow)}
      />
    );
  }

  return (
    <div className="space-y-6 pb-12 animate-in fade-in duration-150">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-[#FFFDF9] p-5 sm:p-6 rounded-3xl border border-espresso-200 shadow-editorial">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="p-2 bg-brand-600 text-cream rounded-xl shadow-md shadow-terracotta">
              <TrendingUp size={22} />
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-espresso-900 tracking-tight">
              Stock Planning &amp; Forecasting
            </h1>
            {cacheInfo && (
              <span className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                cacheInfo.fromCache
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-brand-50 text-brand-700 border-brand-200'
              }`}>
                <Zap size={11} className={cacheInfo.fromCache ? 'text-emerald-600' : 'text-brand-600'} />
                {cacheInfo.fromCache ? 'Cached Snapshot' : 'Fresh Computation'}
              </span>
            )}
          </div>
          <p className="text-espresso-500 text-xs sm:text-sm mt-1.5 max-w-2xl leading-relaxed">
            Calculate consumption velocity, days of stock remaining, reorder levels, inter-warehouse transfer opportunities, and what-if inventory scenarios.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <FeatureGuide
            title="Stock Planning & Demand Forecasting"
            subtitle="Rule-based replenishment, transfer feasibility & what-if simulations"
            category="Planning & Analytics"
            whatItIs="Unified stock planning suite combining historical demand models (moving average, weighted moving average, exponential smoothing), backtesting, reorder point math, transfer feasibility, and what-if trajectory comparisons."
            whyItMatters="Prevents stockouts and excess working capital without modifying any physical inventory automatically. Transfers proposed here always route through Manager or Admin approval."
            howToUse={[
              "Review KPI cards for Critical Risks, Avoidable Purchases, and Capital Preserved.",
              "Replenishment Tab: Inspect ADU, safety stock, reorder point, and runway formulas.",
              "Transfers Tab: Compare surplus availability and submit draft transfer proposals for approval.",
              "Forecast Details & Simulator Tabs: Select a single product and warehouse to evaluate models or run what-if curves."
            ]}
            proTip="Source warehouse safety buffers are protected automatically before surfacing any transfer opportunity."
          />

          <button
            type="button"
            onClick={() => setShowGlossary(!showGlossary)}
            className="flex items-center gap-1.5 bg-espresso-100 hover:bg-espresso-200 text-espresso-800 border border-espresso-200 px-3 py-2 rounded-xl text-xs font-bold transition-all"
          >
            <Info size={14} className="text-brand-600" />
            {showGlossary ? 'Hide Formula Guide' : 'Formula Guide'}
          </button>

          <button
            type="button"
            onClick={() => fetchData(true, velocityWindow)}
            disabled={loading || refreshing}
            className="flex items-center gap-2 bg-brand-600 hover:bg-brand-700 text-cream border border-brand-700 px-4 py-2 rounded-xl text-xs sm:text-sm font-extrabold shadow-sm shadow-terracotta transition-all disabled:opacity-50"
          >
            <RefreshCw size={15} className={loading || refreshing ? 'animate-spin' : ''} />
            {refreshing ? 'Recomputing...' : 'Refresh Calculations'}
          </button>
        </div>
      </div>

      {/* Expandable Formula Glossary */}
      {showGlossary && (
        <div className="bg-gradient-to-br from-espresso-950 via-espresso-900 to-[#3D1D14] text-cream p-6 rounded-3xl shadow-editorial-lg border border-white/10 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-extrabold text-sm tracking-tight text-cream">
              How Stock Planning Metrics Are Calculated
            </h3>
            <button
              type="button"
              onClick={() => setShowGlossary(false)}
              className="text-cream/70 hover:text-cream text-xs font-bold"
            >
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs pt-1">
            <div className="bg-white/10 p-3.5 rounded-2xl border border-white/10">
              <span className="font-black text-amber-300 block mb-1">Stock Runway (Days)</span>
              <p className="text-cream/85 leading-relaxed text-[11px]">
                Available stock (on-hand minus active reservations) divided by daily usage velocity. Shows days remaining before stockout.
              </p>
            </div>
            <div className="bg-white/10 p-3.5 rounded-2xl border border-white/10">
              <span className="font-black text-emerald-300 block mb-1">Supplier Lead Time</span>
              <p className="text-cream/85 leading-relaxed text-[11px]">
                Days required for a vendor delivery to arrive. If runway is shorter than lead time, a stockout warning is raised.
              </p>
            </div>
            <div className="bg-white/10 p-3.5 rounded-2xl border border-white/10">
              <span className="font-black text-brand-300 block mb-1">Reorder Point &amp; Safety Stock</span>
              <p className="text-cream/85 leading-relaxed text-[11px]">
                Reorder level equals Lead-Time Demand plus Safety Buffer. Suggested order fills up to target coverage respecting MOQ.
              </p>
            </div>
            <div className="bg-white/10 p-3.5 rounded-2xl border border-white/10">
              <span className="font-black text-orange-200 block mb-1">Transfer Feasibility</span>
              <p className="text-cream/85 leading-relaxed text-[11px]">
                Checks sibling locations with surplus above their own safety stock and compares transfer transit cost and time against PO lead time.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* KPI Cards */}
      {overview && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
          <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-red-200/80 shadow-editorial">
            <div className="flex items-center justify-between text-red-600 mb-1">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-espresso-500">Critical Risks</span>
              <ShieldAlert size={18} />
            </div>
            <p className="text-2xl font-black text-red-600 tabular-nums">{overview.kpis.criticalCount}</p>
            <p className="text-[11px] text-espresso-400 mt-1">Stockout before vendor PO</p>
          </div>

          <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-amber-200/80 shadow-editorial">
            <div className="flex items-center justify-between text-amber-600 mb-1">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-espresso-500">High Risk SKUs</span>
              <AlertTriangle size={18} />
            </div>
            <p className="text-2xl font-black text-amber-700 tabular-nums">{overview.kpis.highRiskCount}</p>
            <p className="text-[11px] text-espresso-400 mt-1">At or near reorder point</p>
          </div>

          <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-espresso-200 shadow-editorial">
            <div className="flex items-center justify-between text-brand-600 mb-1">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-espresso-500">Value At Risk</span>
              <DollarSign size={18} />
            </div>
            <p className="text-2xl font-black text-espresso-900 tabular-nums">₹{overview.kpis.totalValueAtRisk.toLocaleString('en-IN')}</p>
            <p className="text-[11px] text-espresso-400 mt-1">Estimated shortage impact</p>
          </div>

          <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-emerald-200/80 shadow-editorial">
            <div className="flex items-center justify-between text-emerald-600 mb-1">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-espresso-500">Transfer Options</span>
              <ArrowRightLeft size={18} />
            </div>
            <p className="text-2xl font-black text-emerald-700 tabular-nums">{overview.kpis.transferOpportunitiesCount}</p>
            <p className="text-[11px] text-espresso-400 mt-1">Feasible hub transfers</p>
          </div>

          <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-emerald-200/80 shadow-editorial">
            <div className="flex items-center justify-between text-emerald-600 mb-1">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-espresso-500">Capital Saved</span>
              <TrendingUp size={18} />
            </div>
            <p className="text-2xl font-black text-emerald-700 tabular-nums">₹{overview.kpis.avoidablePurchasesValue.toLocaleString('en-IN')}</p>
            <p className="text-[11px] text-espresso-400 mt-1">Avoidable supplier POs</p>
          </div>

          <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-brand-200/80 shadow-editorial">
            <div className="flex items-center justify-between text-brand-600 mb-1">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-espresso-500">Excess Stock</span>
              <Layers size={18} />
            </div>
            <p className="text-2xl font-black text-brand-700 tabular-nums">₹{overview.kpis.excessValue.toLocaleString('en-IN')}</p>
            <p className="text-[11px] text-espresso-400 mt-1">Tied-up working capital</p>
          </div>
        </div>
      )}

      {/* Tabs Navigation */}
      <div className="flex border-b border-espresso-200 overflow-x-auto gap-2">
        <button
          type="button"
          onClick={() => handleTabChange('replenishment')}
          className={`px-4 py-3 text-xs sm:text-sm font-extrabold border-b-2 flex items-center gap-2 whitespace-nowrap transition-colors ${
            activeTab === 'replenishment'
              ? 'border-brand-600 text-brand-600'
              : 'border-transparent text-espresso-500 hover:text-espresso-900'
          }`}
        >
          <PackageCheck size={16} /> Reorder &amp; Runway Plan ({recommendations.length})
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('transfers')}
          className={`px-4 py-3 text-xs sm:text-sm font-extrabold border-b-2 flex items-center gap-2 whitespace-nowrap transition-colors ${
            activeTab === 'transfers'
              ? 'border-brand-600 text-brand-600'
              : 'border-transparent text-espresso-500 hover:text-espresso-900'
          }`}
        >
          <ArrowRightLeft size={16} /> Transfer Opportunities ({transfers.length})
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('forecast')}
          className={`px-4 py-3 text-xs sm:text-sm font-extrabold border-b-2 flex items-center gap-2 whitespace-nowrap transition-colors ${
            activeTab === 'forecast'
              ? 'border-brand-600 text-brand-600'
              : 'border-transparent text-espresso-500 hover:text-espresso-900'
          }`}
        >
          <BarChart3 size={16} /> Demand Velocity &amp; Forecast Details
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('simulation')}
          className={`px-4 py-3 text-xs sm:text-sm font-extrabold border-b-2 flex items-center gap-2 whitespace-nowrap transition-colors ${
            activeTab === 'simulation'
              ? 'border-brand-600 text-brand-600'
              : 'border-transparent text-espresso-500 hover:text-espresso-900'
          }`}
        >
          <Play size={16} /> What-If Simulator
        </button>
      </div>

      {/* TAB 1: REPLENISHMENT & REORDER PLAN */}
      {activeTab === 'replenishment' && (
        <div className="space-y-4">
          <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-espresso-200 shadow-editorial space-y-3">
            <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
              <div className="relative flex-1">
                <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-espresso-400" />
                <input
                  type="text"
                  placeholder="Search by product name, SKU, category, or warehouse..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-10 pr-8 py-2 border border-espresso-200 rounded-xl text-xs sm:text-sm text-espresso-900 placeholder:text-espresso-400 focus:outline-none focus:ring-2 focus:ring-brand-500 bg-espresso-50/50"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-espresso-400 hover:text-espresso-700 text-xs font-bold"
                  >
                    x
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 bg-espresso-50 px-2.5 py-1.5 rounded-xl border border-espresso-200">
                  <Building2 size={14} className="text-espresso-500" />
                  <select
                    value={selectedWarehouse}
                    onChange={(e) => setSelectedWarehouse(e.target.value)}
                    className="bg-transparent text-xs font-bold text-espresso-800 focus:outline-none"
                  >
                    <option value="">All Warehouses</option>
                    {warehouses.map((w) => (
                      <option key={w._id} value={w._id}>{w.name}</option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-1.5 bg-espresso-50 px-2.5 py-1.5 rounded-xl border border-espresso-200">
                  <SlidersHorizontal size={14} className="text-espresso-500" />
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                    className="bg-transparent text-xs font-bold text-espresso-800 focus:outline-none"
                  >
                    <option value="URGENCY">Sort: Highest Urgency</option>
                    <option value="LOW_RUNWAY">Sort: Lowest Runway Days</option>
                    <option value="HIGH_VALUE">Sort: Highest Value at Risk</option>
                    <option value="HIGH_STOCK">Sort: Highest Stock on Hand</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pt-1 pb-0.5">
              {[
                { id: 'ALL', label: 'All Items', count: recommendations.length },
                { id: 'CRITICAL', label: 'Critical Shortage', count: overview?.kpis?.criticalCount || 0 },
                { id: 'HIGH_RISK', label: 'High Risk', count: overview?.kpis?.highRiskCount || 0 },
                { id: 'REORDER_SOON', label: 'Reorder Soon', count: overview?.kpis?.reorderSoonCount || 0 },
                { id: 'EXCESS', label: 'Excess Surplus', count: overview?.kpis?.excessCount || 0 },
                { id: 'HEALTHY', label: 'Healthy', count: recommendations.filter((r) => r.riskCategory === 'HEALTHY').length }
              ].map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setSelectedCategory(chip.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap flex items-center gap-1.5 ${
                    selectedCategory === chip.id
                      ? 'bg-brand-600 text-cream shadow-xs'
                      : 'bg-espresso-100 hover:bg-espresso-200 text-espresso-700'
                  }`}
                >
                  <span>{chip.label}</span>
                  <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                    selectedCategory === chip.id ? 'bg-white/20 text-cream' : 'bg-espresso-200 text-espresso-800 font-mono'
                  }`}>
                    {chip.count}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {filteredRecs.length === 0 ? (
            <div className="bg-[#FFFDF9] rounded-3xl border border-espresso-200 p-12 text-center text-espresso-500 space-y-2 shadow-editorial">
              <PackageCheck size={36} className="mx-auto text-espresso-300" />
              <p className="font-bold text-espresso-800">No inventory items match your current search or filters.</p>
              <p className="text-xs text-espresso-400">Try clearing the search query or selecting All Items.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredRecs.map((rec) => {
                const recId = `${rec.product._id}_${rec.warehouse._id}`;
                const isExpanded = expandedRecId === recId;
                const daysRunway = rec.metrics.daysUntilStockout;
                const leadDays = rec.product.leadTimeDays || 4;
                const isCriticalDepletion = daysRunway !== null && daysRunway <= leadDays;

                return (
                  <div
                    key={recId}
                    className={`bg-[#FFFDF9] rounded-2xl border transition-all shadow-editorial ${
                      rec.riskCategory === 'CRITICAL' ? 'border-red-200 hover:border-red-300' :
                      rec.riskCategory === 'HIGH_RISK' ? 'border-amber-200 hover:border-amber-300' :
                      rec.riskCategory === 'EXCESS' ? 'border-brand-200 hover:border-brand-300' :
                      'border-espresso-200 hover:border-espresso-300'
                    }`}
                  >
                    <div
                      onClick={() => setExpandedRecId(isExpanded ? null : recId)}
                      className="p-4 sm:p-5 cursor-pointer flex flex-col md:flex-row md:items-center justify-between gap-4"
                    >
                      <div className="flex items-start gap-4">
                        <div className={`p-3 rounded-2xl mt-1 shrink-0 ${
                          rec.riskCategory === 'CRITICAL' ? 'bg-red-50 text-red-600' :
                          rec.riskCategory === 'HIGH_RISK' ? 'bg-amber-50 text-amber-600' :
                          'bg-brand-50 text-brand-600'
                        }`}>
                          <PackageCheck size={22} />
                        </div>

                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="font-black text-espresso-900 text-sm sm:text-base">{rec.product.name}</h3>
                            <span className="text-xs font-mono bg-espresso-100 text-espresso-700 px-2 py-0.5 rounded-md font-bold">
                              {rec.product.sku}
                            </span>
                            {getRiskBadge(rec.riskCategory)}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1 text-xs text-espresso-500">
                            <span className="flex items-center gap-1 font-extrabold text-espresso-800">
                              <Building2 size={13} className="text-brand-600" /> {rec.warehouse.name}
                            </span>
                            <span>Supplier Lead Time: <b>{leadDays}d</b></span>
                            <span>Safety Buffer: <b>{rec.product.safetyStockDays}d</b></span>
                            <span>Unit Cost: <b>₹{rec.product.unitCost}</b></span>
                            <span>Daily Sales: <b>{rec.metrics.forecastDailyDemand} units/day</b></span>
                          </div>

                          <div className="mt-2.5 max-w-md">
                            <div className="flex items-center justify-between text-[11px] mb-1">
                              <span className="font-bold text-espresso-700">
                                Stock Runway: <strong className={isCriticalDepletion ? 'text-red-600' : 'text-espresso-900'}>
                                  {daysRunway !== null ? `${daysRunway} Days` : '0 Days'}
                                </strong>
                              </span>
                              <span className="text-espresso-400 font-mono text-[10px]">
                                Vendor Lead Time: {leadDays} Days
                              </span>
                            </div>
                            <div className="w-full bg-espresso-100 rounded-full h-2 overflow-hidden flex">
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${
                                  rec.riskCategory === 'CRITICAL' ? 'bg-red-500' :
                                  rec.riskCategory === 'HIGH_RISK' ? 'bg-amber-500' :
                                  rec.riskCategory === 'EXCESS' ? 'bg-brand-500' :
                                  'bg-emerald-500'
                                }`}
                                style={{ width: `${Math.min(100, Math.max(10, ((daysRunway || 0) / (leadDays * 2)) * 100))}%` }}
                              />
                            </div>
                            {isCriticalDepletion && (
                              <p className="text-[10px] text-red-600 font-bold mt-1 flex items-center gap-1">
                                <AlertTriangle size={11} /> Stockout projected {+(leadDays - (daysRunway || 0)).toFixed(1)} days before supplier delivery arrives.
                              </p>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between md:justify-end gap-5 border-t border-espresso-100 md:border-t-0 pt-3 md:pt-0">
                        <div className="text-left md:text-right">
                          <p className="text-[11px] text-espresso-400 font-bold uppercase">Available / Target</p>
                          <p className="text-sm sm:text-base font-extrabold text-espresso-900 tabular-nums">
                            {rec.metrics.availableToPromise} <span className="text-xs font-normal text-espresso-400">/ {rec.metrics.targetInventory}</span>
                          </p>
                          <p className="text-[11px] text-espresso-400">Reserved: {rec.metrics.reserved} | On-Hand: {rec.metrics.onHand}</p>
                        </div>

                        <div className="text-left md:text-right">
                          <p className="text-[11px] text-espresso-400 font-bold uppercase">Suggested Reorder</p>
                          <p className="text-sm sm:text-base font-black text-brand-600 tabular-nums">
                            {rec.metrics.suggestedReplenishment > 0 ? `+${rec.metrics.suggestedReplenishment} units` : '0 units'}
                          </p>
                          {rec.metrics.estimatedFinancialImpact > 0 && (
                            <p className="text-[11px] font-extrabold text-red-600">Risk: ₹{rec.metrics.estimatedFinancialImpact.toLocaleString('en-IN')}</p>
                          )}
                        </div>

                        <div className="text-espresso-400 pl-2">
                          {isExpanded ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
                        </div>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="px-5 pb-5 pt-3 border-t border-espresso-100 bg-espresso-50/70 rounded-b-2xl space-y-4">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-espresso-200">
                            <h4 className="text-xs font-black uppercase tracking-wider text-brand-600 mb-2 flex items-center gap-1.5">
                              <Info size={14} /> Replenishment Formula Breakdown
                            </h4>
                            <div className="space-y-2.5 text-xs">
                              <div>
                                <span className="font-extrabold text-espresso-800">1. Detection:</span>
                                <p className="text-espresso-600 mt-0.5 leading-relaxed">{rec.explainability.detection}</p>
                              </div>
                              <div>
                                <span className="font-extrabold text-espresso-800">2. Mathematical Formulas:</span>
                                <p className="text-espresso-700 mt-0.5 font-mono text-[11px] bg-espresso-50 p-2 rounded-xl border border-espresso-200/70 leading-relaxed">
                                  {rec.explainability.calculations}
                                </p>
                              </div>
                              <div>
                                <span className="font-extrabold text-red-600">3. Consequence of Inaction:</span>
                                <p className="text-red-700 mt-0.5 leading-relaxed">{rec.explainability.riskOfInaction}</p>
                              </div>
                            </div>
                          </div>

                          <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-espresso-200 flex flex-col justify-between">
                            <div>
                              <h4 className="text-xs font-black uppercase tracking-wider text-espresso-800 mb-2 flex items-center gap-1.5">
                                <TrendingUp size={14} className="text-emerald-600" /> Recommended Action &amp; Coverage
                              </h4>
                              <p className="text-xs font-medium text-espresso-800 leading-relaxed bg-brand-50/70 p-3 rounded-xl border border-brand-200/70">
                                {rec.explainability.recommendedAction}
                              </p>

                              <div className="mt-3 grid grid-cols-2 gap-2 text-[11px] text-espresso-500">
                                <div className="bg-espresso-50 p-2 rounded-xl border border-espresso-200/70">
                                  Forecast Model: <b className="text-espresso-900">{rec.forecastDetails.method}</b>
                                </div>
                                <div className="bg-espresso-50 p-2 rounded-xl border border-espresso-200/70">
                                  Confidence: <b className="text-emerald-700">{rec.forecastDetails.confidence}</b>
                                </div>
                              </div>
                            </div>

                            <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-espresso-100">
                              <button
                                type="button"
                                onClick={() => handleTabChange('transfers')}
                                className="bg-brand-600 hover:bg-brand-700 text-cream px-2.5 py-2 rounded-xl text-xs font-bold shadow-xs flex items-center justify-center gap-1 transition-colors"
                              >
                                <ArrowRightLeft size={13} /> Transfers
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setSimProduct(rec.product._id);
                                  setSimWarehouse(rec.warehouse._id);
                                  setSimData(null);
                                  handleTabChange('simulation');
                                }}
                                className="bg-espresso-50 hover:bg-espresso-100 text-espresso-800 border border-espresso-200 px-2.5 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1 transition-colors"
                              >
                                <Play size={13} /> Simulate
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setForecastProduct(rec.product._id);
                                  setForecastWarehouse(rec.warehouse._id);
                                  handleTabChange('forecast');
                                  handleLoadForecast(rec.product._id, rec.warehouse._id, velocityWindow);
                                }}
                                className="bg-espresso-50 hover:bg-espresso-100 text-espresso-800 border border-espresso-200 px-2.5 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1 transition-colors"
                              >
                                <TrendingUp size={13} /> Forecast
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: MULTI-WAREHOUSE TRANSFER OPPORTUNITIES */}
      {activeTab === 'transfers' && (
        <div className="space-y-6">
          <div className="bg-gradient-to-r from-brand-50 via-[#FFF9F4] to-emerald-50 border border-brand-200 p-4 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <ArrowRightLeft className="text-brand-600 shrink-0 mt-0.5" size={20} />
              <div className="text-xs sm:text-sm text-espresso-900">
                <strong className="font-black">Transfer Feasibility &amp; Cost Comparison:</strong> Evaluates sibling warehouses with surplus above their own safety buffer and compares transit lead time and transfer cost against issuing external POs. Proposed transfers always start as Drafts awaiting Manager or Admin approval.
              </div>
            </div>
            <Link
              to="/transfers?tab=approvals"
              className="shrink-0 px-3.5 py-2 rounded-xl bg-espresso-900 hover:bg-espresso-800 text-cream text-xs font-bold inline-flex items-center gap-1.5"
            >
              View Pending Approvals <ArrowUpRight size={14} />
            </Link>
          </div>

          {transfers.length === 0 ? (
            <div className="bg-[#FFFDF9] p-12 rounded-3xl border border-espresso-200 text-center text-espresso-500 space-y-2 shadow-editorial">
              <ArrowRightLeft size={36} className="mx-auto text-espresso-300" />
              <p className="font-bold text-espresso-800">No inter-warehouse transfer opportunities currently detected.</p>
              <p className="text-xs text-espresso-400">You can still create manual inter-warehouse transfers in the Transfers &amp; Approvals module.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6">
              {transfers.map((opp, idx) => (
                <div key={idx} className="bg-[#FFFDF9] rounded-3xl border border-espresso-200 shadow-editorial overflow-hidden">
                  <div className="bg-espresso-50/80 px-5 py-4 border-b border-espresso-200 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-[11px] uppercase font-black text-espresso-400 tracking-wider">Destination Shortage Location</span>
                      <h3 className="text-base font-black text-espresso-900 mt-0.5 flex items-center gap-2 flex-wrap">
                        <span>{opp.product.name}</span>
                        <span className="font-mono text-xs font-bold bg-espresso-200/80 text-espresso-800 px-2 py-0.5 rounded">
                          {opp.product.sku}
                        </span>
                        <span className="text-xs font-semibold text-espresso-600">
                          at <strong>{opp.destinationWarehouse.name}</strong>
                        </span>
                      </h3>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs bg-red-100 text-red-700 font-extrabold px-3 py-1 rounded-full">
                        {opp.shortageRisk} SHORTAGE
                      </span>
                      <span className="text-xs bg-espresso-200 text-espresso-900 font-mono font-bold px-3 py-1 rounded-full">
                        Deficit: {opp.requiredQty} units
                      </span>
                    </div>
                  </div>

                  <div className="p-5 space-y-4">
                    <p className="text-xs font-black uppercase tracking-wider text-espresso-500">
                      Feasible Source Warehouses ({opp.options.length})
                    </p>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      {opp.options.map((opt, oIdx) => (
                        <div key={oIdx} className="border border-espresso-200 bg-espresso-50/40 p-4 sm:p-5 rounded-2xl flex flex-col justify-between space-y-3">
                          <div>
                            <div className="flex items-center justify-between">
                              <span className="font-extrabold text-sm text-espresso-900 flex items-center gap-1.5">
                                <Building2 size={16} className="text-brand-600" />
                                {opt.sourceWarehouse.name}
                              </span>
                              <span className="text-xs bg-emerald-100 text-emerald-800 font-black px-2.5 py-0.5 rounded-full">
                                Feasibility Score: {opt.rankingScore}/100
                              </span>
                            </div>

                            <p className="text-xs text-espresso-600 mt-2 leading-relaxed">
                              {opt.recommendationReason}
                            </p>

                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 pt-3 border-t border-espresso-200/70 text-xs">
                              <div>
                                <span className="text-espresso-400 block text-[11px] font-bold">Transfer Qty</span>
                                <b className="text-espresso-900">{opt.recommendedTransferQty} units</b>
                              </div>
                              <div>
                                <span className="text-espresso-400 block text-[11px] font-bold">Arrival Speed</span>
                                <b className="text-emerald-700">{opt.transitDays}d vs {opt.supplierLeadDays}d PO</b>
                              </div>
                              <div>
                                <span className="text-espresso-400 block text-[11px] font-bold">Transfer Cost</span>
                                <b className="text-espresso-900">₹{opt.totalTransferCost}</b>
                              </div>
                              <div>
                                <span className="text-espresso-400 block text-[11px] font-bold">Capital Preserved</span>
                                <b className="text-emerald-700">₹{opt.capitalPreserved.toLocaleString('en-IN')}</b>
                              </div>
                            </div>
                          </div>

                          <div className="pt-2">
                            <button
                              type="button"
                              onClick={() => handleProposeTransfer(opt)}
                              className="w-full bg-brand-600 hover:bg-brand-700 text-cream py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 shadow-terracotta transition-all"
                            >
                              <ArrowUpRight size={14} /> Submit Transfer Proposal for Approval
                            </button>
                            <p className="text-[11px] text-espresso-400 text-center mt-1.5">
                              Creates DRAFT operation in PENDING approval status. Zero physical stock change until approved and validated.
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: DEMAND VELOCITY & FORECAST DETAILS */}
      {activeTab === 'forecast' && (
        <div className="space-y-6">
          <div className="bg-[#FFFDF9] p-4 sm:p-5 rounded-2xl border border-espresso-200 grid grid-cols-1 md:grid-cols-3 gap-4 shadow-editorial">
            <div>
              <label className="block text-[11px] font-black text-espresso-600 uppercase mb-1">Product</label>
              <select
                value={forecastProduct}
                onChange={(e) => {
                  const nextProduct = e.target.value;
                  setForecastProduct(nextProduct);
                  handleLoadForecast(nextProduct, forecastWarehouse, velocityWindow);
                }}
                className="w-full bg-espresso-50 border border-espresso-200 rounded-xl p-2.5 text-xs sm:text-sm font-bold text-espresso-900 focus:ring-2 focus:ring-brand-500"
              >
                {uniqueProducts.map((p) => (
                  <option key={p._id} value={p._id}>{p.name} ({p.sku})</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-black text-espresso-600 uppercase mb-1">Warehouse</label>
              <select
                value={forecastWarehouse}
                onChange={(e) => {
                  const nextWh = e.target.value;
                  setForecastWarehouse(nextWh);
                  handleLoadForecast(forecastProduct, nextWh, velocityWindow);
                }}
                className="w-full bg-espresso-50 border border-espresso-200 rounded-xl p-2.5 text-xs sm:text-sm font-bold text-espresso-900 focus:ring-2 focus:ring-brand-500"
              >
                {warehouses.map((w) => (
                  <option key={w._id} value={w._id}>{w.name} ({w.code})</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-black text-espresso-600 uppercase mb-1">Historical Window</label>
              <select
                value={velocityWindow}
                onChange={(e) => handleVelocityWindowChange(e.target.value)}
                className="w-full bg-espresso-50 border border-espresso-200 rounded-xl p-2.5 text-xs sm:text-sm font-bold text-espresso-900 focus:ring-2 focus:ring-brand-500"
              >
                <option value="7">7-Day Velocity Window</option>
                <option value="30">30-Day Velocity Window</option>
                <option value="90">90-Day Velocity Window</option>
              </select>
            </div>
          </div>

          {forecastLoading ? (
            <div className="bg-[#FFFDF9] p-16 rounded-3xl border border-espresso-200 text-center text-espresso-500">
              <RefreshCw size={32} className="animate-spin mx-auto text-brand-600 mb-2" />
              Computing moving average, exponential smoothing, and backtest error metrics...
            </div>
          ) : forecastData && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-espresso-200 shadow-editorial">
                  <span className="text-xs text-espresso-400 font-bold uppercase">Selected Model</span>
                  <p className="text-lg font-black text-brand-600 mt-1">{forecastData.method}</p>
                  <p className="text-xs text-espresso-500">Trend: {forecastData.trend}</p>
                </div>

                <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-espresso-200 shadow-editorial">
                  <span className="text-xs text-espresso-400 font-bold uppercase">Holdout MAE</span>
                  <p className="text-lg font-black text-espresso-900 mt-1 tabular-nums">{forecastData.evaluation.mae} units</p>
                  <p className="text-xs text-espresso-500">vs Naive Baseline {forecastData.evaluation.naiveMAE}</p>
                </div>

                <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-espresso-200 shadow-editorial">
                  <span className="text-xs text-espresso-400 font-bold uppercase">WAPE Error Rate</span>
                  <p className="text-lg font-black text-espresso-900 mt-1 tabular-nums">{(forecastData.evaluation.wape * 100).toFixed(1)}%</p>
                  <p className="text-xs text-emerald-700 font-bold">Grade: {forecastData.confidence}</p>
                </div>

                <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-espresso-200 shadow-editorial">
                  <span className="text-xs text-espresso-400 font-bold uppercase">Evaluation Points</span>
                  <p className="text-lg font-black text-espresso-900 mt-1 tabular-nums">{forecastData.evaluation.totalDataPoints} Days</p>
                  <p className="text-xs text-espresso-500">Holdout: {forecastData.evaluation.validationDays}d</p>
                </div>
              </div>

              <div className="bg-[#FFFDF9] p-5 sm:p-6 rounded-3xl border border-espresso-200 shadow-editorial">
                <h3 className="font-black text-espresso-900 text-base mb-1">
                  Historical Daily Demand ({velocityWindow}-Day Window)
                </h3>
                <p className="text-xs text-espresso-500 mb-4">
                  Chronological delivery records extracted from the stock ledger
                </p>

                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={forecastData.historicalSeries}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#EFE8DF" />
                      <XAxis dataKey="date" stroke="#7E6F63" tick={{ fontSize: 10 }} />
                      <YAxis stroke="#7E6F63" tick={{ fontSize: 11 }} />
                      <Tooltip contentStyle={{ backgroundColor: '#282320', borderColor: '#453B35', borderRadius: '12px', color: '#FFF2E6', fontSize: '12px' }} />
                      <Bar dataKey="demand" name="Daily Demand (Units)" fill="#DE4C27" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          {/* Multi-Location ADU & Stock Runway Matrix */}
          <div className="bg-[#FFFDF9] rounded-3xl shadow-editorial border border-espresso-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-espresso-100 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-black text-espresso-900 text-base">Average Daily Usage (ADU) &amp; Stock Runway Matrix</h3>
                <p className="text-xs text-espresso-500">
                  Real-time runway across warehouses based on the {velocityWindow}-day consumption window
                </p>
              </div>
            </div>

            {velocityRows.length === 0 ? (
              <div className="p-10 text-center flex flex-col items-center justify-center">
                <div className="h-12 w-12 rounded-2xl bg-espresso-100 flex items-center justify-center text-espresso-400 mb-3">
                  <Box size={24} />
                </div>
                <p className="text-sm font-bold text-espresso-900">No historical deliveries to project</p>
                <p className="text-xs text-espresso-500 mt-1 max-w-sm">
                  Once outbound deliveries occur, consumption velocity and runway tables populate automatically.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-espresso-100 text-xs">
                  <thead className="bg-espresso-50/80">
                    <tr className="text-espresso-500 uppercase tracking-wider font-extrabold text-left">
                      <th className="px-6 py-3.5">Product Item</th>
                      <th className="px-6 py-3.5">Warehouse Location</th>
                      <th className="px-6 py-3.5 text-right">Available Stock</th>
                      <th className="px-6 py-3.5 text-right">Avg Daily Usage (ADU)</th>
                      <th className="px-6 py-3.5 text-right">Days of Runway</th>
                      <th className="px-6 py-3.5 text-center">Supply Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-espresso-100/70">
                    {velocityRows.map((item, index) => {
                      const days = item.estimatedDaysRemaining;
                      const badge = getVelocityStatusBadge(item.status, days);
                      return (
                        <tr key={`${item.product?._id || index}-${item.warehouse?._id || index}`} className="hover:bg-espresso-50/70 transition-colors">
                          <td className="px-6 py-3.5 whitespace-nowrap">
                            <div className="font-extrabold text-espresso-900">{item.product?.name}</div>
                            <div className="text-[11px] font-mono text-espresso-400 mt-0.5">{item.product?.sku}</div>
                          </td>
                          <td className="px-6 py-3.5 whitespace-nowrap text-espresso-700 font-semibold">
                            {item.warehouse?.name}
                          </td>
                          <td className="px-6 py-3.5 whitespace-nowrap text-right font-extrabold text-espresso-900 tabular-nums">
                            {item.availableStock?.toLocaleString()}
                          </td>
                          <td className="px-6 py-3.5 whitespace-nowrap text-right font-mono text-espresso-600 font-bold tabular-nums">
                            {item.averageDailyUsage ? item.averageDailyUsage.toFixed(2) : '0.00'} / day
                          </td>
                          <td className="px-6 py-3.5 whitespace-nowrap text-right font-extrabold text-espresso-900 text-sm tabular-nums">
                            {days !== null ? (
                              <span className={days <= 7 ? 'text-red-600' : days <= 14 ? 'text-amber-700' : 'text-espresso-900'}>
                                {Math.ceil(days)} days
                              </span>
                            ) : (
                              <span className="text-espresso-400 font-normal">Indefinite</span>
                            )}
                          </td>
                          <td className="px-6 py-3.5 whitespace-nowrap text-center">
                            <span className={`px-2.5 py-1 inline-flex items-center gap-1.5 text-[11px] font-extrabold rounded-full border ${badge.bg}`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${badge.dot}`}></span>
                              {badge.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: WHAT-IF SCENARIO SIMULATOR */}
      {activeTab === 'simulation' && (
        <div className="space-y-6">
          <div className="bg-[#FFFDF9] p-5 rounded-3xl border border-espresso-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 shadow-editorial">
            <div>
              <label className="block text-xs font-black text-espresso-700 uppercase mb-1">Product</label>
              <select
                value={simProduct}
                onChange={(e) => setSimProduct(e.target.value)}
                className="w-full bg-espresso-50 border border-espresso-200 rounded-xl p-2.5 text-xs sm:text-sm font-bold text-espresso-900 focus:ring-2 focus:ring-brand-500"
              >
                {uniqueProducts.map((p) => (
                  <option key={p._id} value={p._id}>{p.name} ({p.sku})</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-black text-espresso-700 uppercase mb-1">Warehouse</label>
              <select
                value={simWarehouse}
                onChange={(e) => setSimWarehouse(e.target.value)}
                className="w-full bg-espresso-50 border border-espresso-200 rounded-xl p-2.5 text-xs sm:text-sm font-bold text-espresso-900 focus:ring-2 focus:ring-brand-500"
              >
                {warehouses.map((w) => (
                  <option key={w._id} value={w._id}>{w.name} ({w.code})</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-black text-espresso-700 uppercase mb-1">Order / Transfer Qty</label>
              <input
                type="number"
                min="1"
                placeholder="Auto-recommended"
                value={simCustomQty}
                onChange={(e) => setSimCustomQty(e.target.value)}
                className="w-full bg-espresso-50 border border-espresso-200 rounded-xl p-2.5 text-xs sm:text-sm font-bold text-espresso-900 focus:ring-2 focus:ring-brand-500"
              />
            </div>

            <div>
              <label className="block text-xs font-black text-espresso-700 uppercase mb-1">Horizon ({simHorizon} Days)</label>
              <input
                type="range"
                min="7"
                max="30"
                step="7"
                value={simHorizon}
                onChange={(e) => setSimHorizon(parseInt(e.target.value, 10))}
                className="w-full mt-2 accent-brand-600"
              />
            </div>

            <div className="flex items-end">
              <button
                type="button"
                onClick={handleRunSimulation}
                disabled={simLoading || !simProduct || !simWarehouse}
                className="w-full bg-brand-600 hover:bg-brand-700 text-cream font-black py-2.5 rounded-xl text-xs sm:text-sm flex items-center justify-center gap-2 shadow-terracotta transition-all disabled:opacity-50"
              >
                <Play size={16} /> Run Simulation
              </button>
            </div>
          </div>

          {simLoading ? (
            <div className="bg-[#FFFDF9] p-16 rounded-3xl border border-espresso-200 text-center text-espresso-500">
              <RefreshCw size={32} className="animate-spin mx-auto text-brand-600 mb-2" />
              Running read-only scenario projection...
            </div>
          ) : simData && (
            <div className="space-y-6">
              <div className="bg-[#FFFDF9] p-5 rounded-3xl border border-espresso-200 shadow-editorial">
                <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
                  <div>
                    <h3 className="font-black text-espresso-900 text-base">Projected Inventory Balances Over {simData.parameters.horizonDays} Days</h3>
                    <p className="text-xs text-espresso-500">
                      Comparing Do Nothing vs Supplier Purchase ({simData.parameters.supplierLeadDays}d lead time) vs Inter-Warehouse Transfer ({simData.parameters.transferTransitDays}d transit)
                    </p>
                  </div>
                  <span className="text-xs bg-espresso-100 text-espresso-800 px-3 py-1 rounded-full font-mono font-bold">
                    Daily Demand: {simData.parameters.dailyDemand}/day
                  </span>
                </div>

                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={simData.dailyTimeline}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#EFE8DF" />
                      <XAxis dataKey="day" stroke="#7E6F63" label={{ value: 'Days from Today', position: 'insideBottom', offset: -5, fontSize: 11 }} />
                      <YAxis stroke="#7E6F63" label={{ value: 'Available Stock', angle: -90, position: 'insideLeft', fontSize: 11 }} />
                      <Tooltip contentStyle={{ backgroundColor: '#282320', borderColor: '#453B35', borderRadius: '12px', color: '#FFF2E6', fontSize: '12px' }} />
                      <Legend />
                      <Line type="monotone" dataKey="doNothing" name="Do Nothing" stroke="#DC2626" strokeWidth={2.5} dot={{ r: 3 }} />
                      <Line type="monotone" dataKey="purchase" name="Supplier Purchase" stroke="#DE4C27" strokeWidth={2.5} dot={{ r: 3 }} />
                      <Line type="monotone" dataKey="transfer" name="Warehouse Transfer" stroke="#059669" strokeWidth={2.5} dot={{ r: 3 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-[#FFFDF9] p-5 rounded-2xl border border-red-200 shadow-editorial">
                  <span className="text-xs font-black text-red-600 uppercase">Scenario A</span>
                  <h4 className="text-base font-black text-espresso-900 mt-1">{simData.scenarios.doNothing.name}</h4>
                  <p className="text-xs text-espresso-500 mt-1">{simData.scenarios.doNothing.description}</p>

                  <div className="mt-4 space-y-2 text-xs border-t border-espresso-100 pt-3">
                    <div className="flex justify-between">
                      <span className="text-espresso-500">First Stockout Day:</span>
                      <b className="text-red-600">Day {simData.scenarios.doNothing.firstStockoutDay || 'None'}</b>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-espresso-500">Total Stockout Days:</span>
                      <b className="text-red-600">{simData.scenarios.doNothing.stockoutDays} Days</b>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-espresso-500">Final Day Balance:</span>
                      <b>{simData.scenarios.doNothing.finalBalance} units</b>
                    </div>
                  </div>
                </div>

                <div className="bg-[#FFFDF9] p-5 rounded-2xl border border-brand-200 shadow-editorial">
                  <span className="text-xs font-black text-brand-600 uppercase">Scenario B</span>
                  <h4 className="text-base font-black text-espresso-900 mt-1">{simData.scenarios.purchase.name}</h4>
                  <p className="text-xs text-espresso-500 mt-1">{simData.scenarios.purchase.description}</p>

                  <div className="mt-4 space-y-2 text-xs border-t border-espresso-100 pt-3">
                    <div className="flex justify-between">
                      <span className="text-espresso-500">Arrival Day:</span>
                      <b>Day {simData.scenarios.purchase.arrivalDay}</b>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-espresso-500">Unfulfilled Stockout Days:</span>
                      <b className="text-amber-700">{simData.scenarios.purchase.stockoutDays} Days</b>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-espresso-500">Purchase PO Cost:</span>
                      <b className="text-brand-700">₹{simData.scenarios.purchase.estimatedCost.toLocaleString('en-IN')}</b>
                    </div>
                  </div>
                </div>

                <div className="bg-[#FFFDF9] p-5 rounded-2xl border border-emerald-200 shadow-editorial">
                  <span className="text-xs font-black text-emerald-600 uppercase">Scenario C (Optimal)</span>
                  <h4 className="text-base font-black text-espresso-900 mt-1">{simData.scenarios.transfer.name}</h4>
                  <p className="text-xs text-espresso-500 mt-1">{simData.scenarios.transfer.description}</p>

                  <div className="mt-4 space-y-2 text-xs border-t border-espresso-100 pt-3">
                    <div className="flex justify-between">
                      <span className="text-espresso-500">Arrival Day:</span>
                      <b className="text-emerald-700">Day {simData.scenarios.transfer.arrivalDay}</b>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-espresso-500">Stockout Days:</span>
                      <b className="text-emerald-700">{simData.scenarios.transfer.stockoutDays} Days</b>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-espresso-500">Capital Preserved:</span>
                      <b className="text-emerald-700">₹{simData.scenarios.transfer.workingCapitalPreserved.toLocaleString('en-IN')}</b>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default StockForecasting;
