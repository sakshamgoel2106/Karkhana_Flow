import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

const LoadErrorState = ({
  title = 'Could not load this screen',
  message = 'Unable to retrieve data from the server. Please try again.',
  requestId = null,
  onRetry,
  secondaryAction = null,
}) => (
  <div className="bg-white rounded-3xl border border-rose-200/80 shadow-sm p-8 text-center max-w-lg mx-auto my-8 space-y-4">
    <div className="mx-auto w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center">
      <AlertTriangle size={24} />
    </div>
    <div className="space-y-1.5">
      <h2 className="text-base font-extrabold text-slate-900">{title}</h2>
      <p className="text-xs sm:text-sm text-slate-600">{message}</p>
      {requestId && (
        <p className="text-[11px] font-mono text-slate-400">Reference ID: {requestId}</p>
      )}
    </div>
    <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition-colors"
        >
          <RefreshCw size={14} /> Try Again
        </button>
      )}
      {secondaryAction}
    </div>
  </div>
);

export default LoadErrorState;
