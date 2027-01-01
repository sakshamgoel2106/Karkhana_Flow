import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import toast from 'react-hot-toast';
import api, { clearLegacyAuthToken, parseApiError } from '../lib/api';
import {
  getActiveCompanyId,
  setActiveCompanyId,
  clearCompanyContext,
  setActiveCompanySnapshot,
  switchCompany as verifyAndCommitWorkspace,
} from '../lib/companyWorkspace';

const AUTH_SYNC_CHANNEL = 'kf_auth_sync';
const AUTH_SYNC_STORAGE_KEY = 'kf_auth_event';

function broadcastAuthSync(type) {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel(AUTH_SYNC_CHANNEL);
      bc.postMessage({ type, at: Date.now() });
      bc.close();
    }
  } catch {
    // Fallback to storage ping below
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(AUTH_SYNC_STORAGE_KEY, `${type}:${Date.now()}`);
    }
  } catch {
    // Ignore
  }
}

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
    clearLegacyAuthToken();
    const hadSession = Boolean(authUserIdRef.current);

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
      // Clear React session ONLY when API confirms the cookie/session is invalid or expired (401).
      if (parsed.isAuthInvalid) {
        clearLegacyAuthToken();
        authUserIdRef.current = null;
        clearCompanyContext();
        setUser(null);
        setSessionError(hadSession ? parsed.message : null);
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
          if (retryParsed.isAuthInvalid) {
            authUserIdRef.current = null;
            clearCompanyContext();
            setUser(null);
            setSessionError(hadSession ? retryParsed.message : null);
            setIsSessionOutage(false);
          } else {
            setIsSessionOutage(true);
            setSessionError(retryParsed.message);
          }
        }
      } else {
        // Temporary network/database/serverless outage: preserve active session state cleanly.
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

  // Multi-tab session synchronization via non-sensitive BroadcastChannel / storage signal
  useEffect(() => {
    const applySyncSignal = (signalType) => {
      if (signalType === 'logout') {
        clearLegacyAuthToken();
        authUserIdRef.current = null;
        clearCompanyContext();
        setUser(null);
        setSessionError(null);
        setIsSessionOutage(false);
      } else if (signalType === 'login') {
        clearCompanyContext();
        fetchUser({ silent: true });
      }
    };

    let bc = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel(AUTH_SYNC_CHANNEL);
        bc.onmessage = (event) => applySyncSignal(event?.data?.type);
      }
    } catch {
      bc = null;
    }

    const handleStorageChange = (e) => {
      if (e.key !== AUTH_SYNC_STORAGE_KEY || !e.newValue) return;
      const [signalType] = String(e.newValue).split(':');
      applySyncSignal(signalType);
    };
    window.addEventListener('storage', handleStorageChange);
    return () => {
      window.removeEventListener('storage', handleStorageChange);
      bc?.close();
    };
  }, [fetchUser]);

  useEffect(() => {
    const handleExpired = (e) => {
      const msg = e?.detail?.message || 'Your session has expired. Please sign in again.';
      clearLegacyAuthToken();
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
    clearLegacyAuthToken();
    clearCompanyContext();
    await api.post('/auth/login', { email, password });
    await fetchUser();
    broadcastAuthSync('login');
  };

  const inviteLogin = async (email, token, password) => {
    clearLegacyAuthToken();
    clearCompanyContext();
    const res = await api.post('/auth/invite-login', { email, token, password });
    if (res.data?.company?._id) {
      setActiveCompanyId(String(res.data.company._id));
    }
    await fetchUser();
    broadcastAuthSync('login');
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
    clearLegacyAuthToken();
    clearCompanyContext();
    await api.post('/auth/register', { name, email, password, role });
    await fetchUser();
    broadcastAuthSync('login');
  };

  const googleLogin = async (credential) => {
    clearLegacyAuthToken();
    clearCompanyContext();
    await api.post('/auth/google', { credential });
    await fetchUser();
    broadcastAuthSync('login');
  };

  const logout = async () => {
    if (switchAbortRef.current) {
      switchAbortRef.current.abort();
      switchAbortRef.current = null;
    }
    clearLegacyAuthToken();
    authUserIdRef.current = null;
    clearCompanyContext();
    setUser(null);
    setSessionError(null);
    setIsSessionOutage(false);
    setSwitchingCompany(false);
    broadcastAuthSync('logout');
    try {
      await api.post('/auth/logout');
    } catch {
      // Best-effort server cookie clear
    }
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
