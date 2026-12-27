import React, { useState } from 'react';
import { ChevronDown, ChevronRight, SlidersHorizontal, Clock, IndianRupee } from 'lucide-react';

export default function WarehouseOperationalSettings({
  transitLeadTimeDays,
  transferCostPerUnit,
  onChange,
  isEdit = false,
  errors = {},
  disabled = false,
}) {
  const hasCustomValues =
    isEdit ||
    Number(transitLeadTimeDays) !== 1 ||
    Number(transferCostPerUnit) !== 2;

  const [expanded, setExpanded] = useState(hasCustomValues);

  const inputBase =
    'w-full h-11 px-3.5 bg-white border rounded-xl text-sm text-espresso-900 placeholder:text-espresso-400 focus:outline-none focus:ring-2 transition-all disabled:bg-espresso-50';
  const ringNormal = 'border-espresso-200 focus:ring-brand-500/20 focus:border-brand-500';
  const ringError = 'border-red-400 focus:ring-red-500/20 focus:border-red-500';

  return (
    <section className="bg-white rounded-2xl border border-espresso-200/80 shadow-editorial overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="w-full px-6 py-4 flex items-center justify-between gap-4 hover:bg-espresso-50/60 transition-colors text-left"
      >
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-espresso-100 border border-espresso-200 flex items-center justify-center text-espresso-700 shrink-0">
            <SlidersHorizontal className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-bold text-espresso-950">Operational &amp; Transfer Settings</h2>
            <p className="text-xs text-espresso-500">
              Defaults: {transitLeadTimeDays ?? 1} day transit · ₹{transferCostPerUnit ?? 2} / unit transfer cost
            </p>
          </div>
        </div>
        <span className="text-espresso-500">
          {expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        </span>
      </button>

      {expanded && (
        <div className="px-6 pb-6 pt-2 border-t border-espresso-100 grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-1.5">
            <label
              htmlFor="warehouse-lead-time"
              className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
            >
              Transfer Lead Time (Days)
            </label>
            <div className="relative">
              <Clock className="w-3.5 h-3.5 text-espresso-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="warehouse-lead-time"
                name="transitLeadTimeDays"
                type="number"
                min={0}
                step={1}
                disabled={disabled}
                value={transitLeadTimeDays}
                onChange={(e) => onChange('transitLeadTimeDays', e.target.value)}
                aria-invalid={Boolean(errors.transitLeadTimeDays)}
                className={`${inputBase} pl-9 ${
                  errors.transitLeadTimeDays ? ringError : ringNormal
                }`}
              />
            </div>
            <p className="text-[11px] text-espresso-500">
              Average transit days when transferring stock from this hub. Use 0 for same-day local moves.
            </p>
            {errors.transitLeadTimeDays && (
              <p className="text-xs font-semibold text-red-600">{errors.transitLeadTimeDays}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="warehouse-transfer-cost"
              className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
            >
              Transfer Cost Per Unit (₹)
            </label>
            <div className="relative">
              <IndianRupee className="w-3.5 h-3.5 text-espresso-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="warehouse-transfer-cost"
                name="transferCostPerUnit"
                type="number"
                min={0}
                step="0.01"
                disabled={disabled}
                value={transferCostPerUnit}
                onChange={(e) => onChange('transferCostPerUnit', e.target.value)}
                aria-invalid={Boolean(errors.transferCostPerUnit)}
                className={`${inputBase} pl-9 ${
                  errors.transferCostPerUnit ? ringError : ringNormal
                }`}
              />
            </div>
            <p className="text-[11px] text-espresso-500">
              Used by Stock Planning &amp; Transfer Recommendations to compare inter-hub cost vs supplier reorders.
            </p>
            {errors.transferCostPerUnit && (
              <p className="text-xs font-semibold text-red-600">{errors.transferCostPerUnit}</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
