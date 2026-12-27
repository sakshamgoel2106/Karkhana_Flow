import React from 'react';
import { Building2, CheckCircle2, PauseCircle, Archive } from 'lucide-react';

export default function SupplierSummaryCards({ summary, activeStatusFilter, onQuickFilter }) {
  const cards = [
    {
      key: 'ALL',
      label: 'Total Suppliers',
      value: summary?.nonArchivedTotal ?? 0,
      sub: `${summary?.total ?? 0} including archived`,
      icon: Building2,
      iconBg: 'bg-brand-50 text-brand-600 border-brand-200/70',
      ring: activeStatusFilter === 'ALL' ? 'ring-2 ring-brand-500/30 border-brand-400' : '',
    },
    {
      key: 'ACTIVE',
      label: 'Active Suppliers',
      value: summary?.active ?? 0,
      sub: 'Available for new purchase orders',
      icon: CheckCircle2,
      iconBg: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
      ring: activeStatusFilter === 'ACTIVE' ? 'ring-2 ring-emerald-500/30 border-emerald-400' : '',
    },
    {
      key: 'INACTIVE',
      label: 'Inactive Suppliers',
      value: summary?.inactive ?? 0,
      sub: 'Paused for new orders',
      icon: PauseCircle,
      iconBg: 'bg-amber-50 text-amber-700 border-amber-200/80',
      ring: activeStatusFilter === 'INACTIVE' ? 'ring-2 ring-amber-500/30 border-amber-400' : '',
    },
    {
      key: 'ARCHIVED',
      label: 'Archived Suppliers',
      value: summary?.archived ?? 0,
      sub: 'Retained for purchase history',
      icon: Archive,
      iconBg: 'bg-espresso-100 text-espresso-700 border-espresso-200',
      ring: activeStatusFilter === 'ARCHIVED' ? 'ring-2 ring-espresso-500/30 border-espresso-400' : '',
    },
  ];

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <button
            key={card.key}
            type="button"
            onClick={() => onQuickFilter(card.key)}
            className={`text-left bg-[#FFFDF9] rounded-2xl border border-espresso-200/80 shadow-editorial p-4 transition-all hover:border-espresso-300 ${card.ring}`}
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-espresso-500">
                {card.label}
              </span>
              <span className={`w-8 h-8 rounded-xl border flex items-center justify-center ${card.iconBg}`}>
                <Icon className="w-4 h-4" />
              </span>
            </div>
            <div className="text-2xl font-extrabold text-espresso-950 tracking-tight">
              {card.value}
            </div>
            <div className="text-[11px] text-espresso-500 mt-0.5">{card.sub}</div>
          </button>
        );
      })}
    </div>
  );
}
