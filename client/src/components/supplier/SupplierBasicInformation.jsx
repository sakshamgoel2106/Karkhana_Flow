import React from 'react';
import { Building2, Hash, Mail, Phone, User, FileBadge } from 'lucide-react';
import { DIAL_CODES } from '../../lib/supplierUtils';

export default function SupplierBasicInformation({
  form,
  onChange,
  isEdit = false,
  nextCodePreview = '',
  errors = {},
  disabled = false,
}) {
  const inputBase =
    'w-full h-11 px-3.5 bg-white border rounded-xl text-sm text-espresso-900 placeholder:text-espresso-400 focus:outline-none focus:ring-2 transition-all disabled:bg-espresso-50';
  const ringNormal = 'border-espresso-200 focus:ring-brand-500/20 focus:border-brand-500';
  const ringError = 'border-red-400 focus:ring-red-500/20 focus:border-red-500';

  return (
    <section className="rounded-2xl border border-espresso-200/80 bg-white p-5 space-y-4">
      <div className="flex items-center gap-2.5 border-b border-espresso-100 pb-3">
        <div className="w-8 h-8 rounded-xl bg-brand-50 border border-brand-200/70 flex items-center justify-center text-brand-600">
          <Building2 className="w-4 h-4" />
        </div>
        <div>
          <h4 className="text-sm font-bold text-espresso-950">Basic Information</h4>
          <p className="text-[11px] text-espresso-500">
            Only Supplier Name is required. Add optional contact &amp; tax details below.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Supplier Name */}
        <div className="space-y-1.5">
          <label
            htmlFor="supplier-name"
            className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
          >
            Supplier Name <span className="text-brand-600">*</span>
          </label>
          <input
            id="supplier-name"
            name="name"
            type="text"
            required
            maxLength={160}
            disabled={disabled}
            placeholder="ABC Paper Industries"
            value={form.name}
            onChange={(e) => onChange('name', e.target.value)}
            aria-invalid={Boolean(errors.name)}
            className={`${inputBase} ${errors.name ? ringError : ringNormal}`}
          />
          {errors.name && <p className="text-xs font-semibold text-red-600">{errors.name}</p>}
        </div>

        {/* Supplier Code */}
        <div className="space-y-1.5">
          <label
            htmlFor="supplier-code"
            className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
          >
            Supplier Code
          </label>
          <div className="relative">
            <Hash className="w-3.5 h-3.5 text-espresso-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="supplier-code"
              name="code"
              type="text"
              maxLength={40}
              disabled={disabled}
              placeholder={
                !isEdit && nextCodePreview
                  ? `Auto-generated on save (e.g., ${nextCodePreview})`
                  : 'Auto-generated on save'
              }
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
          <p className="text-[11px] text-espresso-500">
            Leave blank to auto-assign sequential code, or enter your custom uppercase code.
          </p>
          {errors.code && <p className="text-xs font-semibold text-red-600">{errors.code}</p>}
        </div>

        {/* Contact Person */}
        <div className="space-y-1.5">
          <label
            htmlFor="supplier-contact-person"
            className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
          >
            Contact Person
          </label>
          <div className="relative">
            <User className="w-3.5 h-3.5 text-espresso-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="supplier-contact-person"
              name="contactPerson"
              type="text"
              maxLength={120}
              disabled={disabled}
              placeholder="Rahul Sharma"
              value={form.contactPerson}
              onChange={(e) => onChange('contactPerson', e.target.value)}
              className={`${inputBase} pl-9 ${ringNormal}`}
            />
          </div>
        </div>

        {/* Phone Number */}
        <div className="space-y-1.5">
          <label
            htmlFor="supplier-phone"
            className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
          >
            Phone Number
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
                id="supplier-phone"
                name="phone"
                type="tel"
                disabled={disabled}
                placeholder="Enter contact number"
                value={form.phoneBody}
                onChange={(e) => onChange('phoneBody', e.target.value)}
                aria-invalid={Boolean(errors.phone)}
                className={`${inputBase} pl-9 ${errors.phone ? ringError : ringNormal}`}
              />
            </div>
          </div>
          {errors.phone && <p className="text-xs font-semibold text-red-600">{errors.phone}</p>}
        </div>

        {/* Email */}
        <div className="space-y-1.5">
          <label
            htmlFor="supplier-email"
            className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
          >
            Email Address
          </label>
          <div className="relative">
            <Mail className="w-3.5 h-3.5 text-espresso-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="supplier-email"
              name="email"
              type="email"
              maxLength={160}
              disabled={disabled}
              placeholder="supplier@example.com"
              value={form.email}
              onChange={(e) => onChange('email', e.target.value)}
              aria-invalid={Boolean(errors.email)}
              className={`${inputBase} pl-9 ${errors.email ? ringError : ringNormal}`}
            />
          </div>
          {errors.email && <p className="text-xs font-semibold text-red-600">{errors.email}</p>}
        </div>

        {/* GSTIN */}
        <div className="space-y-1.5">
          <label
            htmlFor="supplier-gstin"
            className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
          >
            GSTIN
          </label>
          <div className="relative">
            <FileBadge className="w-3.5 h-3.5 text-espresso-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="supplier-gstin"
              name="gstin"
              type="text"
              maxLength={15}
              disabled={disabled}
              placeholder="Enter GSTIN"
              value={form.gstin}
              onChange={(e) =>
                onChange('gstin', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
              }
              aria-invalid={Boolean(errors.gstin)}
              className={`${inputBase} pl-9 font-mono uppercase ${
                errors.gstin ? ringError : ringNormal
              }`}
            />
          </div>
          {errors.gstin && <p className="text-xs font-semibold text-red-600">{errors.gstin}</p>}
        </div>
      </div>
    </section>
  );
}
