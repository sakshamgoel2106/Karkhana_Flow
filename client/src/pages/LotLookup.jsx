import React, { useState, useEffect } from 'react';
import {
  Search,
  Layers,
  MapPin,
  Package,
  Calendar,
  Clock,
  ArrowDownToLine,
  ArrowRightLeft,
  ArrowUpFromLine,
  RotateCcw,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  X,
} from 'lucide-react';
import api from '../lib/api';

const ACTION_META = {
  RECEIVED: { label: 'Received into Stock', icon: ArrowDownToLine, color: 'text-emerald-600 bg-emerald-50 border-emerald-200' },
  TRANSFERRED_OUT: { label: 'Transferred Out', icon: ArrowRightLeft, color: 'text-purple-600 bg-purple-50 border-purple-200' },
  TRANSFERRED_IN: { label: 'Transferred In (Lot Preserved)', icon: ArrowRightLeft, color: 'text-indigo-600 bg-indigo-50 border-indigo-200' },
  DELIVERED: { label: 'Dispatched / Delivered', icon: ArrowUpFromLine, color: 'text-blue-600 bg-blue-50 border-blue-200' },
  RETURNED_SELLABLE: { label: 'Customer Return (Sellable Stock)', icon: RotateCcw, color: 'text-emerald-600 bg-emerald-50 border-emerald-200' },
  RETURNED_INSPECTION: { label: 'Customer Return (Held for Inspection)', icon: ShieldAlert, color: 'text-amber-600 bg-amber-50 border-amber-200' },
};

const isExpired = (expiryDate) => {
  if (!expiryDate) return false;
  const now = new Date();
  const startOfToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return new Date(expiryDate).getTime() < startOfToday;
};

