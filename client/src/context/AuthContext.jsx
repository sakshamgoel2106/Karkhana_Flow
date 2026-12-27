import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import toast from 'react-hot-toast';
import api, { parseApiError } from '../lib/api';
import {
  getActiveCompanyId,
  setActiveCompanyId,
  clearCompanyContext,
  setActiveCompanySnapshot,
  switchCompany as verifyAndCommitWorkspace,
} from '../lib/companyWorkspace';

const AuthContext = createContext();

export const useAuth = () => useContext(AuthContext);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [switchingCompany, setSwitchingCompany] = useState(false);
  const [sessionError, setSessionError] = useState(null);
  const [isSessionOutage, setIsSessionOutage] = useState(false);

  const switchSeqRef = useRef(0);
  const switchAbortRef = useRef(null);
  const authUserIdRef = useRef(null);

  const syncUserPayload = useCallback((payload) => {
    const incomingUserId = payload?._id ? String(payload._id) : null;
    if (authUserIdRef.current && incomingUserId && authUserIdRef.current !== incomingUserId) {
      // Authenticated account changed: drop stale per-tab company state
      clearCompanyContext();
    }
    authUserIdRef.current = incomingUserId;
    if (payload?.activeCompany?._id) {
      setActiveCompanyId(String(payload.activeCompany._id));
      setActiveCompanySnapshot(payload.activeCompany);
    } else {
      clearCompanyContext();
    }
    setUser(payload);
    setSessionError(null);
    setIsSessionOutage(false);
  }, []);

  const fetchUser = useCallback(async ({ silent = false } = {}) => {
    const token = localStorage.getItem('token');
    if (!token) {
      authUserIdRef.current = null;
      clearCompanyContext();
      setUser(null);
      setSessionError(null);
      setIsSessionOutage(false);
      setLoading(false);
      return null;
    }

    if (!silent) {
      setLoading(true);
    }
    try {
      const explicitTabCompany = getActiveCompanyId();
      const headers = explicitTabCompany ? { 'x-company-id': explicitTabCompany } : undefined;
      const res = await api.get('/auth/me', headers ? { headers } : undefined);
      syncUserPayload(res.data);
      return res.data;
    } catch (err) {
      const parsed = parseApiError(err, { context: 'auth' });
      // Clear session ONLY when API confirms the token/user is invalid or expired (401).
      if (parsed.isAuthInvalid) {
        localStorage.removeItem('token');
        authUserIdRef.current = null;
        clearCompanyContext();
        setUser(null);
        setSessionError(parsed.message);
        setIsSessionOutage(false);
      } else if (
        parsed.status === 403 &&
        (parsed.code === 'INVALID_COMPANY_HEADER' ||
          parsed.code === 'COMPANY_ACCESS_DENIED' ||
          parsed.code === 'MEMBERSHIP_SUSPENDED' ||
          parsed.code === 'MEMBERSHIP_PENDING_REMOVAL' ||
          parsed.code === 'NO_COMPANY_MEMBERSHIP')
      ) {
        const prevFailedCode = parsed.code;
        const prevFailedMessage = parsed.message;
        clearCompanyContext();
        try {
          const retryRes = await api.get('/auth/me');
          syncUserPayload(retryRes.data);
          if (
            (prevFailedCode === 'MEMBERSHIP_SUSPENDED' || prevFailedCode === 'MEMBERSHIP_PENDING_REMOVAL') &&
            retryRes.data?.hasCompany
          ) {
            toast.error(prevFailedMessage, { id: 'workspace-restricted-fallback' });
          }
          return retryRes.data;
        } catch (retryErr) {
          const retryParsed = parseApiError(retryErr, { context: 'auth' });
          setIsSessionOutage(true);
          setSessionError(retryParsed.message);
        }
      } else {
        // Temporary network/database/serverless outage or suspended membership: preserve stored token.
        setIsSessionOutage(true);
        setSessionError(parsed.message);
      }
      return null;
    } finally {
      setLoading(false);
    }
  }, [syncUserPayload]);

  useEffect(() => {
    fetchUser();
  }, [fetchUser]);

  // Multi-tab session synchronization: if another tab signs out or changes logged-in account,
  // re-sync this tab while preserving independent per-tab company selection otherwise.
  useEffect(() => {
    const handleStorageChange = (e) => {
      if (e.key !== 'token') return;
      if (!e.newValue) {
        authUserIdRef.current = null;
        clearCompanyContext();
        setUser(null);
        setSessionError(null);
        setIsSessionOutage(false);
      } else if (e.newValue !== e.oldValue) {
        clearCompanyContext();
        fetchUser({ silent: true });
      }
    };
    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, [fetchUser]);

  useEffect(() => {
    const handleExpired = (e) => {
      const msg = e?.detail?.message || 'Your session has expired. Please sign in again.';
      localStorage.removeItem('token');
      authUserIdRef.current = null;
      clearCompanyContext();
      setUser(null);
      setSessionError(msg);
      setIsSessionOutage(false);
      toast.error(msg, { id: 'session-expired' });
    };
    window.addEventListener('kf:session-expired', handleExpired);
    return () => window.removeEventListener('kf:session-expired', handleExpired);
  }, []);

  const login = async (email, password) => {
    clearCompanyContext();
    const res = await api.post('/auth/login', { email, password });
    localStorage.setItem('token', res.data.token);
    await fetchUser();
  };

  const inviteLogin = async (email, token, password) => {
    clearCompanyContext();
    const res = await api.post('/auth/invite-login', { email, token, password });
    localStorage.setItem('token', res.data.token);
    if (res.data?.company?._id) {
      setActiveCompanyId(String(res.data.company._id));
    }
    await fetchUser();
    return res.data;
  };

  const acceptInvitation = async (inviteToken) => {
    const res = await api.post('/companies/invitations/accept', { token: inviteToken });
    const targetCompId = res.data?.company?._id ? String(res.data.company._id) : null;
    if (targetCompId) {
      // Switch explicitly into newly joined company workspace in this tab only
      const verified = await verifyAndCommitWorkspace(targetCompId, async (cid) => {
        const meRes = await api.get('/auth/me', { headers: { 'x-company-id': cid } });
        return meRes.data;
      });
      syncUserPayload(verified);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('kf:company-switched', { detail: { companyId: targetCompId } }));
      }
    } else {
      await fetchUser({ silent: true });
    }
    return res.data;
  };

  const register = async (name, email, password, role = 'WORKER') => {
    clearCompanyContext();
    const res = await api.post('/auth/register', { name, email, password, role });
    localStorage.setItem('token', res.data.token);
    await fetchUser();
  };

  const googleLogin = async (credential) => {
    clearCompanyContext();
    const res = await api.post('/auth/google', { credential });
    localStorage.setItem('token', res.data.token);
    await fetchUser();
  };

  const logout = () => {
    if (switchAbortRef.current) {
      switchAbortRef.current.abort();
      switchAbortRef.current = null;
    }
    localStorage.removeItem('token');
    authUserIdRef.current = null;
    clearCompanyContext();
    setUser(null);
    setSessionError(null);
    setIsSessionOutage(false);
    setSwitchingCompany(false);
  };

  const refreshUser = async () => {
    await fetchUser({ silent: true });
  };

  const switchCompany = async (companyId) => {
    const seq = ++switchSeqRef.current;
    if (switchAbortRef.current) {
      switchAbortRef.current.abort();
    }
    const controller = new AbortController();
    switchAbortRef.current = controller;
    setSwitchingCompany(true);

    try {
      const verifiedPayload = await verifyAndCommitWorkspace(
        companyId,
        async (targetId) => {
          const res = await api.get('/auth/me', {
            headers: { 'x-company-id': targetId },
            signal: controller.signal,
          });
          return res.data;
        }
      );

      // Only the latest non-aborted request commits React workspace state
      if (seq !== switchSeqRef.current) {
        return { stale: true };
      }

      syncUserPayload(verifiedPayload);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('kf:company-switched', { detail: { companyId } }));
      }
      return verifiedPayload;
    } catch (err) {
      if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError' || err?.name === 'AbortError') {
        return { aborted: true };
      }
      throw err;
    } finally {
      if (seq === switchSeqRef.current) {
        setSwitchingCompany(false);
        switchAbortRef.current = null;
      }
    }
  };

  return (
    <AuthContext.Provider value={{
      user,
      company: user?.activeCompany || null,
      membership: user?.activeMembership || null,
      hasCompany: user?.hasCompany ?? false,
      role: user?.activeMembership?.role || user?.role || 'WORKER',
      permissions: Array.isArray(user?.permissions) ? user.permissions : [],
      permissionCatalog: user?.permissionCatalog || null,
      login,
      inviteLogin,
      acceptInvitation,
      register,
      googleLogin,
      logout,
      refreshUser,
      switchCompany,
      switchingCompany,
      loading,
      sessionError,
      isSessionOutage,
      retrySession: fetchUser,
    }}>
      {children}
    </AuthContext.Provider>
  );
};
