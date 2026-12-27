import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Search, Plus, ChevronDown, Check, Building2 } from 'lucide-react';
import { formatPaymentTermsLabel } from '../../lib/supplierUtils';

export default function SupplierSelector({
  suppliers = [],
  value = '',
  onChange,
  canCreateSupplier = false,
  onRequestAddSupplier,
  triggerRef = null,
  error = '',
  disabled = false,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef(null);
  const searchInputRef = useRef(null);
  const localTriggerRef = useRef(null);
  const effectiveTriggerRef = triggerRef || localTriggerRef;

  const activeSuppliers = useMemo(
    () => suppliers.filter((s) => s.status === 'ACTIVE'),
    [suppliers]
  );

  const selectedSupplier = useMemo(
    () => activeSuppliers.find((s) => s._id === value) || null,
    [activeSuppliers, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return activeSuppliers;
    return activeSuppliers.filter(
      (s) =>
        s.name?.toLowerCase().includes(q) ||
        s.code?.toLowerCase().includes(q) ||
        s.contactPerson?.toLowerCase().includes(q) ||
        s.phone?.toLowerCase().includes(q)
    );
  }, [activeSuppliers, query]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    if (open) {
      setTimeout(() => searchInputRef.current?.focus(), 20);
    } else {
      setQuery('');
    }
  }, [open]);

  return (
    <div ref={containerRef} className="relative space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-xs font-bold text-espresso-800">
          Supplier <span className="text-brand-600">*</span>
        </label>
        {canCreateSupplier && onRequestAddSupplier && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setOpen(false);
              onRequestAddSupplier('');
            }}
            className="text-[11px] font-bold text-brand-600 hover:text-brand-700 inline-flex items-center gap-0.5"
          >
            <Plus className="w-3 h-3" /> Add New Supplier
          </button>
        )}
      </div>

      <button
        ref={effectiveTriggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((p) => !p)}
        className={`w-full h-10 px-3 rounded-xl border bg-white text-left text-xs flex items-center justify-between gap-2 transition-all focus:outline-none focus:ring-2 ${
          error
            ? 'border-red-400 focus:ring-red-500/20'
            : 'border-espresso-200 focus:ring-brand-500/20 focus:border-brand-500'
        } disabled:bg-espresso-50`}
      >
        <div className="min-w-0 flex items-center gap-2">
          <Building2 className="w-3.5 h-3.5 text-espresso-400 shrink-0" />
          {selectedSupplier ? (
            <span className="font-semibold text-espresso-900 truncate">
              {selectedSupplier.name}
              {selectedSupplier.code ? ` (${selectedSupplier.code})` : ''}
            </span>
          ) : (
            <span className="text-espresso-400">Select active supplier...</span>
          )}
        </div>
        <ChevronDown className="w-3.5 h-3.5 text-espresso-400 shrink-0" />
      </button>

      {open && (
        <div className="absolute left-0 right-0 mt-1 rounded-2xl bg-white border border-espresso-200 shadow-editorial-lg z-30 overflow-hidden">
          <div className="p-2 border-b border-espresso-100 bg-espresso-50/70">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-espresso-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search supplier by name or code..."
                className="w-full h-8 pl-8 pr-2.5 bg-white border border-espresso-200 rounded-lg text-xs text-espresso-900 focus:outline-none focus:border-brand-500"
              />
            </div>
          </div>

          <ul role="listbox" className="max-h-56 overflow-y-auto divide-y divide-espresso-100/70">
            {filtered.length === 0 ? (
              <li className="p-3 text-center text-xs text-espresso-500 space-y-2">
                <p>No active supplier matches "{query}".</p>
                {canCreateSupplier && onRequestAddSupplier && (
                  <button
                    type="button"
                    onClick={() => {
                      const typed = query.trim();
                      setOpen(false);
                      onRequestAddSupplier(typed);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-brand-600 text-white text-xs font-bold hover:bg-brand-700"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add New Supplier {query.trim() ? `"${query.trim()}"` : ''}
                  </button>
                )}
              </li>
            ) : (
              filtered.map((sup) => {
                const isSelected = sup._id === value;
                return (
                  <li key={sup._id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        onChange(sup);
                        setOpen(false);
                      }}
                      className={`w-full px-3.5 py-2.5 text-left hover:bg-cream/70 transition-colors flex items-start justify-between gap-2 ${
                        isSelected ? 'bg-brand-50/70' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-xs text-espresso-950 truncate">
                            {sup.name}
                          </span>
                          {sup.code && (
                            <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-espresso-100 text-espresso-700 shrink-0">
                              {sup.code}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-espresso-500 mt-0.5 truncate">
                          {[
                            sup.contactPerson,
                            sup.phone,
                            formatPaymentTermsLabel(sup),
                            sup.leadTimeDays !== null && sup.leadTimeDays !== undefined
                              ? `${sup.leadTimeDays}d lead`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' • ')}
                        </div>
                      </div>
                      {isSelected && <Check className="w-4 h-4 text-brand-600 shrink-0 mt-0.5" />}
                    </button>
                  </li>
                );
              })
            )}
          </ul>

          {canCreateSupplier && onRequestAddSupplier && filtered.length > 0 && (
            <div className="p-2 border-t border-espresso-100 bg-espresso-50/70">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onRequestAddSupplier('');
                }}
                className="w-full py-1.5 px-3 rounded-lg text-xs font-bold text-brand-700 hover:bg-brand-50 inline-flex items-center justify-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add New Supplier
              </button>
            </div>
          )}
        </div>
      )}

      {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
    </div>
  );
}