const formatDate = (d) => (d ? new Date(d).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' }) : 'No Expiry');

const LotLookup = () => {
  const [search, setSearch] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('');
  const [includeZero, setIncludeZero] = useState(true);
  const [warehouses, setWarehouses] = useState([]);
  const [lots, setLots] = useState([]);
  const [selectedLot, setSelectedLot] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    api.get('/warehouses').then((res) => setWarehouses(res.data || [])).catch(() => {});
  }, []);

  const fetchLots = async (overrideSearch = search) => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (overrideSearch.trim()) params.append('search', overrideSearch.trim());
      if (warehouseFilter) params.append('warehouse', warehouseFilter);
      if (includeZero) params.append('includeZero', 'true');
      const res = await api.get(`/inventory/lots?${params.toString()}`);
      const list = res.data || [];
      setLots(list);
      setError(null);
      if (selectedLot) {
        const refreshed = list.find((l) => l._id === selectedLot._id);
        setSelectedLot(refreshed || list[0] || null);
      } else {
        setSelectedLot(list[0] || null);
      }
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to load stock lots');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => {
      fetchLots(search);
    }, 250);
    return () => clearTimeout(t);
  }, [search, warehouseFilter, includeZero]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-brand-50 text-brand-600 border border-brand-200 rounded-2xl">
            <Layers size={24} />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-espresso-900 tracking-tight">
              Lots & Expiry Traceability (FEFO)
            </h1>
            <p className="text-xs sm:text-sm text-espresso-500 mt-0.5">
              Track supplier lot numbers, expiry dates, and cross-warehouse balances. Earliest eligible expiry (FEFO) picks stay separate from FIFO cost valuation.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => fetchLots(search)}
          disabled={loading}
          className="p-2 px-3 bg-[#FFFDF9] hover:bg-espresso-100 border border-espresso-200 text-espresso-700 rounded-xl text-xs font-bold flex items-center gap-1.5 self-start shadow-2xs"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      {/* Filter Bar */}
      <div className="bg-[#FFFDF9] p-4 rounded-3xl shadow-editorial border border-espresso-200 flex flex-col md:flex-row items-center gap-3">
        <div className="relative flex-1 w-full">
          <Search size={16} className="absolute left-3.5 top-2.5 text-espresso-400" />
          <input
            type="text"
            placeholder="Search by supplier lot number..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-8 py-2 text-xs sm:text-sm bg-espresso-50/70 border border-espresso-200 rounded-2xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-100 focus:border-brand-600 font-mono text-espresso-900"
          />
          {search && (
            <button type="button" onClick={() => setSearch('')} className="absolute right-3 top-2.5 text-espresso-400 hover:text-espresso-700">
              <X size={14} />
            </button>
          )}
        </div>

        <select
          value={warehouseFilter}
          onChange={(e) => setWarehouseFilter(e.target.value)}
          className="w-full md:w-64 py-2 px-3 text-xs font-bold bg-espresso-50/70 border border-espresso-200 rounded-2xl text-espresso-800 focus:outline-none focus:border-brand-600"
        >
          <option value="">All Permitted Warehouses</option>
          {warehouses.map((w) => (
            <option key={w._id} value={w._id}>
              {w.name} ({w.code})
            </option>
          ))}
        </select>

        <label className="inline-flex items-center gap-2 text-xs font-semibold text-espresso-700 cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={includeZero}
            onChange={(e) => setIncludeZero(e.target.checked)}
            className="rounded border-espresso-300 accent-brand-600"
          />
          Show Dispatched (0 qty) Lots
        </label>
      </div>

      {error && (
        <div className="bg-red-50 text-red-700 p-4 rounded-2xl border border-red-200 text-xs font-bold">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-[#FFFDF9] rounded-3xl shadow-editorial border border-espresso-200 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-espresso-100 bg-espresso-50/80 text-xs font-bold text-espresso-600">
            Lots Ordered by FEFO Expiry ({lots.length})
          </div>
          {loading ? (
            <div className="p-8 text-center text-xs text-espresso-400">Loading lots...</div>
          ) : lots.length === 0 ? (
            <div className="p-10 text-center text-xs text-espresso-400">No lots match the current filter.</div>
          ) : (
            <div className="divide-y divide-espresso-100 max-h-[540px] overflow-y-auto">
              {lots.map((lot) => {
                const expired = isExpired(lot.expiryDate);
                const selected = selectedLot?._id === lot._id;
                return (
                  <button
                    key={lot._id}
                    type="button"
                    onClick={() => setSelectedLot(lot)}
                    className={`w-full text-left px-5 py-3.5 transition-colors flex items-start justify-between gap-3 ${
                      selected ? 'bg-brand-50/80' : 'hover:bg-espresso-50'
                    }`}
                  >
                    <div>
                      <div className="font-mono font-extrabold text-sm text-slate-900">{lot.lotNumber}</div>
                      <div className="text-xs font-semibold text-slate-600 mt-0.5">
                        {lot.product?.name} ({lot.product?.sku})
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-2 flex-wrap">
                        <span className="inline-flex items-center gap-1"><MapPin size={11} /> {lot.warehouse?.name}</span>
                        <span className="inline-flex items-center gap-1"><Calendar size={11} /> Exp: {formatDate(lot.expiryDate)}</span>
                      </div>
                    </div>

                    <div className="text-right space-y-1 shrink-0">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border inline-block ${
                        expired
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : lot.quantity > 0
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-slate-100 text-slate-600 border-slate-200'
                      }`}>
                        {expired ? 'Expired' : lot.quantity > 0 ? `${lot.quantity} sellable` : 'Dispatched (0)'}
                      </span>
                      {lot.inspectionQuantity > 0 && (
                        <div className="text-[10px] font-bold text-amber-700">+{lot.inspectionQuantity} inspection</div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-7 bg-[#FFFDF9] rounded-3xl shadow-editorial border border-espresso-200 p-6">
          {!selectedLot ? (
            <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-espresso-400 text-xs">
              <Layers size={36} className="mb-2 opacity-40" />
              Select a lot on the left to inspect expiry status and warehouse history.
            </div>
          ) : (
            <div className="space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-espresso-100">
                <div>
                  <span className="text-[11px] uppercase tracking-wider font-bold text-espresso-400">Supplier Lot Identity</span>
                  <h2 className="text-2xl font-black font-mono text-espresso-900 mt-0.5">{selectedLot.lotNumber}</h2>
                  <div className="flex items-center gap-2 text-xs text-espresso-600 mt-1">
                    <Package size={14} className="text-brand-600" />
                    <span className="font-bold">{selectedLot.product?.name}</span>
                    <span className="font-mono bg-espresso-100 px-1.5 py-0.5 rounded text-[11px]">{selectedLot.product?.sku}</span>
                  </div>
                </div>

                <div className="text-right space-y-1 text-xs">
                  {isExpired(selectedLot.expiryDate) ? (
                    <span className="px-3 py-1 rounded-full font-extrabold bg-rose-50 text-rose-700 border border-rose-200 inline-flex items-center gap-1">
                      <AlertTriangle size={13} /> Expired ({formatDate(selectedLot.expiryDate)})
                    </span>
                  ) : (
                    <span className="px-3 py-1 rounded-full font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1">
                      <CheckCircle2 size={13} /> Expiry: {formatDate(selectedLot.expiryDate)}
                    </span>
                  )}
                  <div className="font-semibold text-slate-600">
                    {selectedLot.warehouse?.name} • Sellable: <b>{selectedLot.quantity}</b>
                    {selectedLot.inspectionQuantity > 0 ? ` • Inspection: ${selectedLot.inspectionQuantity}` : ''}
                  </div>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-3 flex items-center gap-1.5">
                  <Clock size={13} /> Lot Movement History ({selectedLot.history?.length || 0})
                </h3>
                <div className="space-y-2.5">
                  {(selectedLot.history || []).map((ev, idx) => {
                    const meta = ACTION_META[ev.action] || {
                      label: ev.action || ev.operationType,
                      icon: Clock,
                      color: 'text-slate-700 bg-slate-50 border-slate-200',
                    };
                    const EvIcon = meta.icon;
                    return (
                      <div key={idx} className="p-3 rounded-2xl border border-slate-200/80 bg-slate-50/60 flex items-start justify-between gap-3 text-xs">
                        <div className="flex items-start gap-3">
                          <div className={`p-2 rounded-xl border ${meta.color}`}>
                            <EvIcon size={14} />
                          </div>
                          <div>
                            <div className="font-extrabold text-slate-900">
                              {meta.label} <span className="font-mono text-indigo-700">(Qty: {ev.quantity})</span>
                            </div>
                            <div className="text-[11px] text-slate-600 mt-0.5 space-x-1">
                              {ev.fromWarehouse && <span>From <b>{ev.fromWarehouse.name || ev.fromWarehouse}</b></span>}
                              {ev.fromWarehouse && ev.toWarehouse && <span>→</span>}
                              {ev.toWarehouse && <span>To <b>{ev.toWarehouse.name || ev.toWarehouse}</b></span>}
                            </div>
                          </div>
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono shrink-0">
                          {ev.timestamp ? new Date(ev.timestamp).toLocaleString() : '-'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default LotLookup;
