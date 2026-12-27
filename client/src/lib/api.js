import axios from 'axios';
import { parseApiError, focusFirstError, isFractionalUnit } from './errorHelper';
import { getActiveCompanyId } from './companyWorkspace';

const apiBase = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api/v1';
const apiOrigin = apiBase.replace(/\/api\/v1\/?$/, '');

export function resolveAssetUrl(rawUrl) {
  if (!rawUrl) return '';
  const candidate = typeof rawUrl === 'object' ? (rawUrl.url || rawUrl.src || '') : rawUrl;
  if (typeof candidate !== 'string') return '';
  const trimmed = candidate.trim();
  if (!trimmed) return '';
  if (/^(https?:|data:image\/|blob:)/i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/')) return `${apiOrigin}${trimmed}`;
  return `${apiOrigin}/${trimmed}`;
}

export function getCompanyLogoUrl(company) {
  if (!company) return '';
  return resolveAssetUrl(company.logo?.url || company.logo || company.billingSettings?.branding?.logoUrl || '');
}

export function getUserAvatarUrl(user) {
  if (!user) return '';
  return resolveAssetUrl(user.avatar?.url || user.avatarUrl || (typeof user.avatar === 'string' ? user.avatar : '') || '');
}

const api = axios.create({
  baseURL: apiBase,
  timeout: 15000,
});

// Interceptor to attach JWT token and tab-isolated active company header
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  const hasExplicitHeader =
    config.headers &&
    Object.prototype.hasOwnProperty.call(config.headers, 'x-company-id') &&
    config.headers['x-company-id'];
  if (!hasExplicitHeader) {
    const companyId = getActiveCompanyId();
    if (companyId) {
      config.headers['x-company-id'] = companyId;
    }
  }
  return config;
});

// Normalize API errors and emit confirmed session expiration events cleanly
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const url = String(error?.config?.url || '');
    const isAuthEndpoint = /\/auth\/(login|register|invite-login|google|forgot-password|verify-otp|reset-password|me)\b/.test(url);
    const parsed = parseApiError(error);
    error.parsedError = parsed;

    if (
      parsed.isAuthInvalid &&
      !isAuthEndpoint &&
      localStorage.getItem('token') &&
      typeof window !== 'undefined'
    ) {
      window.dispatchEvent(new CustomEvent('kf:session-expired', { detail: parsed }));
    }

    return Promise.reject(error);
  }
);

export { parseApiError, focusFirstError, isFractionalUnit };
export default api;
