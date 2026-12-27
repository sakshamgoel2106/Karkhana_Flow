import React from 'react';
import { Link } from 'react-router-dom';
import {
  Eye,
  Edit3,
  Archive,
  RotateCcw,
  CheckCircle2,
  PauseCircle,
  MapPin,
  UserCheck,
  Building2,
} from 'lucide-react';
import { getWarehouseTypeLabel, formatWarehouseAddress } from '../../lib/warehouseUtils';

function StatusBadge({ warehouse }) {
  if (warehouse.isArchived) {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-espresso-100 text-espresso-700 border border-espresso-200">
        <Archive className="w-3 h-3" />
        Archived
      </span>
    );
  }
  if (warehouse.isActive) {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
        <CheckCircle2 className="w-3 h-3" />
        Active
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
      <PauseCircle className="w-3 h-3" />
      Inactive
    </span>
  );
}

export default function WarehouseTable({
  warehouses = [],
  loading = false,
  isCompanyAdmin = false,
  hasActiveFilters = false,
  onClearFilters,
  onCreateNew,
  onActionRequest,
}) {
  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-espresso-200/80 shadow-editorial overflow-hidden">
        <div className="divide-y divide-espresso-100">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="p-4 flex items-center justify-between gap-4 animate-pulse">
              <div className="flex items-center gap-3 flex-1">
                <div className="h-6 w-24 bg-espresso-100 rounded-md" />
                <div className="space-y-2 flex-1 max-w-xs">
                  <div className="h-4 w-44 bg-espresso-100 rounded" />
                  <div className="h-3 w-32 bg-espresso-100 rounded" />
                </div>
              </div>
              <div className="h-6 w-20 bg-espresso-100 rounded-full" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (warehouses.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-dashed border-espresso-300 p-12 text-center">
        <Building2 className="w-10 h-10 text-espresso-400 mx-auto mb-3" />
        {hasActiveFilters ? (
          <>
            <h3 className="text-base font-bold text-espresso-900">No warehouses match your filters</h3>
            <p className="text-xs text-espresso-500 mt-1 mb-4">
              Try clearing search keywords or switching the status filter.
            </p>
            <button
              type="button"
              onClick={onClearFilters}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-espresso-900 text-white text-xs font-bold hover:bg-espresso-800"
            >
              Clear All Filters
            </button>
          </>
        ) : (
          <>
            <h3 className="text-base font-bold text-espresso-900">No warehouses yet</h3>
            <p className="text-xs text-espresso-500 mt-1 mb-4">
              Add your first warehouse, retail store, or workshop hub to start tracking inventory.
            </p>
            {isCompanyAdmin && (
              <button
                type="button"
                onClick={onCreateNew}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand-600 text-white text-xs font-bold hover:bg-brand-700 shadow-terracotta"
              >
                Add First Warehouse
              </button>
            )}
          </>
        )}
      </div>
    );
  }

  const renderActions = (wh) => (
    <div className="flex items-center justify-end gap-1.5">
      <Link
        to={`/warehouses/${wh._id}`}
        title="View details"
        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-espresso-700 hover:text-brand-700 hover:bg-brand-50 border border-transparent hover:border-brand-200 transition-colors"
      >
        <Eye className="w-3.5 h-3.5" />
        <span>Details</span>
      </Link>

      {isCompanyAdmin && !wh.isArchived && (
        <>
          <Link
            to={`/warehouses/${wh._id}/edit`}
            title="Edit warehouse"
            className="p-1.5 rounded-lg text-espresso-600 hover:text-brand-700 hover:bg-brand-50 transition-colors"
          >
            <Edit3 className="w-4 h-4" />
          </Link>

          <button
            type="button"
            title={wh.isActive ? 'Deactivate warehouse' : 'Activate warehouse'}
            onClick={() => onActionRequest(wh.isActive ? 'deactivate' : 'activate', wh)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
              wh.isActive
                ? 'border-amber-200 text-amber-800 hover:bg-amber-50'
                : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
            }`}
          >
            {wh.isActive ? 'Deactivate' : 'Activate'}
          </button>

          <button
            type="button"
            title="Archive warehouse"
            onClick={() => onActionRequest('archive', wh)}
            className="p-1.5 rounded-lg text-espresso-500 hover:text-red-700 hover:bg-red-50 transition-colors"
          >
            <Archive className="w-4 h-4" />
          </button>
        </>
      )}

      {isCompanyAdmin && wh.isArchived && (
        <button
          type="button"
          onClick={() => onActionRequest('restore', wh)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100 transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Restore
        </button>
      )}
    </div>
  );

  return (
    <div className="bg-white rounded-2xl border border-espresso-200/80 shadow-editorial overflow-hidden">
      {/* Desktop Table */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-espresso-100 bg-espresso-50/70 text-[11px] font-bold uppercase tracking-wider text-espresso-500">
              <th className="py-3.5 px-4">Code</th>
              <th className="py-3.5 px-4">Warehouse Name</th>
              <th className="py-3.5 px-4">Type</th>
              <th className="py-3.5 px-4">Location</th>
              <th className="py-3.5 px-4">Manager</th>
              <th className="py-3.5 px-4">Status</th>
              <th className="py-3.5 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-espresso-100 text-sm">
            {warehouses.map((wh) => (
              <tr key={wh._id} className="hover:bg-cream/40 transition-colors">
                <td className="py-3.5 px-4 whitespace-nowrap">
                  <Link
                    to={`/warehouses/${wh._id}`}
                    className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg bg-espresso-100 text-espresso-900 hover:bg-brand-50 hover:text-brand-700"
                  >
                    {wh.code}
                  </Link>
                </td>
                <td className="py-3.5 px-4">
                  <Link
                    to={`/warehouses/${wh._id}`}
                    className="font-bold text-espresso-950 hover:text-brand-700 block"
                  >
                    {wh.name}
                  </Link>
                  {wh.contactNumber && (
                    <span className="text-[11px] text-espresso-500">{wh.contactNumber}</span>
                  )}
                </td>
                <td className="py-3.5 px-4 text-xs font-medium text-espresso-700 whitespace-nowrap">
                  {getWarehouseTypeLabel(wh.warehouseType)}
                </td>
                <td className="py-3.5 px-4 text-xs text-espresso-600 max-w-xs truncate">
                  {formatWarehouseAddress(wh)}
                </td>
                <td className="py-3.5 px-4 text-xs text-espresso-700 whitespace-nowrap">
                  {wh.manager?.name || <span className="text-espresso-400">Unassigned</span>}
                </td>
                <td className="py-3.5 px-4 whitespace-nowrap">
                  <StatusBadge warehouse={wh} />
                </td>
                <td className="py-3.5 px-4 whitespace-nowrap text-right">{renderActions(wh)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile Card List */}
      <div className="md:hidden divide-y divide-espresso-100">
        {warehouses.map((wh) => (
          <div key={wh._id} className="p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-espresso-100 text-espresso-900">
                    {wh.code}
                  </span>
                  <StatusBadge warehouse={wh} />
                </div>
                <Link
                  to={`/warehouses/${wh._id}`}
                  className="font-bold text-base text-espresso-950 hover:text-brand-700 block truncate"
                >
                  {wh.name}
                </Link>
                <p className="text-[11px] font-medium text-espresso-500">
                  {getWarehouseTypeLabel(wh.warehouseType)}
                </p>
              </div>
            </div>

            <div className="space-y-1 text-xs text-espresso-600">
              <div className="flex items-start gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-espresso-400 mt-0.5 shrink-0" />
                <span>{formatWarehouseAddress(wh)}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 text-espresso-400 shrink-0" />
                <span>Manager: {wh.manager?.name || 'Unassigned'}</span>
              </div>
            </div>

            <div className="pt-2 border-t border-espresso-100 flex justify-end">
              {renderActions(wh)}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
