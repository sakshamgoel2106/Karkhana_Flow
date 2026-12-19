import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import LoadErrorState from './LoadErrorState';

const ProtectedRoute = () => {
  const { user, hasCompany, loading, isSessionOutage, sessionError, retrySession, logout } = useAuth();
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
