import React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Archive, RotateCcw, PauseCircle, CheckCircle2, ArrowRight, X } from 'lucide-react';

export default function WarehouseArchiveDialog({
  dialogState,
  submitting = false,
  dependencyError = null,
  onConfirm,
  onClose,
}) {
  if (!dialogState) return null;

  const { action, warehouse } = dialogState;

  const copyMap = {
    archive: {
      title: 'Archive Warehouse',
      description: `Archiving "${warehouse.name}" (${warehouse.code}) excludes it from normal listings and prevents new stock operations, while preserving all historical invoices, audits, and ledger records.`,
      confirmLabel: 'Archive Warehouse',
      confirmClass: 'bg-red-600 hover:bg-red-700 text-white',
      icon: Archive,
      iconBg: 'bg-red-50 text-red-600 border-red-200',
    },
    deactivate: {
      title: 'Deactivate Warehouse',
      description: `Deactivating "${warehouse.name}" prevents new stock receipts, deliveries, transfers, and adjustments from selecting this hub. Existing history stays intact.`,
      confirmLabel: 'Deactivate Warehouse',
      confirmClass: 'bg-amber-600 hover:bg-amber-700 text-white',
      icon: PauseCircle,
      iconBg: 'bg-amber-50 text-amber-700 border-amber-200',
    },
    activate: {
      title: 'Activate Warehouse',
      description: `Reactivating "${warehouse.name}" makes it available again for permitted inventory workflows across your team.`,
      confirmLabel: 'Activate Warehouse',
      confirmClass: 'bg-emerald-600 hover:bg-emerald-700 text-white',
      icon: CheckCircle2,
      iconBg: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    },
    restore: {
      title: 'Restore Archived Warehouse',
      description: `Restoring "${warehouse.name}" returns it from archive in an Inactive state so you can review settings before activating it.`,
      confirmLabel: 'Restore Warehouse',
      confirmClass: 'bg-brand-600 hover:bg-brand-700 text-white',
      icon: RotateCcw,
      iconBg: 'bg-brand-50 text-brand-700 border-brand-200',
    },
  };

  const cfg = copyMap[action] || copyMap.archive;
  const Icon = cfg.icon;

  return (
    <div
      className="fixed inset-0 z-50 bg-espresso-950/60 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="warehouse-dialog-title"
    >
      <div className="bg-white rounded-2xl border border-espresso-200 shadow-editorial-lg max-w-lg w-full overflow-hidden animate-fade-in">
        <div className="px-6 py-4 border-b border-espresso-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className={`w-9 h-9 rounded-xl border flex items-center justify-center ${cfg.iconBg}`}>
              <Icon className="w-4 h-4" />
            </div>
            <h3 id="warehouse-dialog-title" className="text-base font-bold text-espresso-950">
              {cfg.title}
            </h3>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close confirmation dialog"
            className="p-1.5 rounded-lg text-espresso-400 hover:text-espresso-700 hover:bg-espresso-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <p className="text-sm text-espresso-700 leading-relaxed">{cfg.description}</p>

          {dependencyError && (
            <div className="rounded-xl border border-red-200 bg-red-50/80 p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-red-600 mt-0.5 shrink-0" />
                <div className="space-y-1">
                  <p className="text-xs font-bold text-red-900">Action Blocked by Open Dependencies</p>
                  <p className="text-xs text-red-800 leading-relaxed">{dependencyError.message}</p>
                </div>
              </div>

              {Array.isArray(dependencyError.resolutionLinks) &&
                dependencyError.resolutionLinks.length > 0 && (
                  <div className="pt-1 flex flex-wrap gap-2">
                    {dependencyError.resolutionLinks.map((link) => (
                      <Link
                        key={link.to}
                        to={link.to}
                        onClick={onClose}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-red-200 text-[11px] font-bold text-red-800 hover:bg-red-100 transition-colors"
                      >
                        {link.label}
                        <ArrowRight className="w-3 h-3" />
                      </Link>
                    ))}
                  </div>
                )}
            </div>
          )}
        </div>

        <div className="px-6 py-4 bg-espresso-50/70 border-t border-espresso-100 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="h-10 px-4 rounded-xl border border-espresso-200 bg-white text-xs font-bold text-espresso-700 hover:bg-espresso-50 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={onConfirm}
            className={`h-10 px-4 rounded-xl text-xs font-bold transition-colors disabled:opacity-50 ${cfg.confirmClass}`}
          >
            {submitting ? 'Updating...' : cfg.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
