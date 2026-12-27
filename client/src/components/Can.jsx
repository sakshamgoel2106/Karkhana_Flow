import React from 'react';
import { usePermissions } from '../hooks/usePermissions';

const Can = ({
  permission,
  anyPermissions,
  allPermissions,
  fallback = null,
  children,
}) => {
  const { loading, can, canAny, canAll } = usePermissions();

  if (loading) return fallback;

  let allowed = true;
  if (permission) {
    allowed = allowed && can(permission);
  }
  if (Array.isArray(anyPermissions) && anyPermissions.length > 0) {
    allowed = allowed && canAny(anyPermissions);
  }
  if (Array.isArray(allPermissions) && allPermissions.length > 0) {
    allowed = allowed && canAll(allPermissions);
  }

  return allowed ? children : fallback;
};

export default Can;
