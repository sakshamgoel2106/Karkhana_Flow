import React from 'react';
import { Search, X } from 'lucide-react';
import { WAREHOUSE_TYPES, INDIAN_STATES } from '../../lib/warehouseUtils';

export default function WarehouseFilters({
  search,
  warehouseType,
  status,
  stateFilter,
  sortBy,
  sortOrder,
  onChangeFilter,
  onClearFilters,
  hasActiveFilters,
}) {
  const inputClass =
    'h-10 px-3 bg-white border border-espresso-200 rounded-xl text-xs font-medium text-espresso-900 placeholder:text-espresso-400 focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500';

  return (
    <div className="bg-white rounded-2xl border border-espresso-200/80 shadow-editorial p-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        {/* Search */}
        <div className="relative lg:col-span-2">
          <Search className="w-4 h-4 text-espresso-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => onChangeFilter('search', e.target.value)}
            placeholder="Search by warehouse name, code, city..."
            aria-label="Search warehouses"
            className={`${inputClass} w-full pl-9`}
          />
        </div>

        {/* Warehouse Type */}
        <select
          aria-label="Filter by warehouse type"
          value={warehouseType}
          onChange={(e) => onChangeFilter('warehouseType', e.target.value)}
          className={inputClass}
        >
          <option value="">All Types</option>
          {WAREHOUSE_TYPES.map((t) => (
            <option key={t.code} value={t.code}>
              {t.label}
            </option>
          ))}
        </select>

        {/* Status / Archive filter */}
        <select
          aria-label="Filter by warehouse status"
          value={status}
          onChange={(e) => onChangeFilter('status', e.target.value)}
          className={inputClass}
        >
          <option value="ALL">Active &amp; Inactive</option>
          <option value="ACTIVE">Active Only</option>
          <option value="INACTIVE">Inactive Only</option>
          <option value="ARCHIVED">Archived View</option>
        </select>

        {/* State / Location */}
        <select
          aria-label="Filter by state or location"
          value={stateFilter}
          onChange={(e) => onChangeFilter('stateFilter', e.target.value)}
          className={inputClass}
        >
          <option value="">All Locations</option>
          {INDIAN_STATES.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>

        {/* Sort */}
        <div className="flex gap-2">
          <select
            aria-label="Sort warehouses"
            value={`${sortBy}:${sortOrder}`}
            onChange={(e) => {
              const [field, order] = e.target.value.split(':');
              onChangeFilter('sort', { sortBy: field, sortOrder: order });
            }}
            className={`${inputClass} flex-1 min-w-0`}
          >
            <option value="createdAt:desc">Newest First</option>
            <option value="name:asc">Name (A–Z)</option>
            <option value="code:asc">Code (A–Z)</option>
            <option value="transitLeadTimeDays:asc">Fastest Transit</option>
            <option value="transferCostPerUnit:asc">Lowest Transfer Cost</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={onClearFilters}
              title="Clear all filters"
              className="h-10 px-3 inline-flex items-center gap-1 rounded-xl border border-espresso-200 text-xs font-bold text-espresso-600 hover:text-espresso-900 hover:bg-espresso-50 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Clear</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
