import React from 'react';
import { CheckCircle2, PauseCircle, Archive } from 'lucide-react';

export default function SupplierStatusBadge({ status = 'ACTIVE' }) {
  if (status === 'ARCHIVED') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-espresso-100 text-espresso-700 border border-espresso-200">
        <Archive className="w-3 h-3" />
        Archived
      </span>
    );
  }
  if (status === 'INACTIVE') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
        <PauseCircle className="w-3 h-3" />
        Inactive
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
      <CheckCircle2 className="w-3 h-3" />
      Active
    </span>
  );
}
