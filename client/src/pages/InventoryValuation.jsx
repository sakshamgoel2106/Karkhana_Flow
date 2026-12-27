import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import {
  DollarSign, Package, Building2, Layers, RefreshCw, Download, FileSpreadsheet,
  Search, X, ChevronDown, ChevronRight, ArrowUpDown, AlertTriangle, Info, Eye,
  CheckCircle2, Filter
} from 'lucide-react';
import {
  ResponsiveContainer, PieChart, Pie, Cell, Tooltip, BarChart, Bar, XAxis, YAxis, CartesianGrid
} from 'recharts';
import toast from 'react-hot-toast';
import api, { parseApiError } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { usePermissions } from '../hooks/usePermissions';
import LoadErrorState from '../components/LoadErrorState';

const CHART_COLORS = ['#DE4C27', '#282320', '#10B981', '#D97706', '#0F766E', '#6366F1', '#B45309', '#7E6F63'];

const fmtCurrency = (val) =>
  `₹${Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const fmtQty = (val) =>
  Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 4 });

const InventoryValuation = () => {
  const { company } = useAuth();
  const { can } = usePermissions();
  const canExportValuation = can('valuation.export');
  const [searchParams, setSearchParams] = useSearchParams();
  const urlWarehouse = searchParams.get('warehouse') || '';

  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Searchable warehouse selector
  const [whDropdownOpen, setWhDropdownOpen] = useState(false);
  const [whSearch, setWhSearch] = useState('');
  const whPickerRef = useRef(null);

  // Filters, sorting, pagination
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [whSort, setWhSort] = useState({ key: 'totalValue', dir: 'desc' });
  const [prodSort, setProdSort] = useState({ key: 'totalValue', dir: 'desc' });
  const [page, setPage] = useState(1);
  const pageSize = 15;

  // Inspect layers drawer
  const [inspectRow, setInspectRow] = useState(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  const prevCompanyIdRef = useRef(company?._id);

  // Reset warehouse selection safely when active company switches
  useEffect(() => {
    if (prevCompanyIdRef.current && company?._id && prevCompanyIdRef.current !== company._id) {
      if (urlWarehouse) {
        setSearchParams({}, { replace: true });
      }
      setSearchTerm('');
      setCategoryFilter('ALL');
      setPage(1);
      setInspectRow(null);
    }
    prevCompanyIdRef.current = company?._id;
  }, [company?._id, urlWarehouse, setSearchParams]);

  // Outside click & Escape for searchable warehouse picker
  useEffect(() => {
    const handleOutside = (e) => {
      if (whPickerRef.current && !whPickerRef.current.contains(e.target)) {
        setWhDropdownOpen(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') {
        setWhDropdownOpen(false);
        setInspectRow(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, []);

  const fetchValuation = async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams({ detailed: 'true' });
      if (urlWarehouse) params.set('warehouse', urlWarehouse);
      const res = await api.get(`/inventory/valuation?${params.toString()}`);
      setReport(res.data);
      setError(null);
    } catch (err) {
      const parsed = parseApiError(err, { fallback: 'Failed to load FIFO inventory valuation.' });
      setError(parsed);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchValuation();
  }, [company?._id, urlWarehouse]);

  const handleSelectWarehouse = (warehouseId) => {
    setWhDropdownOpen(false);
    setWhSearch('');
    setPage(1);
    setInspectRow(null);
    if (warehouseId) {
      setSearchParams({ warehouse: warehouseId });
    } else {
      setSearchParams({});
    }
  };

  const warehousesList = report?.warehouses || [];
  const filteredWarehouseChoices = useMemo(() => {
    const q = whSearch.trim().toLowerCase();
    if (!q) return warehousesList;
    return warehousesList.filter(
      (w) =>
        w.name?.toLowerCase().includes(q) ||
        w.code?.toLowerCase().includes(q) ||
        w.location?.toLowerCase().includes(q)
    );
  }, [warehousesList, whSearch]);

  const isRestricted = Boolean(report?.filtersMeta?.isRestricted);
  const selectedWarehouse = report?.selectedWarehouse || null;
  const categories = report?.filtersMeta?.categories || [];

  // Client-filtered & sorted products table (authoritative totals still come from server/full filtered set)
  const filteredRows = useMemo(() => {
    const raw = report?.rows || [];
    const q = searchTerm.trim().toLowerCase();
    return raw.filter((r) => {
      if (categoryFilter !== 'ALL' && (r.product?.category || 'Uncategorized') !== categoryFilter) {
        return false;
      }
      if (q) {
        const hit =
          r.product?.name?.toLowerCase().includes(q) ||
          r.product?.sku?.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [report?.rows, searchTerm, categoryFilter]);

  const sortedWarehouses = useMemo(() => {
    const arr = [...warehousesList];
    const dir = whSort.dir === 'asc' ? 1 : -1;
    arr.sort((a, b) => {
      if (whSort.key === 'name') return a.name.localeCompare(b.name) * dir;
      if (whSort.key === 'uniqueProductCount') return ((a.uniqueProductCount || 0) - (b.uniqueProductCount || 0)) * dir;
      if (whSort.key === 'contributionPercent') return ((a.contributionPercent || 0) - (b.contributionPercent || 0)) * dir;
      return ((a.totalValue || 0) - (b.totalValue || 0)) * dir;
    });
    return arr;
  }, [warehousesList, whSort]);

  const sortedRows = useMemo(() => {
    const arr = [...filteredRows];
    const dir = prodSort.dir === 'asc' ? 1 : -1;
    arr.sort((a, b) => {
      if (prodSort.key === 'name') return (a.product?.name || '').localeCompare(b.product?.name || '') * dir;
      if (prodSort.key === 'sku') return (a.product?.sku || '').localeCompare(b.product?.sku || '') * dir;
      if (prodSort.key === 'totalQuantity') return ((a.totalQuantity || 0) - (b.totalQuantity || 0)) * dir;
      if (prodSort.key === 'avgUnitCost') return ((a.avgUnitCost || 0) - (b.avgUnitCost || 0)) * dir;
      return ((a.totalValue || 0) - (b.totalValue || 0)) * dir;
    });
    return arr;
  }, [filteredRows, prodSort]);

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const pagedRows = useMemo(
    () => sortedRows.slice((page - 1) * pageSize, page * pageSize),
    [sortedRows, page]
  );

  // Dynamic totals over filtered rows when search/category filters apply
  const activeSummary = useMemo(() => {
    if (!report?.summary) return null;
    if (!searchTerm.trim() && categoryFilter === 'ALL') return report.summary;

    const totalValue = Number(filteredRows.reduce((s, r) => s + (r.totalValue || 0), 0).toFixed(2));
    const unitMap = new Map();
    const prodSet = new Set();
    for (const r of filteredRows) {
      if (r.product?._id) prodSet.add(String(r.product._id));
      const u = r.unitOfMeasure || 'Units';
      unitMap.set(u, Number(((unitMap.get(u) || 0) + Number(r.totalQuantity || 0)).toFixed(4)));
    }
    return {
      ...report.summary,
      totalValue,
      uniqueProductCount: prodSet.size,
      byUnit: Array.from(unitMap.entries()).map(([unitOfMeasure, totalQuantity]) => ({
        unitOfMeasure,
        totalQuantity,
      })),
    };
  }, [report?.summary, filteredRows, searchTerm, categoryFilter]);

  const chartData = useMemo(() => {
    if (!report) return [];
    if (urlWarehouse) {
      return (report.categoryBreakdown || []).map((c) => ({
        name: c.category,
        value: c.totalValue,
        percent: c.percent,
      }));
    }
    return warehousesList
      .filter((w) => w.totalValue > 0)
      .map((w) => ({
        _id: w._id,
        name: w.name,
        code: w.code,
        value: w.totalValue,
        percent: w.contributionPercent,
      }));
  }, [report, urlWarehouse, warehousesList]);

  const toggleWhSort = (key) => {
    setWhSort((prev) =>
      prev.key === key ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'desc' }
    );
  };

  const toggleProdSort = (key) => {
    setProdSort((prev) =>
      prev.key === key ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'desc' }
    );
    setPage(1);
  };

  const handleExportExcel = () => {
    if (!report) return;
    const wb = XLSX.utils.book_new();

    const summaryRows = [
      { Metric: 'Company', Value: company?.name || 'KarkhanaFlow' },
      { Metric: 'Scope', Value: selectedWarehouse ? `${selectedWarehouse.name} (${selectedWarehouse.code})` : (isRestricted ? 'Accessible Warehouses' : 'All Warehouses') },
      { Metric: 'Valuation Method', Value: report.summary.valuationMethod || 'FIFO' },
      { Metric: 'Total Inventory Assets (INR)', Value: activeSummary?.totalValue || 0 },
      { Metric: 'Unique Products', Value: activeSummary?.uniqueProductCount || 0 },
      {
        Metric: 'Physical Quantities by Unit',
        Value: (activeSummary?.byUnit || []).map((u) => `${fmtQty(u.totalQuantity)} ${u.unitOfMeasure}`).join('; ') || '0',
      },
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Summary');

    if (!selectedWarehouse) {
      const whSheetRows = sortedWarehouses.map((w) => ({
        Warehouse: w.name,
        Code: w.code || '',
        Location: w.location || '',
        'Unique Products': w.uniqueProductCount,
        'Physical Quantities': (w.byUnit || []).map((u) => `${fmtQty(u.totalQuantity)} ${u.unitOfMeasure}`).join('; ') || '0',
        'Inventory Value (INR)': w.totalValue,
        'Contribution %': w.contributionPercent,
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(whSheetRows), 'Warehouse Valuation');
    }

    const prodSheetRows = sortedRows.map((r) => ({
      Product: r.product?.name || '',
      SKU: r.product?.sku || '',
      Category: r.product?.category || 'Uncategorized',
      Warehouse: r.warehouse?.name || '',
      'Physical Quantity': r.totalQuantity,
      Unit: r.unitOfMeasure,
      'Avg Remaining FIFO Unit Cost (INR)': r.avgUnitCost,
      'Total Value (INR)': r.totalValue,
      '% of Selection': r.percentageOfSelected,
      'Cost Status': r.hasMissingCost ? 'Missing Cost Review' : 'Verified',
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(prodSheetRows), 'Product Valuation');

    const suffix = selectedWarehouse?.code ? `-${selectedWarehouse.code}` : '-ALL';
    XLSX.writeFile(wb, `KarkhanaFlow-Valuation${suffix}.xlsx`);
    toast.success('Valuation Excel exported.');
  };

  const handleExportPdf = async () => {
    try {
      setExportingPdf(true);
      const params = new URLSearchParams();
      if (urlWarehouse) params.set('warehouse', urlWarehouse);
      const res = await api.get(`/inventory/valuation/pdf?${params.toString()}`, { responseType: 'blob' });
      const blob = new Blob([res.data], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const suffix = selectedWarehouse?.code ? `-${selectedWarehouse.code}` : '-ALL';
      a.download = `KarkhanaFlow-Valuation${suffix}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('Valuation PDF downloaded.');
    } catch (err) {
      toast.error(parseApiError(err, { fallback: 'Failed to export valuation PDF.' }).message);
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 bg-brand-50 text-brand-600 border border-brand-200 rounded-2xl">
              <DollarSign size={22} />
            </div>
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-espresso-900 tracking-tight">
                Inventory Valuation
              </h1>
              <p className="text-xs sm:text-sm text-espresso-500 mt-0.5">
                Monitor inventory value and stock quantities across your warehouses using FIFO costing.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Searchable Warehouse Dropdown */}
          <div className="relative" ref={whPickerRef}>
            <button
              type="button"
              onClick={() => setWhDropdownOpen((o) => !o)}
              aria-expanded={whDropdownOpen}
              aria-label="Filter by warehouse"
              className="flex items-center justify-between gap-2.5 min-w-[230px] px-3.5 py-2 bg-[#FFFDF9] border border-espresso-200 rounded-xl text-xs font-bold text-espresso-900 shadow-2xs hover:border-brand-400 transition-colors"
            >
              <span className="flex items-center gap-2 truncate">
                <Building2 size={14} className="text-brand-600 shrink-0" />
                <span className="truncate">
                  {selectedWarehouse
                    ? `${selectedWarehouse.name}${selectedWarehouse.code ? ` (${selectedWarehouse.code})` : ''}`
                    : isRestricted
                    ? 'All Accessible Warehouses'
                    : 'All Warehouses'}
                </span>
              </span>
              <ChevronDown size={14} className="text-espresso-400 shrink-0" />
            </button>

            {whDropdownOpen && (
              <div className="absolute right-0 mt-1.5 w-80 bg-[#FFFDF9] rounded-2xl shadow-editorial-lg border border-espresso-200 p-2 z-40">
                <div className="relative mb-1.5">
                  <Search size={13} className="absolute left-2.5 top-2.5 text-espresso-400" />
                  <input
                    type="text"
                    value={whSearch}
                    onChange={(e) => setWhSearch(e.target.value)}
                    placeholder="Search warehouse name, code, city..."
                    className="w-full pl-8 pr-7 py-1.5 text-xs bg-espresso-50 border border-espresso-200 rounded-xl focus:outline-none focus:border-brand-600"
                    autoFocus
                  />
                  {whSearch && (
                    <button
                      type="button"
                      onClick={() => setWhSearch('')}
                      className="absolute right-2 top-2 text-espresso-400 hover:text-espresso-700"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>

                <div className="max-h-64 overflow-y-auto divide-y divide-espresso-100/70">
                  <button
                    type="button"
                    onClick={() => handleSelectWarehouse('')}
                    className={`w-full text-left px-3 py-2 rounded-xl text-xs transition-colors flex items-center justify-between ${
                      !urlWarehouse
                        ? 'bg-brand-50 text-brand-700 font-bold'
                        : 'hover:bg-espresso-50 text-espresso-800 font-semibold'
                    }`}
                  >
                    <span>{isRestricted ? 'All Accessible Warehouses' : 'All Warehouses'}</span>
                    <span className="font-mono text-[11px]">{fmtCurrency(report?.summary?.authorizedTotalValue || 0)}</span>
                  </button>

                  {filteredWarehouseChoices.map((w) => (
                    <button
                      key={w._id}
                      type="button"
                      onClick={() => handleSelectWarehouse(w._id)}
                      className={`w-full text-left px-3 py-2 rounded-xl text-xs transition-colors mt-0.5 ${
                        String(urlWarehouse) === String(w._id)
                          ? 'bg-brand-50 text-brand-700 font-bold'
                          : 'hover:bg-espresso-50 text-espresso-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold truncate">{w.name}</span>
                        <span className="font-mono text-[11px] shrink-0">{fmtCurrency(w.totalValue)}</span>
                      </div>
                      <div className="text-[10px] text-espresso-500 flex items-center gap-2 mt-0.5">
                        {w.code && <span className="font-mono">{w.code}</span>}
                        {w.location && <span className="truncate">• {w.location}</span>}
                      </div>
                    </button>
                  ))}

                  {filteredWarehouseChoices.length === 0 && (
                    <p className="text-center text-[11px] text-espresso-400 py-4">No matching warehouses.</p>
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={fetchValuation}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#FFFDF9] border border-espresso-200 hover:bg-espresso-50 text-espresso-800 rounded-xl text-xs font-bold transition-colors disabled:opacity-50"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>

          {canExportValuation && (
            <>
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={!report || loading}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#FFFDF9] border border-espresso-200 hover:bg-espresso-50 text-espresso-800 rounded-xl text-xs font-bold transition-colors disabled:opacity-50"
              >
                <FileSpreadsheet size={14} className="text-emerald-600" /> Export Excel
              </button>

              <button
                type="button"
                onClick={handleExportPdf}
                disabled={!report || loading || exportingPdf}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-brand-600 hover:bg-brand-700 text-cream rounded-xl text-xs font-bold shadow-terracotta transition-colors disabled:opacity-50"
              >
                <Download size={14} /> {exportingPdf ? 'Preparing PDF...' : 'Export PDF'}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Selected Warehouse Banner */}
      {selectedWarehouse && !error && (
        <div className="bg-espresso-900 text-cream rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-white/10">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-extrabold uppercase tracking-widest text-brand-300 bg-brand-500/20 border border-brand-400/30 px-2 py-0.5 rounded-full">
                Selected Warehouse
              </span>
              {selectedWarehouse.code && (
                <span className="font-mono text-xs bg-white/10 px-2 py-0.5 rounded">{selectedWarehouse.code}</span>
              )}
            </div>
            <h2 className="text-lg sm:text-xl font-extrabold mt-1">{selectedWarehouse.name}</h2>
            {selectedWarehouse.location && (
              <p className="text-xs text-cream/70 mt-0.5">{selectedWarehouse.location}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-6">
            <div>
              <span className="text-[10px] uppercase tracking-wider text-cream/60 block">
                {isRestricted ? 'Accessible Portfolio Total' : 'Company Portfolio Total'}
              </span>
              <span className="text-sm font-bold font-mono text-cream">
                {fmtCurrency(report?.summary?.authorizedTotalValue || 0)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => handleSelectWarehouse('')}
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-cream transition-colors"
            >
              View {isRestricted ? 'All Accessible' : 'All Warehouses'}
            </button>
          </div>
        </div>
      )}

      {/* Error Recovery */}
      {error && (
        <LoadErrorState
          title="Could not load inventory valuation"
          message={typeof error === 'string' ? error : error.message}
          requestId={error.requestId}
          onRetry={urlWarehouse ? () => handleSelectWarehouse('') : fetchValuation}
          retryLabel={urlWarehouse ? 'Reset to All Accessible Warehouses' : 'Retry'}
        />
      )}

      {loading ? (
        <div className="space-y-4 animate-pulse">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="h-28 rounded-2xl bg-espresso-200/60" />
            ))}
          </div>
          <div className="h-80 rounded-3xl bg-espresso-200/50" />
        </div>
      ) : !error && report && activeSummary && (
        <>
          {/* Missing Cost Alert */}
          {report.summary.missingCostRowCount > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 flex items-center gap-2.5 text-xs text-amber-900">
              <AlertTriangle size={16} className="text-amber-600 shrink-0" />
              <span>
                <strong>{report.summary.missingCostRowCount} inventory balance(s)</strong> were received without a unit cost and need cost review before treating their ₹0.00 value as finalized.
              </span>
            </div>
          )}

          {/* 4 Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-gradient-to-br from-espresso-950 via-espresso-900 to-[#3D1D14] rounded-2xl p-5 text-cream shadow-editorial-lg border border-white/10">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-brand-300">
                  {selectedWarehouse ? 'Warehouse Inventory Assets' : 'Total Inventory Assets'}
                </span>
                <DollarSign size={18} className="text-brand-300" />
              </div>
              <p className="text-2xl sm:text-3xl font-extrabold mt-2 font-mono tabular-nums">
                {fmtCurrency(activeSummary.totalValue)}
              </p>
              <p className="text-[11px] text-cream/65 mt-1">
                {report.summary.valuationMethod} costing across remaining layers
              </p>
            </div>

            <div className="bg-[#FFFDF9] border border-espresso-200 rounded-2xl p-5 shadow-editorial">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-espresso-500">
                  Valued Physical Units
                </span>
                <Layers size={18} className="text-brand-600" />
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {activeSummary.byUnit.length === 0 ? (
                  <p className="text-2xl font-extrabold text-espresso-900">0</p>
                ) : (
                  activeSummary.byUnit.slice(0, 4).map((u) => (
                    <span
                      key={u.unitOfMeasure}
                      className="inline-flex items-baseline gap-1 px-2.5 py-1 rounded-xl bg-espresso-50 border border-espresso-200 text-xs font-extrabold text-espresso-900 font-mono"
                    >
                      {fmtQty(u.totalQuantity)} <span className="text-[10px] font-sans text-espresso-500">{u.unitOfMeasure}</span>
                    </span>
                  ))
                )}
              </div>
              {activeSummary.byUnit.length > 4 && (
                <p className="text-[10px] text-espresso-400 mt-1.5">
                  +{activeSummary.byUnit.length - 4} more unit groups
                </p>
              )}
              <p className="text-[11px] text-espresso-400 mt-1">Grouped strictly by compatible UoM</p>
            </div>

            <div className="bg-[#FFFDF9] border border-espresso-200 rounded-2xl p-5 shadow-editorial">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-espresso-500">
                  Unique Products
                </span>
                <Package size={18} className="text-brand-600" />
              </div>
              <p className="text-2xl sm:text-3xl font-extrabold text-espresso-900 mt-2 font-mono tabular-nums">
                {activeSummary.uniqueProductCount}
              </p>
              <p className="text-[11px] text-espresso-400 mt-1">
                Distinct SKUs across {sortedRows.length} product-warehouse position{sortedRows.length === 1 ? '' : 's'}
              </p>
            </div>

            <div className="bg-[#FFFDF9] border border-espresso-200 rounded-2xl p-5 shadow-editorial">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-espresso-500">
                  {selectedWarehouse
                    ? 'Inventory Contribution'
                    : isRestricted
                    ? 'Accessible Warehouses'
                    : 'Total Warehouses'}
                </span>
                <Building2 size={18} className="text-brand-600" />
              </div>
              <p className="text-2xl sm:text-3xl font-extrabold text-espresso-900 mt-2 font-mono tabular-nums">
                {selectedWarehouse
                  ? `${report.summary.contributionPercent.toFixed(1)}%`
                  : report.summary.totalAccessibleWarehouses}
              </p>
              <p className="text-[11px] text-espresso-400 mt-1">
                {selectedWarehouse
                  ? `Share of ${fmtCurrency(report.summary.authorizedTotalValue)}`
                  : isRestricted
                  ? 'Warehouses you are authorized to access'
                  : 'Active facilities including empty locations'}
              </p>
            </div>
          </div>

          {/* Distribution Chart + Legend */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-[#FFFDF9] rounded-3xl border border-espresso-200 shadow-editorial p-6 flex flex-col justify-between">
              <div>
                <h2 className="text-base font-extrabold text-espresso-900">
                  {selectedWarehouse ? 'Category-Wise Asset Distribution' : 'Warehouse Asset Distribution'}
                </h2>
                <p className="text-xs text-espresso-500 mt-0.5">
                  {selectedWarehouse
                    ? `Inventory value mix inside ${selectedWarehouse.name}`
                    : 'Click a slice or row to drill down into a specific warehouse'}
                </p>
              </div>

              {chartData.length > 0 ? (
                <div className="h-64 mt-3">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={chartData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={56}
                        outerRadius={88}
                        paddingAngle={2}
                        isAnimationActive={false}
                        onClick={(entry) => {
                          if (!selectedWarehouse && entry?._id) {
                            handleSelectWarehouse(entry._id);
                          }
                        }}
                        style={{ cursor: !selectedWarehouse ? 'pointer' : 'default' }}
                      >
                        {chartData.map((entry, idx) => (
                          <Cell key={entry.name} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(value, name, props) => [
                          `${fmtCurrency(value)} (${props?.payload?.percent ?? 0}%)`,
                          name,
                        ]}
                        contentStyle={{
                          backgroundColor: '#282320',
                          borderColor: '#453B35',
                          borderRadius: '12px',
                          color: '#FFF2E6',
                          fontSize: '12px',
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="h-56 flex items-center justify-center text-xs text-espresso-400">
                  No positive inventory value recorded in this selection.
                </div>
              )}

              {chartData.length > 0 && (
                <div className="mt-3 pt-3 border-t border-espresso-100 space-y-1.5">
                  {chartData.map((entry, idx) => (
                    <div
                      key={entry.name}
                      onClick={() => !selectedWarehouse && entry._id && handleSelectWarehouse(entry._id)}
                      className={`flex items-center justify-between text-xs py-1 px-2 rounded-lg ${
                        !selectedWarehouse ? 'hover:bg-espresso-50 cursor-pointer' : ''
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                        />
                        <span className="font-semibold text-espresso-800 truncate">{entry.name}</span>
                      </div>
                      <div className="font-mono text-espresso-700 shrink-0 ml-2">
                        {fmtCurrency(entry.value)} <span className="text-espresso-400">({entry.percent}%)</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Warehouse Comparison Table (All Warehouses view) or Category Bar Chart (Single Warehouse view) */}
            <div className="lg:col-span-7 bg-[#FFFDF9] rounded-3xl border border-espresso-200 shadow-editorial p-6 flex flex-col">
              {!selectedWarehouse ? (
                <>
                  <div className="flex items-center justify-between mb-4">
                    <div>
                      <h2 className="text-base font-extrabold text-espresso-900">Warehouse Comparison</h2>
                      <p className="text-xs text-espresso-500 mt-0.5">
                        Click any warehouse to open its individual valuation breakdown
                      </p>
                    </div>
                  </div>
                  <div className="overflow-x-auto flex-1">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-espresso-50/80 border-b border-espresso-200 text-espresso-500 uppercase text-[10px] font-extrabold">
                        <tr>
                          <th className="px-3 py-2.5">
                            <button type="button" onClick={() => toggleWhSort('name')} className="inline-flex items-center gap-1 hover:text-espresso-900">
                              Warehouse <ArrowUpDown size={11} />
                            </button>
                          </th>
                          <th className="px-3 py-2.5">Location</th>
                          <th className="px-3 py-2.5 text-right">
                            <button type="button" onClick={() => toggleWhSort('uniqueProductCount')} className="inline-flex items-center gap-1 hover:text-espresso-900">
                              SKUs <ArrowUpDown size={11} />
                            </button>
                          </th>
                          <th className="px-3 py-2.5">Physical Qty</th>
                          <th className="px-3 py-2.5 text-right">
                            <button type="button" onClick={() => toggleWhSort('totalValue')} className="inline-flex items-center gap-1 hover:text-espresso-900">
                              Value <ArrowUpDown size={11} />
                            </button>
                          </th>
                          <th className="px-3 py-2.5 text-right">
                            <button type="button" onClick={() => toggleWhSort('contributionPercent')} className="inline-flex items-center gap-1 hover:text-espresso-900">
                              Share <ArrowUpDown size={11} />
                            </button>
                          </th>
                          <th className="px-3 py-2.5 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-espresso-100/70">
                        {sortedWarehouses.map((wh) => (
                          <tr
                            key={wh._id}
                            onClick={() => handleSelectWarehouse(wh._id)}
                            className="hover:bg-brand-50/40 cursor-pointer transition-colors"
                          >
                            <td className="px-3 py-3">
                              <div className="font-bold text-espresso-900">{wh.name}</div>
                              <div className="text-[10px] font-mono text-espresso-400">{wh.code || '—'}</div>
                            </td>
                            <td className="px-3 py-3 text-espresso-600 max-w-[140px] truncate">{wh.location || '—'}</td>
                            <td className="px-3 py-3 text-right font-mono font-bold text-espresso-900">
                              {wh.uniqueProductCount}
                            </td>
                            <td className="px-3 py-3">
                              {wh.byUnit.length === 0 ? (
                                <span className="text-espresso-400">0</span>
                              ) : (
                                <div className="flex flex-wrap gap-1">
                                  {wh.byUnit.map((u) => (
                                    <span key={u.unitOfMeasure} className="text-[10px] font-mono bg-espresso-100 text-espresso-800 px-1.5 py-0.5 rounded">
                                      {fmtQty(u.totalQuantity)} {u.unitOfMeasure}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-3 text-right font-mono font-extrabold text-emerald-700">
                              {fmtCurrency(wh.totalValue)}
                            </td>
                            <td className="px-3 py-3 text-right font-mono font-semibold text-espresso-700">
                              {wh.contributionPercent.toFixed(1)}%
                            </td>
                            <td className="px-3 py-3 text-right">
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-brand-600">
                                View <ChevronRight size={13} />
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="bg-espresso-50 border-t-2 border-espresso-200 font-extrabold text-espresso-900">
                        <tr>
                          <td className="px-3 py-2.5" colSpan={2}>
                            Total ({sortedWarehouses.length} {isRestricted ? 'Accessible' : 'Authorized'} Warehouses)
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono">{report.summary.uniqueProductCount}</td>
                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap gap-1">
                              {report.summary.byUnit.map((u) => (
                                <span key={u.unitOfMeasure} className="text-[10px] font-mono bg-white border border-espresso-200 px-1.5 py-0.5 rounded">
                                  {fmtQty(u.totalQuantity)} {u.unitOfMeasure}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-emerald-800">
                            {fmtCurrency(report.summary.authorizedTotalValue)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono">
                            {report.summary.authorizedTotalValue > 0 ? '100.0%' : '0.0%'}
                          </td>
                          <td />
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </>
              ) : (
                <>
                  <div className="mb-4">
                    <h2 className="text-base font-extrabold text-espresso-900">Category Valuation Comparison</h2>
                    <p className="text-xs text-espresso-500 mt-0.5">
                      Actual FIFO valuation grouped by product category in {selectedWarehouse.name}
                    </p>
                  </div>
                  {(report.categoryBreakdown || []).length > 0 ? (
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={report.categoryBreakdown}
                          layout="vertical"
                          margin={{ top: 5, right: 24, left: 10, bottom: 5 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#EFE8DF" />
                          <XAxis type="number" fontSize={11} stroke="#7E6F63" tickFormatter={(v) => `₹${v.toLocaleString('en-IN')}`} />
                          <YAxis type="category" dataKey="category" width={110} fontSize={11} stroke="#282320" />
                          <Tooltip
                            formatter={(val) => [fmtCurrency(val), 'Valuation']}
                            contentStyle={{ backgroundColor: '#282320', borderColor: '#453B35', borderRadius: '12px', color: '#FFF2E6', fontSize: '12px' }}
                          />
                          <Bar dataKey="totalValue" fill="#DE4C27" radius={[0, 8, 8, 0]} maxBarSize={28} isAnimationActive={false} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <div className="flex-1 flex items-center justify-center text-xs text-espresso-400">
                      This warehouse currently holds zero valued inventory.
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Product-Wise Valuation Table */}
          <div className="bg-[#FFFDF9] rounded-3xl border border-espresso-200 shadow-editorial overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-espresso-100 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-espresso-50/60">
              <div>
                <h2 className="text-base font-extrabold text-espresso-900">Product-Wise FIFO Valuation</h2>
                <p className="text-xs text-espresso-500">
                  {sortedRows.length} valued line item{sortedRows.length === 1 ? '' : 's'} — click View Details to inspect remaining FIFO cost layers
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative w-full sm:w-64">
                  <Search size={14} className="absolute left-3 top-2.5 text-espresso-400" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => { setSearchTerm(e.target.value); setPage(1); }}
                    placeholder="Search product name or SKU..."
                    className="w-full pl-8 pr-7 py-2 text-xs bg-white border border-espresso-200 rounded-xl focus:outline-none focus:border-brand-600"
                  />
                  {searchTerm && (
                    <button
                      type="button"
                      onClick={() => { setSearchTerm(''); setPage(1); }}
                      className="absolute right-2.5 top-2.5 text-espresso-400 hover:text-espresso-700"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <Filter size={13} className="text-espresso-400" />
                  <select
                    value={categoryFilter}
                    onChange={(e) => { setCategoryFilter(e.target.value); setPage(1); }}
                    className="px-3 py-2 text-xs font-bold bg-white border border-espresso-200 rounded-xl focus:outline-none focus:border-brand-600"
                  >
                    <option value="ALL">All Categories</option>
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                </div>

                {(searchTerm || categoryFilter !== 'ALL' || urlWarehouse) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchTerm('');
                      setCategoryFilter('ALL');
                      handleSelectWarehouse('');
                    }}
                    className="px-3 py-2 text-xs font-bold text-brand-700 bg-brand-50 hover:bg-brand-100 rounded-xl transition-colors"
                  >
                    Reset Filters
                  </button>
                )}
              </div>
            </div>

            {pagedRows.length === 0 ? (
              <div className="p-12 text-center text-xs text-espresso-500">
                No product cost layers match the current filters.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-espresso-50/80 border-b border-espresso-200 text-espresso-500 uppercase text-[10px] font-extrabold">
                    <tr>
                      <th className="px-4 py-3">
                        <button type="button" onClick={() => toggleProdSort('name')} className="inline-flex items-center gap-1 hover:text-espresso-900">
                          Product <ArrowUpDown size={11} />
                        </button>
                      </th>
                      <th className="px-4 py-3">
                        <button type="button" onClick={() => toggleProdSort('sku')} className="inline-flex items-center gap-1 hover:text-espresso-900">
                          SKU <ArrowUpDown size={11} />
                        </button>
                      </th>
                      <th className="px-4 py-3">Category</th>
                      <th className="px-4 py-3">Warehouse</th>
                      <th className="px-4 py-3 text-right">
                        <button type="button" onClick={() => toggleProdSort('totalQuantity')} className="inline-flex items-center gap-1 hover:text-espresso-900">
                          Qty <ArrowUpDown size={11} />
                        </button>
                      </th>
                      <th className="px-4 py-3">Unit</th>
                      <th className="px-4 py-3 text-right">
                        <button type="button" onClick={() => toggleProdSort('avgUnitCost')} className="inline-flex items-center gap-1 hover:text-espresso-900">
                          Avg FIFO Cost <ArrowUpDown size={11} />
                        </button>
                      </th>
                      <th className="px-4 py-3 text-right">
                        <button type="button" onClick={() => toggleProdSort('totalValue')} className="inline-flex items-center gap-1 hover:text-espresso-900">
                          Total Value <ArrowUpDown size={11} />
                        </button>
                      </th>
                      <th className="px-4 py-3 text-right">% Share</th>
                      <th className="px-4 py-3 text-right">Layers</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-espresso-100/70">
                    {pagedRows.map((row) => (
                      <tr key={`${row.product?._id}-${row.warehouse?._id}`} className="hover:bg-espresso-50/60">
                        <td className="px-4 py-3">
                          <div className="font-bold text-espresso-900">{row.product?.name}</div>
                          {row.hasMissingCost && (
                            <span className="inline-flex items-center gap-1 mt-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                              <AlertTriangle size={10} /> Missing cost
                            </span>
                          )}
                          {!row.hasMissingCost && row.totalValue === 0 && (
                            <span className="inline-flex items-center gap-1 mt-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                              <CheckCircle2 size={10} /> Verified ₹0 cost
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-espresso-600">{row.product?.sku}</td>
                        <td className="px-4 py-3 text-espresso-600">{row.product?.category || 'Uncategorized'}</td>
                        <td className="px-4 py-3">
                          <span className="font-semibold text-espresso-800">{row.warehouse?.name}</span>
                          {row.warehouse?.code && (
                            <span className="ml-1.5 text-[10px] font-mono text-espresso-400">({row.warehouse.code})</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-espresso-900">
                          {fmtQty(row.totalQuantity)}
                        </td>
                        <td className="px-4 py-3 text-espresso-600">{row.unitOfMeasure}</td>
                        <td className="px-4 py-3 text-right font-mono text-espresso-700">
                          ₹{Number(row.avgUnitCost || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-extrabold text-emerald-700">
                          {fmtCurrency(row.totalValue)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-espresso-600">
                          {Number(row.percentageOfSelected || 0).toFixed(1)}%
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setInspectRow(row)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-brand-50 hover:bg-brand-100 text-brand-700 font-bold text-[11px] transition-colors"
                          >
                            <Eye size={12} /> {row.layerCount}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="px-5 py-3 border-t border-espresso-100 bg-espresso-50/40 flex items-center justify-between text-xs">
                <span className="text-espresso-500">
                  Page <strong>{page}</strong> of <strong>{totalPages}</strong> ({sortedRows.length} items)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1 rounded-lg border border-espresso-200 bg-white font-semibold disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="px-3 py-1 rounded-lg border border-espresso-200 bg-white font-semibold disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* FIFO Cost Layers Drawer */}
      {inspectRow && (
        <div className="fixed inset-0 z-50 flex justify-end bg-espresso-950/60 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-[#FFFDF9] h-full shadow-editorial-lg border-l border-espresso-200 flex flex-col">
            <div className="p-5 border-b border-espresso-200 flex items-start justify-between gap-3">
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-widest text-brand-600">
                  Remaining FIFO Cost Layers
                </span>
                <h3 className="text-lg font-extrabold text-espresso-900 mt-0.5">{inspectRow.product?.name}</h3>
                <p className="text-xs text-espresso-500">
                  SKU: <span className="font-mono">{inspectRow.product?.sku}</span> • {inspectRow.warehouse?.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectRow(null)}
                aria-label="Close cost layer drawer"
                className="p-2 rounded-xl text-espresso-500 hover:bg-espresso-100"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 flex-1 overflow-y-auto space-y-4">
              <div className="grid grid-cols-3 gap-3 bg-espresso-50 border border-espresso-200 rounded-2xl p-3.5 text-xs">
                <div>
                  <span className="text-espresso-500 block">Total Qty</span>
                  <strong className="font-mono text-sm text-espresso-900">
                    {fmtQty(inspectRow.totalQuantity)} {inspectRow.unitOfMeasure}
                  </strong>
                </div>
                <div>
                  <span className="text-espresso-500 block">Weighted Avg Cost</span>
                  <strong className="font-mono text-sm text-espresso-900">
                    ₹{Number(inspectRow.avgUnitCost || 0).toFixed(2)}
                  </strong>
                </div>
                <div>
                  <span className="text-espresso-500 block">Total Value</span>
                  <strong className="font-mono text-sm text-emerald-700">
                    {fmtCurrency(inspectRow.totalValue)}
                  </strong>
                </div>
              </div>

              <div className="space-y-2.5">
                {inspectRow.layers.map((layer, idx) => (
                  <div
                    key={layer._id || idx}
                    className="p-3.5 rounded-2xl border border-espresso-200 bg-white space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-espresso-900">Layer {idx + 1}</span>
                      <span className="text-[11px] font-mono text-espresso-500">
                        Received {new Date(layer.receivedAt).toLocaleDateString('en-IN')}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-1 border-t border-espresso-100">
                      <div>
                        <span className="text-[10px] text-espresso-400 block">Remaining Qty</span>
                        <strong className="font-mono text-espresso-900">{fmtQty(layer.remainingQuantity)}</strong>
                      </div>
                      <div>
                        <span className="text-[10px] text-espresso-400 block">Unit Cost</span>
                        <strong className="font-mono text-espresso-900">₹{Number(layer.unitCost || 0).toFixed(2)}</strong>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] text-espresso-400 block">Layer Value</span>
                        <strong className="font-mono text-emerald-700">{fmtCurrency(layer.layerValue)}</strong>
                      </div>
                    </div>
                    {layer.costMissing && (
                      <div className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1 flex items-center gap-1">
                        <Info size={11} /> No receipt unit cost was recorded on this batch.
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default InventoryValuation;
