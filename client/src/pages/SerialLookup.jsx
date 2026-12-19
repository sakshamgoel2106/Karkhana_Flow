import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Search,
  Hash,
  MapPin,
  Package,
  Clock,
  ArrowDownToLine,
  ArrowRightLeft,
  ArrowUpFromLine,
  RotateCcw,
  ShieldAlert,
  CheckCircle2,
  Truck,
  RefreshCw,
  X,
} from 'lucide-react';
import api from '../lib/api';

const STATUS_BADGE = {
  IN_STOCK: {
    label: 'In Stock (Sellable)',
    classes: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    icon: CheckCircle2,
  },
  DELIVERED: {
    label: 'Delivered to Customer',
    classes: 'bg-blue-50 text-blue-700 border-blue-200',
    icon: Truck,
  },
  IN_INSPECTION: {
    label: 'Held for Inspection',
    classes: 'bg-amber-50 text-amber-800 border-amber-200',
    icon: ShieldAlert,
  },
};

const ACTION_LABEL = {
  RECEIVED: { label: 'Received into Stock', icon: ArrowDownToLine, color: 'text-emerald-600 bg-emerald-50 border-emerald-200' },
  TRANSFERRED: { label: 'Inter-Warehouse Transfer', icon: ArrowRightLeft, color: 'text-purple-600 bg-purple-50 border-purple-200' },
  DELIVERED: { label: 'Delivered to Customer', icon: ArrowUpFromLine, color: 'text-blue-600 bg-blue-50 border-blue-200' },
  RETURNED_SELLABLE: { label: 'Customer Return (Sellable Stock)', icon: RotateCcw, color: 'text-emerald-600 bg-emerald-50 border-emerald-200' },
  RETURNED_INSPECTION: { label: 'Customer Return (Held for Inspection)', icon: ShieldAlert, color: 'text-amber-600 bg-amber-50 border-amber-200' },
};

