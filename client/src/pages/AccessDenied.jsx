import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ShieldAlert, ArrowLeft, LayoutDashboard } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const AccessDenied = ({
  title = 'Access Restricted',
  message = 'You do not have permission to access this section. Contact your Company Admin if you need additional access.',
}) => {
  const navigate = useNavigate();
  const { company, role } = useAuth();

  return (
    <div className="min-h-[65vh] flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-[#FFFDF9] border border-espresso-200 rounded-3xl p-8 sm:p-10 text-center shadow-editorial space-y-5">
        <div className="w-16 h-16 rounded-2xl bg-brand-50 border border-brand-200 text-brand-700 flex items-center justify-center mx-auto shadow-2xs">
          <ShieldAlert size={30} />
        </div>

        <div className="space-y-2">
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-extrabold uppercase tracking-wider bg-espresso-100 text-espresso-700">
            403 • Authorization Required
          </span>
          <h1 className="text-2xl font-extrabold text-espresso-950 tracking-tight">
            {title}
          </h1>
          <p className="text-sm text-espresso-600 leading-relaxed max-w-md mx-auto">
            {message}
          </p>
        </div>

        {company && (
          <div className="text-xs text-espresso-500 bg-espresso-50/70 border border-espresso-200/80 rounded-xl px-4 py-2.5">
            Active workspace: <span className="font-bold text-espresso-800">{company.name}</span> ({role})
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-espresso-200 bg-white hover:bg-espresso-50 text-espresso-800 text-xs font-bold transition-colors"
          >
            <ArrowLeft size={14} /> Go Back
          </button>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-cream text-xs font-bold shadow-terracotta transition-colors"
          >
            <LayoutDashboard size={14} /> Return to Dashboard
          </button>
        </div>
      </div>
    </div>
  );
};

export default AccessDenied;
