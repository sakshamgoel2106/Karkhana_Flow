import React from 'react';
import { Search, X, Download } from 'lucide-react';
import { INDIAN_STATES } from '../../lib/supplierUtils';

export default function SupplierFilters({
  filters,
  onChangeFilter,
  onClearFilters,
  onExportExcel,
  hasActiveFilters,
}) {
  const inputClass =
    'h-10 px-3 bg-white border border-espresso-200 rounded-xl text-xs font-medium text-espresso-900 placeholder:text-espresso-400 focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500';

  return (
    <div className="bg-[#FFFDF9] rounded-2xl border border-espresso-200/80 shadow-editorial p-4 space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
        <div className="relative lg:col-span-2">
          <Search className="w-4 h-4 text-espresso-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={filters.search}
            onChange={(e) => onChangeFilter('search', e.target.value)}
            placeholder="Search name, code, contact, phone, email, GSTIN..."
            aria-label="Search suppliers"
            className={`${inputClass} w-full pl-9`}
          />
        </div>

        <select
          aria-label="Filter by supplier status"
          value={filters.status}
          onChange={(e) => onChangeFilter('status', e.target.value)}
          className={inputClass}
        >
          <option value="ALL">Active &amp; Inactive</option>
          <option value="ACTIVE">Active Only</option>
          <option value="INACTIVE">Inactive Only</option>
          <option value="ARCHIVED">Archived View</option>
        </select>

        <select
          aria-label="Filter by state"
          value={filters.state}
          onChange={(e) => onChangeFilter('state', e.target.value)}
          className={inputClass}
        >
          <option value="">All States</option>
          {INDIAN_STATES.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>

        <input
          type="text"
          value={filters.city}
          onChange={(e) => onChangeFilter('city', e.target.value)}
          placeholder="Filter by city..."
          aria-label="Filter by city"
          className={inputClass}
        />

        <div className="flex gap-2">
          <select
            aria-label="Sort suppliers"
            value={`${filters.sortBy}:${filters.sortOrder}`}
            onChange={(e) => {
              const [sortBy, sortOrder] = e.target.value.split(':');
              onChangeFilter('sort', { sortBy, sortOrder });
            }}
            className={`${inputClass} flex-1 min-w-0`}
          >
            <option value="createdAt:desc">Newest First</option>
            <option value="name:asc">Name (A–Z)</option>
            <option value="code:asc">Code (A–Z)</option>
            <option value="leadTimeDays:asc">Fastest Lead Time</option>
            <option value="paymentTermsDays:desc">Longest Credit Terms</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={onClearFilters}
              title="Clear supplier filters"
              className="h-10 px-2.5 rounded-xl border border-espresso-200 bg-white text-xs font-bold text-espresso-600 hover:bg-espresso-50 inline-flex items-center shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={onExportExcel}
            title="Export filtered suppliers to Excel"
            className="h-10 px-3 rounded-xl border border-espresso-200 bg-white text-xs font-bold text-espresso-700 hover:bg-espresso-50 inline-flex items-center gap-1.5 shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Export</span>
          </button>
        </div>
      </div>
    </div>
  );
}
