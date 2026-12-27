import React from 'react';
import {
  AlertTriangle,
  Archive,
  RotateCcw,
  PauseCircle,
  CheckCircle2,
  ArrowRight,
  X,
} from 'lucide-react';

export default function SupplierArchiveDialog({
  dialogState,
  submitting = false,
  dependencyError = null,
  onConfirm,
  onViewBlockedOrders,
  onClose,
}) {
  if (!dialogState) return null;

  const { action, supplier } = dialogState;

  const cfgMap = {
    archive: {
      title: 'Archive Supplier',
      desc: `Archiving "${supplier.name}" excludes it from active supplier lists and blocks new purchase orders while preserving all historical purchase orders and ledger references.`,
      btn: 'Archive Supplier',
      btnClass: 'bg-red-600 hover:bg-red-700 text-white',
      icon: Archive,
      iconBg: 'bg-red-50 text-red-600 border-red-200',
    },
    deactivate: {
      title: 'Deactivate Supplier',
      desc: `Deactivating "${supplier.name}" hides it from new purchase order dropdowns while existing approved orders remain accessible.`,
      btn: 'Deactivate Supplier',
      btnClass: 'bg-amber-600 hover:bg-amber-700 text-white',
      icon: PauseCircle,
      iconBg: 'bg-amber-50 text-amber-700 border-amber-200',
    },
    activate: {
      title: 'Activate Supplier',
      desc: `Activating "${supplier.name}" makes it available for creating new purchase orders across your company.`,
      btn: 'Activate Supplier',
      btnClass: 'bg-emerald-600 hover:bg-emerald-700 text-white',
      icon: CheckCircle2,
      iconBg: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    },
    restore: {
      title: 'Restore Supplier',
      desc: `Restoring "${supplier.name}" moves it out of Archive into Inactive status so you can review settings before activating it.`,
      btn: 'Restore Supplier',
      btnClass: 'bg-brand-600 hover:bg-brand-700 text-white',
      icon: RotateCcw,
      iconBg: 'bg-brand-50 text-brand-700 border-brand-200',
    },
  };

  const cfg = cfgMap[action] || cfgMap.archive;
  const Icon = cfg.icon;

  return (
    <div
      className="fixed inset-0 z-50 bg-espresso-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white rounded-2xl border border-espresso-200 shadow-editorial-lg max-w-lg w-full overflow-hidden animate-fade-in">
        <div className="px-6 py-4 border-b border-espresso-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className={`w-9 h-9 rounded-xl border flex items-center justify-center ${cfg.iconBg}`}>
              <Icon className="w-4 h-4" />
            </div>
            <h3 className="text-base font-bold text-espresso-950">{cfg.title}</h3>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-espresso-400 hover:text-espresso-700 hover:bg-espresso-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <p className="text-sm text-espresso-700 leading-relaxed">{cfg.desc}</p>

          {dependencyError && (
            <div className="rounded-xl border border-red-200 bg-red-50/80 p-4 space-y-2.5">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-red-600 mt-0.5 shrink-0" />
                <div>
                  <p className="text-xs font-bold text-red-900">Cannot Archive Supplier Yet</p>
                  <p className="text-xs text-red-800 mt-0.5 leading-relaxed">
                    {dependencyError.message}
                  </p>
                </div>
              </div>
              {onViewBlockedOrders && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onViewBlockedOrders(supplier);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-red-200 text-[11px] font-bold text-red-800 hover:bg-red-100"
                >
                  View Open Purchase Orders
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
        </div>

        <div className="px-6 py-4 bg-espresso-50/70 border-t border-espresso-100 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="h-9 px-4 rounded-xl border border-espresso-200 bg-white text-xs font-bold text-espresso-700 hover:bg-espresso-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={onConfirm}
            className={`h-9 px-4 rounded-xl text-xs font-bold transition-colors disabled:opacity-50 ${cfg.btnClass}`}
          >
            {submitting ? 'Updating...' : cfg.btn}
          </button>
        </div>
      </div>
    </div>
  );
}
