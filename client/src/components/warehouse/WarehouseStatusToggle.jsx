import React from 'react';
import { CheckCircle2, PauseCircle } from 'lucide-react';

export default function WarehouseStatusToggle({ isActive, onChange, disabled = false, error = '' }) {
  return (
    <div className="space-y-1.5">
      <label className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600">
        Operational Status
      </label>
      <div
        role="group"
        aria-label="Warehouse status"
        className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-espresso-100/80 border border-espresso-200"
      >
        <button
          type="button"
          disabled={disabled}
          aria-pressed={isActive === true}
          onClick={() => onChange(true)}
          className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-bold transition-all ${
            isActive
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'text-espresso-600 hover:text-espresso-900 hover:bg-white/60'
          } disabled:opacity-50`}
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          Active
        </button>
        <button
          type="button"
          disabled={disabled}
          aria-pressed={isActive === false}
          onClick={() => onChange(false)}
          className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-bold transition-all ${
            !isActive
              ? 'bg-espresso-800 text-white shadow-sm'
              : 'text-espresso-600 hover:text-espresso-900 hover:bg-white/60'
          } disabled:opacity-50`}
        >
          <PauseCircle className="w-3.5 h-3.5" />
          Inactive
        </button>
      </div>
      <p className="text-[11px] text-espresso-500">
        {isActive
          ? 'Available for receipts, deliveries, transfers, and stock operations.'
          : 'Excluded from new stock operations while preserving existing history.'}
      </p>
      {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
    </div>
  );
}
