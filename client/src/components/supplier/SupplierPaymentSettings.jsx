import React from 'react';
import { ChevronDown, ChevronRight, CreditCard, CheckCircle2, PauseCircle } from 'lucide-react';
import {
  PAYMENT_TERM_OPTIONS,
  PAYMENT_METHOD_OPTIONS,
  getPaymentMethodLabel,
} from '../../lib/supplierUtils';

export default function SupplierPaymentSettings({
  form,
  expanded,
  onToggleExpand,
  onChange,
  isArchived = false,
  errors = {},
  disabled = false,
}) {
  const inputBase =
    'w-full h-11 px-3.5 bg-white border rounded-xl text-sm text-espresso-900 placeholder:text-espresso-400 focus:outline-none focus:ring-2 transition-all disabled:bg-espresso-50';
  const ringNormal = 'border-espresso-200 focus:ring-brand-500/20 focus:border-brand-500';
  const ringError = 'border-red-400 focus:ring-red-500/20 focus:border-red-500';

  const selectedTermObj = PAYMENT_TERM_OPTIONS.find((t) => t.key === form.termOptionKey);

  return (
    <section className="rounded-2xl border border-espresso-200/80 bg-white overflow-hidden">
      <button
        type="button"
        onClick={onToggleExpand}
        aria-expanded={expanded}
        className="w-full px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-espresso-50/70 transition-colors text-left"
      >
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-espresso-100 border border-espresso-200 flex items-center justify-center text-espresso-700 shrink-0">
            <CreditCard className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-sm font-bold text-espresso-950">Purchase and Payment Settings</h4>
            <p className="text-[11px] text-espresso-500">
              {selectedTermObj?.label || 'Net 30 Days'}
              {form.leadTimeDays !== '' && form.leadTimeDays !== null
                ? ` · ${form.leadTimeDays} day(s) lead time`
                : ''}
              {form.preferredPaymentMethod
                ? ` · ${getPaymentMethodLabel(form.preferredPaymentMethod)}`
                : ''}
            </p>
          </div>
        </div>
        {expanded ? (
          <ChevronDown className="w-4 h-4 text-espresso-500 shrink-0" />
        ) : (
          <ChevronRight className="w-4 h-4 text-espresso-500 shrink-0" />
        )}
      </button>

      {expanded && (
        <div className="px-5 pb-5 pt-3 border-t border-espresso-100 grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Payment Terms */}
          <div className="space-y-1.5">
            <label
              htmlFor="supplier-payment-terms"
              className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
            >
              Payment Terms
            </label>
            <select
              id="supplier-payment-terms"
              name="paymentTermsType"
              disabled={disabled}
              value={form.termOptionKey}
              onChange={(e) => onChange('termOptionKey', e.target.value)}
              className={`${inputBase} ${ringNormal}`}
            >
              {PAYMENT_TERM_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Conditional Custom Days */}
          {form.termOptionKey === 'CUSTOM' ? (
            <div className="space-y-1.5">
              <label
                htmlFor="supplier-custom-days"
                className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
              >
                Custom Credit Days <span className="text-brand-600">*</span>
              </label>
              <div className="relative">
                <input
                  id="supplier-custom-days"
                  name="paymentTermsDays"
                  type="number"
                  min={0}
                  step={1}
                  disabled={disabled}
                  placeholder="e.g., 21"
                  value={form.customDays}
                  onChange={(e) => onChange('customDays', e.target.value)}
                  aria-invalid={Boolean(errors.paymentTermsDays)}
                  className={`${inputBase} pr-14 ${
                    errors.paymentTermsDays ? ringError : ringNormal
                  }`}
                />
                <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-espresso-500">
                  Days
                </span>
              </div>
              {errors.paymentTermsDays && (
                <p className="text-xs font-semibold text-red-600">{errors.paymentTermsDays}</p>
              )}
            </div>
          ) : (
            <div className="space-y-1.5">
              <label
                htmlFor="supplier-payment-method"
                className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
              >
                Preferred Payment Method
              </label>
              <select
                id="supplier-payment-method"
                name="preferredPaymentMethod"
                disabled={disabled}
                value={form.preferredPaymentMethod}
                onChange={(e) => onChange('preferredPaymentMethod', e.target.value)}
                className={`${inputBase} ${ringNormal}`}
              >
                {PAYMENT_METHOD_OPTIONS.map((m) => (
                  <option key={m.code || 'NONE'} value={m.code}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {form.termOptionKey === 'CUSTOM' && (
            <div className="space-y-1.5">
              <label
                htmlFor="supplier-payment-method"
                className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
              >
                Preferred Payment Method
              </label>
              <select
                id="supplier-payment-method"
                name="preferredPaymentMethod"
                disabled={disabled}
                value={form.preferredPaymentMethod}
                onChange={(e) => onChange('preferredPaymentMethod', e.target.value)}
                className={`${inputBase} ${ringNormal}`}
              >
                {PAYMENT_METHOD_OPTIONS.map((m) => (
                  <option key={m.code || 'NONE'} value={m.code}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Default Delivery Lead Time */}
          <div className="space-y-1.5">
            <label
              htmlFor="supplier-lead-time"
              className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
            >
              Default Delivery Lead Time
            </label>
            <div className="relative">
              <input
                id="supplier-lead-time"
                name="leadTimeDays"
                type="number"
                min={0}
                step={1}
                disabled={disabled}
                placeholder="Optional (e.g., 5)"
                value={form.leadTimeDays}
                onChange={(e) => onChange('leadTimeDays', e.target.value)}
                aria-invalid={Boolean(errors.leadTimeDays)}
                className={`${inputBase} pr-14 ${errors.leadTimeDays ? ringError : ringNormal}`}
              />
              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-espresso-500">
                Days
              </span>
            </div>
            <p className="text-[11px] text-espresso-500">
              Typical number of days this supplier takes to deliver an order.
            </p>
            {errors.leadTimeDays && (
              <p className="text-xs font-semibold text-red-600">{errors.leadTimeDays}</p>
            )}
          </div>

          {/* Supplier Status Toggle */}
          {!isArchived && (
            <div className="space-y-1.5">
              <span className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600">
                Supplier Status
              </span>
              <div
                role="group"
                aria-label="Supplier status"
                className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-espresso-100/80 border border-espresso-200"
              >
                <button
                  type="button"
                  disabled={disabled}
                  aria-pressed={form.status === 'ACTIVE'}
                  onClick={() => onChange('status', 'ACTIVE')}
                  className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition-all ${
                    form.status === 'ACTIVE'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-espresso-600 hover:bg-white/60'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Active
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  aria-pressed={form.status === 'INACTIVE'}
                  onClick={() => onChange('status', 'INACTIVE')}
                  className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition-all ${
                    form.status === 'INACTIVE'
                      ? 'bg-espresso-800 text-white shadow-sm'
                      : 'text-espresso-600 hover:bg-white/60'
                  }`}
                >
                  <PauseCircle className="w-3.5 h-3.5" />
                  Inactive
                </button>
              </div>
            </div>
          )}

          {/* Notes */}
          <div className="space-y-1.5 md:col-span-2">
            <label
              htmlFor="supplier-notes"
              className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
            >
              Notes
            </label>
            <textarea
              id="supplier-notes"
              name="notes"
              rows={3}
              maxLength={1000}
              disabled={disabled}
              placeholder="Delivery preferences, business terms or special instructions."
              value={form.notes}
              onChange={(e) => onChange('notes', e.target.value)}
              aria-invalid={Boolean(errors.notes)}
              className={`w-full p-3.5 bg-white border rounded-xl text-sm text-espresso-900 placeholder:text-espresso-400 focus:outline-none focus:ring-2 transition-all disabled:bg-espresso-50 ${
                errors.notes ? ringError : ringNormal
              }`}
            />
            {errors.notes && <p className="text-xs font-semibold text-red-600">{errors.notes}</p>}
          </div>
        </div>
      )}
    </section>
  );
}