const SerialLookup = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [warehouseFilter, setWarehouseFilter] = useState('');
  const [warehouses, setWarehouses] = useState([]);
  const [serials, setSerials] = useState([]);
  const [selectedSerial, setSelectedSerial] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    api.get('/warehouses').then((res) => setWarehouses(res.data || [])).catch(() => {});
  }, []);

  const fetchSerials = async (overrideSearch = search) => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (overrideSearch.trim()) params.append('search', overrideSearch.trim());
      if (statusFilter !== 'ALL') params.append('status', statusFilter);
      if (warehouseFilter) params.append('warehouse', warehouseFilter);
      const res = await api.get(`/inventory/serials?${params.toString()}`);
      const list = res.data || [];
      setSerials(list);
      setError(null);
      if (list.length === 1) {
        setSelectedSerial(list[0]);
      } else if (selectedSerial) {
        const refreshed = list.find((item) => item._id === selectedSerial._id);
        setSelectedSerial(refreshed || (list[0] || null));
      } else if (list.length > 0) {
        setSelectedSerial(list[0]);
      } else {
        setSelectedSerial(null);
      }
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to load serial numbers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => {
      if (search.trim()) {
        searchParams.set('search', search.trim());
      } else {
        searchParams.delete('search');
      }
      setSearchParams(searchParams, { replace: true });
      fetchSerials(search);
    }, 250);
    return () => clearTimeout(t);
  }, [search, statusFilter, warehouseFilter]);

  const handleSelectSerial = async (item) => {
    setSelectedSerial(item);
    try {
      const res = await api.get(`/inventory/serials/${encodeURIComponent(item.serialNumber)}`);
      setSelectedSerial(res.data);
    } catch {
      // Keep list record if detail fetch is restricted or transient
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-brand-50 text-brand-600 border border-brand-200 rounded-2xl">
            <Hash size={24} />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-espresso-900 tracking-tight">
              Serial Number Traceability
            </h1>
            <p className="text-xs sm:text-sm text-espresso-500 mt-0.5">
              Look up any serial number to inspect its product, current warehouse/status, and full movement history.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => fetchSerials(search)}
          disabled={loading}
          className="p-2 px-3 bg-[#FFFDF9] hover:bg-espresso-100 border border-espresso-200 text-espresso-700 rounded-xl text-xs font-bold flex items-center gap-1.5 self-start shadow-2xs"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      {/* Filters */}
      <div className="bg-[#FFFDF9] p-4 rounded-3xl shadow-editorial border border-espresso-200 grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
        <div className="relative md:col-span-6">
          <Search size={16} className="absolute left-3.5 top-2.5 text-espresso-400" />
          <input
            type="text"
            placeholder="Search by serial number (e.g. PHN-001)..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-8 py-2 text-xs sm:text-sm bg-espresso-50/70 border border-espresso-200 rounded-2xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-100 focus:border-brand-600 font-mono text-espresso-900"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-3 top-2.5 text-espresso-400 hover:text-espresso-700"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="md:col-span-3">
          <select
            value={warehouseFilter}
            onChange={(e) => setWarehouseFilter(e.target.value)}
            className="w-full py-2 px-3 text-xs font-bold bg-espresso-50/70 border border-espresso-200 rounded-2xl text-espresso-800 focus:outline-none focus:border-brand-600"
          >
            <option value="">All Permitted Warehouses</option>
            {warehouses.map((w) => (
              <option key={w._id} value={w._id}>
                {w.name} ({w.code})
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-3">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full py-2 px-3 text-xs font-bold bg-slate-50 border border-slate-200/80 rounded-2xl text-slate-700"
          >
            <option value="ALL">All Statuses</option>
            <option value="IN_STOCK">In Stock (Sellable)</option>
            <option value="DELIVERED">Delivered</option>
            <option value="IN_INSPECTION">Held for Inspection</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="bg-rose-50 text-rose-700 p-4 rounded-2xl border border-rose-200 text-xs font-bold">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Serial List */}
        <div className="lg:col-span-5 bg-[#FFFDF9] rounded-3xl shadow-editorial border border-espresso-200 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-espresso-100 bg-espresso-50/75 text-xs font-bold text-espresso-500">
            Matching Serial Units ({serials.length})
          </div>

          {loading ? (
            <div className="p-8 text-center text-xs text-espresso-400">Searching serial registry...</div>
          ) : serials.length === 0 ? (
            <div className="p-10 text-center text-xs text-espresso-400">
              No serial numbers match your current filter within your permitted warehouses.
            </div>
          ) : (
            <div className="divide-y divide-espresso-100 max-h-[540px] overflow-y-auto">
              {serials.map((unit) => {
                const badge = STATUS_BADGE[unit.status] || STATUS_BADGE.IN_STOCK;
                const Icon = badge.icon;
                const isSelected = selectedSerial?._id === unit._id;
                return (
                  <button
                    key={unit._id}
                    type="button"
                    onClick={() => handleSelectSerial(unit)}
                    className={`w-full text-left px-5 py-3.5 transition-colors flex items-start justify-between gap-3 ${
                      isSelected ? 'bg-brand-50/80' : 'hover:bg-espresso-50'
                    }`}
                  >
                    <div>
                      <div className="font-mono font-extrabold text-sm text-espresso-900">{unit.serialNumber}</div>
                      <div className="text-xs font-semibold text-espresso-600 mt-0.5">
                        {unit.product?.name || 'Product'} ({unit.product?.sku || '-'})
                      </div>
                      <div className="text-[11px] text-espresso-400 mt-1 flex items-center gap-1">
                        <MapPin size={11} />
                        {unit.currentWarehouse
                          ? `${unit.currentWarehouse.name} (${unit.currentWarehouse.code})`
                          : 'Dispatched to Customer'}
                      </div>
                    </div>

                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border inline-flex items-center gap-1 shrink-0 ${badge.classes}`}>
                      <Icon size={11} />
                      {badge.label}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Serial Detail & Movement History */}
        <div className="lg:col-span-7 bg-[#FFFDF9] rounded-3xl shadow-editorial border border-espresso-200 p-6">
          {!selectedSerial ? (
            <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-espresso-400 text-xs">
              <Hash size={36} className="mb-2 opacity-40" />
              Select a serial unit on the left to inspect its location and movement history.
            </div>
          ) : (
            <div className="space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-espresso-100">
                <div>
                  <span className="text-[11px] uppercase tracking-wider font-bold text-espresso-400">Serial Identity</span>
                  <h2 className="text-2xl font-black font-mono text-espresso-900 mt-0.5">{selectedSerial.serialNumber}</h2>
                  <div className="flex items-center gap-2 text-xs text-espresso-600 mt-1">
                    <Package size={14} className="text-brand-600" />
                    <span className="font-bold">{selectedSerial.product?.name}</span>
                    <span className="font-mono bg-slate-100 px-1.5 py-0.5 rounded text-[11px]">{selectedSerial.product?.sku}</span>
                  </div>
                </div>

                {(() => {
                  const badge = STATUS_BADGE[selectedSerial.status] || STATUS_BADGE.IN_STOCK;
                  const Icon = badge.icon;
                  return (
                    <div className="text-right space-y-1">
                      <span className={`px-3 py-1 rounded-full text-xs font-extrabold border inline-flex items-center gap-1.5 ${badge.classes}`}>
                        <Icon size={13} /> {badge.label}
                      </span>
                      <div className="text-xs text-slate-500 font-semibold flex items-center justify-end gap-1">
                        <MapPin size={12} />
                        {selectedSerial.currentWarehouse
                          ? `${selectedSerial.currentWarehouse.name} (${selectedSerial.currentWarehouse.code})`
                          : 'Outside warehouse (Delivered)'}
                      </div>
                    </div>
                  );
                })()}
              </div>

              <div>
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-3 flex items-center gap-1.5">
                  <Clock size={13} /> Movement History ({selectedSerial.history?.length || 0} event{selectedSerial.history?.length === 1 ? '' : 's'})
                </h3>
                <div className="space-y-3">
                  {(selectedSerial.history || []).map((ev, idx) => {
                    const meta = ACTION_LABEL[ev.action] || {
                      label: ev.action || ev.operationType,
                      icon: Clock,
                      color: 'text-slate-700 bg-slate-50 border-slate-200',
                    };
                    const EvIcon = meta.icon;
                    return (
                      <div
                        key={idx}
                        data-testid={`serial-history-event-${ev.operationType}`}
                        className="p-3.5 rounded-2xl border border-slate-200/80 bg-slate-50/50 flex items-start justify-between gap-3 text-xs"
                      >
                        <div className="flex items-start gap-3">
                          <div className={`p-2 rounded-xl border ${meta.color}`}>
                            <EvIcon size={15} />
                          </div>
                          <div>
                            <div className="font-extrabold text-slate-900">{meta.label}</div>
                            <div className="text-[11px] text-slate-600 mt-0.5 space-x-1">
                              {ev.fromWarehouse && (
                                <span>
                                  From <b>{ev.fromWarehouse.name || ev.fromWarehouse}</b>
                                </span>
                              )}
                              {ev.fromWarehouse && ev.toWarehouse && <span>→</span>}
                              {ev.toWarehouse && (
                                <span>
                                  To <b>{ev.toWarehouse.name || ev.toWarehouse}</b>
                                </span>
                              )}
                            </div>
                            {ev.operation && (
                              <div className="text-[10px] font-mono text-slate-400 mt-1">
                                Op Ref: #{String(ev.operation).slice(-6).toUpperCase()}
                                {ev.performedBy?.name ? ` • By ${ev.performedBy.name}` : ''}
                              </div>
                            )}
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

export default SerialLookup;
