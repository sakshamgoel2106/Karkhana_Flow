import React, { useState, useMemo } from 'react';
import { Building2, Hash, Phone, Search, UserCheck, Sparkles } from 'lucide-react';
import { WAREHOUSE_TYPES, DIAL_CODES } from '../../lib/warehouseUtils';
import WarehouseStatusToggle from './WarehouseStatusToggle';

export default function WarehouseBasicInformation({
  form,
  onChange,
  isEdit,
  autoGenerateCode,
  onToggleAutoCode,
  nextCodePreview,
  loadingPreview,
  members = [],
  errors = {},
  disabled = false,
}) {
  const [managerSearch, setManagerSearch] = useState('');

  const filteredMembers = useMemo(() => {
    const q = managerSearch.trim().toLowerCase();
    const active = members.filter((m) => m.status === 'ACTIVE' && m.user);
    if (!q) return active;
    return active.filter(
      (m) =>
        m.user.name?.toLowerCase().includes(q) ||
        m.user.email?.toLowerCase().includes(q) ||
        m.role?.toLowerCase().includes(q)
    );
  }, [members, managerSearch]);

  const inputBase =
    'w-full h-11 px-3.5 bg-white border rounded-xl text-sm text-espresso-900 placeholder:text-espresso-400 focus:outline-none focus:ring-2 transition-all disabled:bg-espresso-50 disabled:text-espresso-500';
  const ringNormal = 'border-espresso-200 focus:ring-brand-500/20 focus:border-brand-500';
  const ringError = 'border-red-400 focus:ring-red-500/20 focus:border-red-500';

  return (
    <section className="bg-white rounded-2xl border border-espresso-200/80 shadow-editorial p-6 space-y-5">
      <div className="flex items-start justify-between gap-4 border-b border-espresso-100 pb-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-brand-50 border border-brand-200/70 flex items-center justify-center text-brand-600 shrink-0">
            <Building2 className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-bold text-espresso-950">Basic Information</h2>
            <p className="text-xs text-espresso-500">
              Identity, classification, assigned manager, and operational availability.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Warehouse Name */}
        <div className="space-y-1.5">
          <label
            htmlFor="warehouse-name"
            className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
          >
            Warehouse Name <span className="text-brand-600">*</span>
          </label>
          <input
            id="warehouse-name"
            name="name"
            type="text"
            maxLength={100}
            disabled={disabled}
            placeholder="Main Manufacturing Warehouse"
            value={form.name}
            onChange={(e) => onChange('name', e.target.value)}
            aria-invalid={Boolean(errors.name)}
            className={`${inputBase} ${errors.name ? ringError : ringNormal}`}
          />
          {errors.name && <p className="text-xs font-semibold text-red-600">{errors.name}</p>}
        </div>

        {/* Warehouse Type */}
        <div className="space-y-1.5">
          <label
            htmlFor="warehouse-type"
            className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
          >
            Warehouse Type <span className="text-brand-600">*</span>
          </label>
          <select
            id="warehouse-type"
            name="warehouseType"
            disabled={disabled}
            value={form.warehouseType}
            onChange={(e) => onChange('warehouseType', e.target.value)}
            aria-invalid={Boolean(errors.warehouseType)}
            className={`${inputBase} ${errors.warehouseType ? ringError : ringNormal}`}
          >
            {WAREHOUSE_TYPES.map((type) => (
              <option key={type.code} value={type.code}>
                {type.label}
              </option>
            ))}
          </select>
          {errors.warehouseType && (
            <p className="text-xs font-semibold text-red-600">{errors.warehouseType}</p>
          )}
        </div>

        {/* Warehouse Code */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="warehouse-code"
              className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
            >
              Warehouse Code {!isEdit && autoGenerateCode ? '(Auto)' : <span className="text-brand-600">*</span>}
            </label>
            {!isEdit && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => onToggleAutoCode(!autoGenerateCode)}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-brand-600 hover:text-brand-700"
              >
                <Sparkles className="w-3 h-3" />
                {autoGenerateCode ? 'Enter Custom Code' : 'Use Auto Code'}
              </button>
            )}
          </div>

          {!isEdit && autoGenerateCode ? (
            <div className="h-11 px-3.5 bg-espresso-50 border border-espresso-200 rounded-xl flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Hash className="w-3.5 h-3.5 text-espresso-400 shrink-0" />
                <span className="font-mono text-sm font-bold text-espresso-800 truncate">
                  {loadingPreview ? 'Estimating...' : nextCodePreview || 'WH-GEN-001'}
                </span>
              </div>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-brand-50 text-brand-700 border border-brand-200 shrink-0">
                Auto-assigned
              </span>
            </div>
          ) : (
            <div className="relative">
              <Hash className="w-3.5 h-3.5 text-espresso-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="warehouse-code"
                name="code"
                type="text"
                maxLength={40}
                disabled={disabled}
                placeholder="WH-HR-001"
                value={form.code}
                onChange={(e) =>
                  onChange('code', e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))
                }
                aria-invalid={Boolean(errors.code)}
                className={`${inputBase} pl-9 font-mono uppercase ${
                  errors.code ? ringError : ringNormal
                }`}
              />
            </div>
          )}

          <p className="text-[11px] text-espresso-500">
            {!isEdit && autoGenerateCode
              ? 'Estimated using the selected state abbreviation; the backend locks a unique sequential code on save.'
              : isEdit
                ? 'Existing warehouse code is preserved during edits unless explicitly changed.'
                : 'Uppercase letters, numbers, and hyphens only (unique per company).'}
          </p>
          {errors.code && <p className="text-xs font-semibold text-red-600">{errors.code}</p>}
        </div>

        {/* Contact Number */}
        <div className="space-y-1.5">
          <label
            htmlFor="warehouse-phone"
            className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
          >
            Contact Number <span className="text-espresso-400 font-normal normal-case">(Optional)</span>
          </label>
          <div className="flex gap-2">
            <select
              aria-label="Country dial code"
              disabled={disabled}
              value={form.dialCode}
              onChange={(e) => onChange('dialCode', e.target.value)}
              className="h-11 px-2.5 bg-white border border-espresso-200 rounded-xl text-xs font-semibold text-espresso-800 focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 shrink-0"
            >
              {DIAL_CODES.map((d) => (
                <option key={d.code} value={d.code}>
                  {d.code}
                </option>
              ))}
            </select>
            <div className="relative flex-1">
              <Phone className="w-3.5 h-3.5 text-espresso-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="warehouse-phone"
                name="contactNumber"
                type="tel"
                disabled={disabled}
                placeholder="98765 43210"
                value={form.phoneBody}
                onChange={(e) => onChange('phoneBody', e.target.value)}
                aria-invalid={Boolean(errors.contactNumber)}
                className={`${inputBase} pl-9 ${errors.contactNumber ? ringError : ringNormal}`}
              />
            </div>
          </div>
          {errors.contactNumber && (
            <p className="text-xs font-semibold text-red-600">{errors.contactNumber}</p>
          )}
        </div>

        {/* Warehouse Manager */}
        <div className="space-y-1.5">
          <label
            htmlFor="warehouse-manager"
            className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
          >
            Warehouse Manager <span className="text-espresso-400 font-normal normal-case">(Optional)</span>
          </label>
          <div className="space-y-2">
            {members.length > 5 && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-espresso-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Filter company members..."
                  value={managerSearch}
                  onChange={(e) => setManagerSearch(e.target.value)}
                  className="w-full h-9 pl-8 pr-3 bg-espresso-50/70 border border-espresso-200 rounded-lg text-xs text-espresso-800 placeholder:text-espresso-400 focus:outline-none focus:border-brand-500"
                />
              </div>
            )}
            <div className="relative">
              <UserCheck className="w-3.5 h-3.5 text-espresso-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                id="warehouse-manager"
                name="manager"
                disabled={disabled}
                value={form.manager || ''}
                onChange={(e) => onChange('manager', e.target.value)}
                aria-invalid={Boolean(errors.manager)}
                className={`${inputBase} pl-9 ${errors.manager ? ringError : ringNormal}`}
              >
                <option value="">Unassigned (No specific manager)</option>
                {filteredMembers.map((member) => (
                  <option key={member.user._id} value={member.user._id}>
                    {member.user.name} ({member.role.replace('_', ' ')})
                  </option>
                ))}
              </select>
            </div>
          </div>
          {errors.manager && (
            <p className="text-xs font-semibold text-red-600">{errors.manager}</p>
          )}
        </div>

        {/* Status Toggle */}
        <div>
          <WarehouseStatusToggle
            isActive={form.isActive}
            onChange={(val) => onChange('isActive', val)}
            disabled={disabled}
            error={errors.isActive}
          />
        </div>
      </div>
    </section>
  );
}
