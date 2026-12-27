import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import api, { parseApiError } from '../lib/api';

const AuthContext = createContext();

export const useAuth = () => useContext(AuthContext);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState(null);
  const [isSessionOutage, setIsSessionOutage] = useState(false);

  const fetchUser = useCallback(async ({ silent = false } = {}) => {
    const token = localStorage.getItem('token');
    if (!token) {
      setUser(null);
      setSessionError(null);
      setIsSessionOutage(false);
      setLoading(false);
      return;
    }

    if (!silent) {
      setLoading(true);
    }
    try {
      const res = await api.get('/auth/me');
      setUser(res.data);
      setSessionError(null);
      setIsSessionOutage(false);
    } catch (err) {
      const parsed = parseApiError(err, { context: 'auth' });
      // Clear session ONLY when API confirms the token/user is invalid or expired (401).
      if (parsed.isAuthInvalid) {
        localStorage.removeItem('token');
        localStorage.removeItem('companyId');
        setUser(null);
        setSessionError(parsed.message);
        setIsSessionOutage(false);
      } else if (parsed.status === 403 && parsed.code === 'INVALID_COMPANY_HEADER') {
        localStorage.removeItem('companyId');
        try {
          const retryRes = await api.get('/auth/me');
          setUser(retryRes.data);
          setSessionError(null);
          setIsSessionOutage(false);
        } catch {
          setIsSessionOutage(true);
          setSessionError(parsed.message);
        }
      } else {
        // Temporary network/database/serverless outage: preserve stored session token.
        setIsSessionOutage(true);
        setSessionError(parsed.message);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchUser();
  }, [fetchUser]);

  useEffect(() => {
    const handleExpired = (e) => {
      const msg = e?.detail?.message || 'Your session has expired. Please sign in again.';
      localStorage.removeItem('token');
      localStorage.removeItem('companyId');
      setUser(null);
      setSessionError(msg);
      setIsSessionOutage(false);
      toast.error(msg, { id: 'session-expired' });
    };
    window.addEventListener('kf:session-expired', handleExpired);
    return () => window.removeEventListener('kf:session-expired', handleExpired);
  }, []);

  const login = async (email, password) => {
    localStorage.removeItem('companyId');
    const res = await api.post('/auth/login', { email, password });
    localStorage.setItem('token', res.data.token);
    await fetchUser();
  };

  const inviteLogin = async (email, token, password) => {
    localStorage.removeItem('companyId');
    const res = await api.post('/auth/invite-login', { email, token, password });
    localStorage.setItem('token', res.data.token);
    await fetchUser();
    return res.data;
  };

  const register = async (name, email, password, role = 'WORKER') => {
    localStorage.removeItem('companyId');
    const res = await api.post('/auth/register', { name, email, password, role });
    localStorage.setItem('token', res.data.token);
    await fetchUser();
  };

  const googleLogin = async (credential) => {
    localStorage.removeItem('companyId');
    const res = await api.post('/auth/google', { credential });
    localStorage.setItem('token', res.data.token);
    await fetchUser();
  };

  const logout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('companyId');
    setUser(null);
    setSessionError(null);
    setIsSessionOutage(false);
  };

  const refreshUser = async () => {
    await fetchUser({ silent: true });
  };

  const switchCompany = async (companyId) => {
    localStorage.setItem('companyId', companyId);
    await fetchUser();
  };

  return (
    <AuthContext.Provider value={{
      user,
      company: user?.activeCompany || null,
      membership: user?.activeMembership || null,
      hasCompany: user?.hasCompany ?? false,
      role: user?.activeMembership?.role || user?.role || 'WORKER',
      login,
      inviteLogin,
      register,
      googleLogin,
      logout,
      refreshUser,
      switchCompany,
      loading,
      sessionError,
      isSessionOutage,
      retrySession: fetchUser,
    }}>
      {children}
    </AuthContext.Provider>
  );
};
