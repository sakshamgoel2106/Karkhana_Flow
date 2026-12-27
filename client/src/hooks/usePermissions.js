import { useMemo } from 'react';
import { useAuth } from '../context/AuthContext';

export function usePermissions() {
  const {
    user,
    company,
    membership,
    role,
    permissions,
    permissionCatalog,
    loading,
  } = useAuth();

  const permissionSet = useMemo(
    () => new Set(Array.isArray(permissions) ? permissions : []),
    [permissions]
  );

  const can = (permission) => {
    if (loading || !user || !permission) return false;
    return permissionSet.has(permission);
  };

  const canAny = (list = []) => {
    if (loading || !user || !Array.isArray(list) || list.length === 0) return false;
    return list.some((p) => permissionSet.has(p));
  };

  const canAll = (list = []) => {
    if (loading || !user || !Array.isArray(list) || list.length === 0) return false;
    return list.every((p) => permissionSet.has(p));
  };

  return {
    user,
    company,
    membership,
    role,
    permissions: Array.isArray(permissions) ? permissions : [],
    permissionSet,
    permissionCatalog,
    loading,
    can,
    canAny,
    canAll,
    isCompanyAdmin: permissionSet.has('company.updateSettings'),
    isManagerOrAdmin: permissionSet.has('transfers.approve') || permissionSet.has('ledger.view'),
  };
}

export default usePermissions;
