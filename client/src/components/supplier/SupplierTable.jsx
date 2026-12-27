import React, { useState, useEffect, useRef } from 'react';
import {
  MoreVertical,
  Eye,
  Edit3,
  PlusCircle,
  History,
  PauseCircle,
  CheckCircle2,
  Archive,
  RotateCcw,
  Building2,
} from 'lucide-react';
import SupplierStatusBadge from './SupplierStatusBadge';
import { formatSupplierAddress, formatPaymentTermsLabel } from '../../lib/supplierUtils';

export default function SupplierTable({
  suppliers = [],
  loading = false,
  isManager = false,
  hasActiveFilters = false,
  onClearFilters,
  onAddSupplier,
  onViewDetails,
  onEditSupplier,
  onCreatePoForSupplier,
  onViewHistory,
  onLifecycleAction,
}) {
  const [openMenuId, setOpenMenuId] = useState(null);
  const menuContainerRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target)) {
        setOpenMenuId(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  if (loading) {
    return (
      <div className="bg-[#FFFDF9] rounded-2xl border border-espresso-200 shadow-editorial divide-y divide-espresso-100">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="p-4 flex items-center justify-between gap-4 animate-pulse">
            <div className="flex items-center gap-3">
              <div className="h-6 w-20 bg-espresso-100 rounded-md" />
              <div className="space-y-2">
                <div className="h-4 w-48 bg-espresso-100 rounded" />
                <div className="h-3 w-32 bg-espresso-100 rounded" />
              </div>
            </div>
            <div className="h-6 w-16 bg-espresso-100 rounded-full" />
          </div>
        ))}
      </div>
    );
  }

  if (suppliers.length === 0) {
    return (
      <div className="bg-[#FFFDF9] rounded-2xl border border-dashed border-espresso-300 p-12 text-center">
        <Building2 className="w-10 h-10 text-espresso-400 mx-auto mb-3" />
        {hasActiveFilters ? (
          <>
            <h3 className="text-base font-bold text-espresso-900">No suppliers match your filters</h3>
            <p className="text-xs text-espresso-500 mt-1 mb-4">
              Try adjusting your search keywords, state, city, or status filter.
            </p>
            <button
              type="button"
              onClick={onClearFilters}
              className="px-4 py-2 rounded-xl bg-espresso-900 text-white text-xs font-bold hover:bg-espresso-800"
            >
              Clear Filters
            </button>
          </>
        ) : (
          <>
            <h3 className="text-base font-bold text-espresso-900">No suppliers registered yet</h3>
            <p className="text-xs text-espresso-500 mt-1 mb-4">
              Register suppliers to issue purchase orders, track delivery lead times, and receive stock.
            </p>
            {isManager && (
              <button
                type="button"
                onClick={onAddSupplier}
                className="px-4 py-2.5 rounded-xl bg-brand-600 text-white text-xs font-bold hover:bg-brand-700 shadow-terracotta"
              >
                Add Supplier
              </button>
            )}
          </>
        )}
      </div>
    );
  }

  const renderActionsDropdown = (sup) => {
    const isMenuOpen = openMenuId === sup._id;
    return (
      <div className="relative inline-block text-left">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOpenMenuId(isMenuOpen ? null : sup._id);
          }}
          aria-label={`Actions for ${sup.name}`}
          aria-expanded={isMenuOpen}
          className="h-8 px-2.5 rounded-lg border border-espresso-200 bg-white hover:bg-espresso-50 text-espresso-700 text-xs font-bold inline-flex items-center gap-1"
        >
          <span>Actions</span>
          <MoreVertical className="w-3.5 h-3.5" />
        </button>

        {isMenuOpen && (
          <div className="absolute right-0 mt-1.5 w-52 rounded-2xl bg-white border border-espresso-200 shadow-editorial-lg z-30 py-1.5 text-left">
            <button
              type="button"
              onClick={() => {
                setOpenMenuId(null);
                onViewDetails(sup);
              }}
              className="w-full px-3.5 py-2 text-xs font-semibold text-espresso-800 hover:bg-espresso-50 flex items-center gap-2"
            >
              <Eye className="w-3.5 h-3.5 text-espresso-500" />
              View Details
            </button>

            <button
              type="button"
              onClick={() => {
                setOpenMenuId(null);
                onViewHistory(sup);
              }}
              className="w-full px-3.5 py-2 text-xs font-semibold text-espresso-800 hover:bg-espresso-50 flex items-center gap-2"
            >
              <History className="w-3.5 h-3.5 text-espresso-500" />
              View Purchase History
            </button>

            {isManager && sup.status === 'ACTIVE' && (
              <button
                type="button"
                onClick={() => {
                  setOpenMenuId(null);
                  onCreatePoForSupplier(sup);
                }}
                className="w-full px-3.5 py-2 text-xs font-semibold text-brand-700 hover:bg-brand-50 flex items-center gap-2"
              >
                <PlusCircle className="w-3.5 h-3.5 text-brand-600" />
                Create Purchase Order
              </button>
            )}

            {isManager && sup.status !== 'ARCHIVED' && (
              <>
                <div className="my-1 border-t border-espresso-100" />
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuId(null);
                    onEditSupplier(sup);
                  }}
                  className="w-full px-3.5 py-2 text-xs font-semibold text-espresso-800 hover:bg-espresso-50 flex items-center gap-2"
                >
                  <Edit3 className="w-3.5 h-3.5 text-espresso-500" />
                  Edit Supplier
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuId(null);
                    onLifecycleAction(sup.status === 'ACTIVE' ? 'deactivate' : 'activate', sup);
                  }}
                  className="w-full px-3.5 py-2 text-xs font-semibold text-espresso-800 hover:bg-espresso-50 flex items-center gap-2"
                >
                  {sup.status === 'ACTIVE' ? (
                    <>
                      <PauseCircle className="w-3.5 h-3.5 text-amber-600" />
                      Deactivate
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      Activate
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuId(null);
                    onLifecycleAction('archive', sup);
                  }}
                  className="w-full px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 flex items-center gap-2"
                >
                  <Archive className="w-3.5 h-3.5 text-red-600" />
                  Archive
                </button>
              </>
            )}

            {isManager && sup.status === 'ARCHIVED' && (
              <>
                <div className="my-1 border-t border-espresso-100" />
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuId(null);
                    onLifecycleAction('restore', sup);
                  }}
                  className="w-full px-3.5 py-2 text-xs font-semibold text-brand-700 hover:bg-brand-50 flex items-center gap-2"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-brand-600" />
                  Restore Supplier
                </button>
              </>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      ref={menuContainerRef}
      className="bg-[#FFFDF9] rounded-2xl border border-espresso-200 shadow-editorial overflow-visible"
    >
      {/* Desktop Table */}
      <div className="hidden lg:block overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead className="bg-espresso-50/80 text-espresso-500 uppercase font-extrabold text-[11px] border-b border-espresso-100">
            <tr>
              <th className="px-4 py-3.5">Code</th>
              <th className="px-4 py-3.5">Supplier Name</th>
              <th className="px-4 py-3.5">Contact Person</th>
              <th className="px-4 py-3.5">Phone Number</th>
              <th className="px-4 py-3.5">Location</th>
              <th className="px-4 py-3.5">Payment Terms</th>
              <th className="px-4 py-3.5">Lead Time</th>
              <th className="px-4 py-3.5">Status</th>
              <th className="px-4 py-3.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-espresso-100">
            {suppliers.map((sup) => (
              <tr
                key={sup._id}
                className="hover:bg-cream/50 transition-colors"
              >
                <td className="px-4 py-3.5 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => onViewDetails(sup)}
                    className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-espresso-100 text-espresso-800 hover:bg-brand-50 hover:text-brand-700"
                  >
                    {sup.code || '—'}
                  </button>
                </td>
                <td className="px-4 py-3.5">
                  <button
                    type="button"
                    onClick={() => onViewDetails(sup)}
                    className="font-bold text-espresso-950 hover:text-brand-700 text-left block"
                  >
                    {sup.name}
                  </button>
                  {sup.email && (
                    <span className="text-[11px] text-espresso-500">{sup.email}</span>
                  )}
                </td>
                <td className="px-4 py-3.5 text-espresso-700">
                  {sup.contactPerson || <span className="text-espresso-400">—</span>}
                </td>
                <td className="px-4 py-3.5 text-espresso-700 whitespace-nowrap">
                  {sup.phone || <span className="text-espresso-400">—</span>}
                </td>
                <td className="px-4 py-3.5 text-espresso-600 max-w-[180px] truncate">
                  {formatSupplierAddress(sup)}
                </td>
                <td className="px-4 py-3.5 text-espresso-700 whitespace-nowrap font-medium">
                  {formatPaymentTermsLabel(sup)}
                </td>
                <td className="px-4 py-3.5 text-espresso-700 whitespace-nowrap">
                  {sup.leadTimeDays !== null && sup.leadTimeDays !== undefined
                    ? `${sup.leadTimeDays} day(s)`
                    : <span className="text-espresso-400">—</span>}
                </td>
                <td className="px-4 py-3.5 whitespace-nowrap">
                  <SupplierStatusBadge status={sup.status} />
                </td>
                <td className="px-4 py-3.5 whitespace-nowrap text-right">
                  {renderActionsDropdown(sup)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Tablet & Mobile Compact View */}
      <div className="lg:hidden divide-y divide-espresso-100">
        {suppliers.map((sup) => (
          <div key={sup._id} className="p-4 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  {sup.code && (
                    <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-espresso-100 text-espresso-800">
                      {sup.code}
                    </span>
                  )}
                  <SupplierStatusBadge status={sup.status} />
                </div>
                <button
                  type="button"
                  onClick={() => onViewDetails(sup)}
                  className="font-bold text-sm text-espresso-950 hover:text-brand-700 block truncate text-left"
                >
                  {sup.name}
                </button>
              </div>
              {renderActionsDropdown(sup)}
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px] text-espresso-600">
              <div>
                <span className="text-espresso-400">Terms:</span>{' '}
                <strong className="text-espresso-800">{formatPaymentTermsLabel(sup)}</strong>
              </div>
              <div>
                <span className="text-espresso-400">Lead Time:</span>{' '}
                <strong className="text-espresso-800">
                  {sup.leadTimeDays !== null && sup.leadTimeDays !== undefined
                    ? `${sup.leadTimeDays}d`
                    : '—'}
                </strong>
              </div>
              <div className="col-span-2 truncate">
                <span className="text-espresso-400">Contact:</span>{' '}
                {[sup.contactPerson, sup.phone].filter(Boolean).join(' · ') || '—'}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
