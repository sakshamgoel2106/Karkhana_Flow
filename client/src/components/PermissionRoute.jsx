import React, { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { usePermissions } from '../hooks/usePermissions';
import AccessDenied from '../pages/AccessDenied';

const PermissionRoute = ({
  permission,
  anyPermissions,
  allPermissions,
  children,
}) => {
  const { company } = useAuth();
  const { loading, user, can, canAny, canAll } = usePermissions();
  const currentCompanyId = company?._id ? String(company._id) : null;
  const [mountCompanyId, setMountCompanyId] = useState(currentCompanyId);
  const companyChanged = Boolean(
    mountCompanyId && currentCompanyId && mountCompanyId !== currentCompanyId
  );

  useEffect(() => {
    if (currentCompanyId && !mountCompanyId) {
      setMountCompanyId(currentCompanyId);
    }
  }, [currentCompanyId, mountCompanyId]);

  if (loading || !user) {
    return null;
  }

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

  if (!allowed) {
    if (companyChanged) {
      return <Navigate to="/" replace />;
    }
    return <AccessDenied />;
  }

  return children;
};

export default PermissionRoute;
