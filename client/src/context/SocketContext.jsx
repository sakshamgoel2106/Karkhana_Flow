import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { initial, Revisions } from '../hooks/useRevision';
import { useAuth } from './AuthContext';
import api from '../lib/api';
import { getActiveCompanyId } from '../lib/companyWorkspace';

// One connection per verified workspace/tab, including under React StrictMode.
export function SocketProvider({ children }) {
  const { user, company, membership, switchingCompany, retrySession, permissions } = useAuth();
  const [revision, setRevision] = useState(initial);
  const companyId = company?._id;
  const token = localStorage.getItem('token');
  const identity = JSON.stringify([
    user?._id,
    companyId,
    membership?._id,
    membership?.role,
    membership?.warehouseAccessMode,
    membership?.warehouseIds,
    permissions,
  ]);

  useEffect(() => {
    if (import.meta.env.VITE_SOCKET_ENABLED !== 'true' || !token || !companyId || switchingCompany) {
      return undefined;
    }

    let alive = true;
    let pending = {};
    let timer;
    let retry;

    const current = () =>
      alive && token === localStorage.getItem('token') && companyId === getActiveCompanyId();

    const socket = io(new URL(api.defaults.baseURL, window.location.origin).origin, {
      transports: ['websocket'],
      autoConnect: false,
      forceNew: true,
      auth: { companyId, token },
      reconnectionDelayMax: 10000,
      timeout: 8000,
    });

    const refresh = (key) => {
      if (!current()) return;
      pending[key] = true;
      if (timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        if (!current()) return;
        const { stock, operations } = pending;
        pending = {};
        setRevision((prev) => ({
          stock: prev.stock + (stock ? 1 : 0),
          operations: prev.operations + (operations ? 1 : 0),
          any: prev.any + 1,
        }));
      }, 180);
    };

    const sync = () => {
      refresh('stock');
      refresh('operations');
    };

    const revalidate = async () => {
      if (!current()) return;
      socket.disconnect();
      // A verified role/warehouse change remounts the workspace. For an
      // unchanged session, reconnect after the recheck completes.
      const verified = await retrySession({ silent: true });
      if (verified && current()) {
        retry = setTimeout(() => {
          if (current()) socket.connect();
        }, 3000);
      }
    };

    socket.on('inventory.updated', () => refresh('stock'));
    socket.on('operations.updated', () => refresh('operations'));
    socket.on('connect', sync);
    socket.on('workspace.revalidate', revalidate);
    socket.on('rate_limited', (payload = {}) => {
      const waitSec = Math.max(5, Number(payload?.retryAfter || 10));
      clearTimeout(retry);
      retry = setTimeout(() => {
        if (current() && !socket.connected) socket.connect();
      }, waitSec * 1000);
    });
    socket.on('connect_error', (error) => {
      if (socket.active || !current()) return;
      if (error.data?.code === 'ACCESS') {
        retrySession({ silent: true });
      } else if (error.data?.code === 'RATE_LIMITED') {
        const waitSec = Math.max(5, Number(error.data?.retryAfter || 10));
        clearTimeout(retry);
        retry = setTimeout(() => {
          if (current()) socket.connect();
        }, waitSec * 1000);
      } else {
        clearTimeout(retry);
        retry = setTimeout(() => {
          if (current()) socket.connect();
        }, 5000);
      }
    });

    const visible = () => {
      if (document.visibilityState === 'visible') sync();
    };
    document.addEventListener('visibilitychange', visible);
    socket.connect();

    return () => {
      alive = false;
      clearTimeout(timer);
      clearTimeout(retry);
      document.removeEventListener('visibilitychange', visible);
      socket.off();
      socket.disconnect();
    };
  }, [identity, companyId, switchingCompany, token, retrySession]);

  return (
    <Revisions.Provider key={identity} value={revision}>
      {children}
    </Revisions.Provider>
  );
}
