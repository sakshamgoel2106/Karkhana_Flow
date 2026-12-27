const TAB_COMPANY_KEY = 'kf:activeCompanyId';
const LEGACY_COMPANY_KEY = 'companyId';
const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;

let inMemoryCompany = null;
const workspaceListeners = new Set();

function notifyListeners() {
  for (const listener of workspaceListeners) {
    try {
      listener(inMemoryCompany);
    } catch {
      // ignore listener errors
    }
  }
}

export function isValidCompanyId(id) {
  return typeof id === 'string' && OBJECT_ID_RE.test(id.trim());
}

/**
 * Reads the tab-isolated active company ID from sessionStorage.
 * Clears any legacy shared localStorage companyId so tabs remain independent.
 */
export function getActiveCompanyId() {
  if (typeof window === 'undefined') return null;
  try {
    if (window.localStorage?.getItem(LEGACY_COMPANY_KEY)) {
      window.localStorage.removeItem(LEGACY_COMPANY_KEY);
    }
    const raw = window.sessionStorage?.getItem(TAB_COMPANY_KEY);
    if (raw && isValidCompanyId(raw)) {
      return raw.trim();
    }
    if (raw) {
      window.sessionStorage.removeItem(TAB_COMPANY_KEY);
    }
  } catch {
    return null;
  }
  return null;
}

export function setActiveCompanyId(companyId) {
  if (typeof window === 'undefined') return;
  const clean = typeof companyId === 'string' ? companyId.trim() : String(companyId || '').trim();
  try {
    if (window.localStorage?.getItem(LEGACY_COMPANY_KEY)) {
      window.localStorage.removeItem(LEGACY_COMPANY_KEY);
    }
    if (clean && isValidCompanyId(clean)) {
      window.sessionStorage?.setItem(TAB_COMPANY_KEY, clean);
    } else {
      window.sessionStorage?.removeItem(TAB_COMPANY_KEY);
    }
  } catch {
    // ignore storage errors in constrained browsers
  }
}

export function getActiveCompany() {
  return inMemoryCompany;
}

export function setActiveCompanySnapshot(company) {
  inMemoryCompany = company || null;
  notifyListeners();
}

export function clearCompanyContext() {
  inMemoryCompany = null;
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage?.removeItem(TAB_COMPANY_KEY);
      window.localStorage?.removeItem(LEGACY_COMPANY_KEY);
    } catch {
      // ignore
    }
  }
  notifyListeners();
}

export function resetCompanyState() {
  clearCompanyContext();
}

export function validateCompanyMembership(expectedCompanyId, authPayload) {
  if (!authPayload?.activeCompany?._id) {
    throw new Error('Could not verify membership in the selected company.');
  }
  if (String(authPayload.activeCompany._id) !== String(expectedCompanyId)) {
    throw new Error('Returned company workspace does not match the requested company.');
  }
  const status = authPayload?.activeMembership?.status;
  if (status && status !== 'ACTIVE' && status !== 'PENDING_REMOVAL') {
    throw new Error('Your membership in the selected company is not active.');
  }
  return authPayload;
}

export async function switchCompany(targetCompanyId, verifyFetcher) {
  if (!isValidCompanyId(String(targetCompanyId || ''))) {
    throw new Error('Invalid company identifier selected.');
  }
  const data = await verifyFetcher(String(targetCompanyId));
  validateCompanyMembership(targetCompanyId, data);
  setActiveCompanyId(String(targetCompanyId));
  setActiveCompanySnapshot(data.activeCompany);
  return data;
}

export async function refreshCompanyContext(verifyFetcher) {
  const currentId = getActiveCompanyId();
  const data = await verifyFetcher(currentId);
  if (data?.activeCompany?._id) {
    setActiveCompanyId(String(data.activeCompany._id));
    setActiveCompanySnapshot(data.activeCompany);
  } else {
    clearCompanyContext();
  }
  return data;
}

export function subscribeWorkspaceChange(listener) {
  workspaceListeners.add(listener);
  return () => workspaceListeners.delete(listener);
}
