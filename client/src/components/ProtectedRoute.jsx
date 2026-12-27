import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { ShieldBan, RefreshCw, LogOut, Building2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import LoadErrorState from './LoadErrorState';

const ProtectedRoute = () => {
  const {
    user,
    hasCompany,
    loading,
    isSessionOutage,
    sessionError,
    retrySession,
    switchCompany,
    logout,
  } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-espresso-50 text-espresso-600">
        <div className="flex flex-col items-center gap-3">
          <div className="w-9 h-9 border-4 border-brand-600 border-t-transparent rounded-full animate-spin"></div>
          <span className="text-sm font-semibold text-espresso-700">Loading KarkhanaFlow...</span>
        </div>
      </div>
    );
  }

  if (!user && isSessionOutage) {
    return (
      <div className="min-h-screen bg-espresso-50 flex items-center justify-center p-4">
        <LoadErrorState
          title="Connection temporarily unavailable"
          message={sessionError || 'Unable to verify your session right now. Your sign-in session is preserved.'}
          onRetry={retrySession}
          secondaryAction={
            <button
              type="button"
              onClick={logout}
              className="px-4 py-2.5 rounded-xl bg-espresso-100 hover:bg-espresso-200 text-espresso-800 text-xs font-bold"
            >
              Sign Out
            </button>
          }
        />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // Dedicated screen when authenticated user only holds suspended / restricted memberships
  if (!hasCompany && (user.hasSuspendedMemberships || user.restrictedCompanies?.length > 0)) {
    const activeEntries = Array.isArray(user.companies) ? user.companies : [];
    const restrictedList = Array.isArray(user.restrictedCompanies) ? user.restrictedCompanies : [];
    return (
      <div className="min-h-screen bg-espresso-50 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-[#FFFDF9] rounded-3xl border border-espresso-200 shadow-editorial-lg p-8 text-center space-y-5">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-red-50 border border-red-200 text-red-600 flex items-center justify-center">
            <ShieldBan size={26} />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-extrabold text-espresso-900">Company Access Unavailable</h1>
            <p className="text-sm text-espresso-600 leading-relaxed">
              Your access to this company is currently suspended. Contact your Company Admin for assistance.
            </p>
          </div>
          {restrictedList.length > 0 && (
            <div className="text-left bg-espresso-50/80 border border-espresso-200 rounded-2xl p-3 space-y-1.5 text-xs">
              {restrictedList.map((entry) => (
                <div key={entry.membershipId} className="flex items-center justify-between gap-2">
                  <span className="font-bold text-espresso-900 truncate">
                    {entry.company?.name || 'Company Workspace'}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-red-50 text-red-700 border border-red-200">
                    {entry.status === 'PENDING_REMOVAL' ? 'Pending Review' : 'Suspended'}
                  </span>
                </div>
              ))}
            </div>
          )}
          <div className="flex flex-wrap justify-center gap-3 pt-1">
            {activeEntries.map((entry) => (
              <button
                key={entry.membershipId}
                type="button"
                onClick={() => switchCompany(entry.company._id)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-cream text-xs font-bold shadow-terracotta transition-all"
              >
                <Building2 size={14} /> Switch to {entry.company?.name}
              </button>
            ))}
            <button
              type="button"
              onClick={() => retrySession()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-espresso-200 hover:bg-espresso-50 text-espresso-800 text-xs font-bold transition-colors"
            >
              <RefreshCw size={14} /> Refresh Status
            </button>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-espresso-100 hover:bg-espresso-200 text-espresso-800 text-xs font-bold transition-colors"
            >
              <LogOut size={14} /> Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  // If user has not created or joined a company, route them to onboarding
  if (!hasCompany && location.pathname !== '/onboarding') {
    return <Navigate to="/onboarding" replace />;
  }

  // If user already belongs to a company and tries to access onboarding, send to dashboard
  if (hasCompany && location.pathname === '/onboarding') {
    return <Navigate to="/" replace />;
  }

  return <Outlet />;
};

export default ProtectedRoute;
