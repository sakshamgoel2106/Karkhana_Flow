import axios from 'axios';
import toast from 'react-hot-toast';
import { parseApiError, focusFirstError, isFractionalUnit } from './errorHelper';
import { isSafeIdempotentRead, createRateLimitNotifier } from './rateLimitHelper';

const rateLimitNotifier = createRateLimitNotifier();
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
  withCredentials: true,
});

// Remove any legacy token left in localStorage by older builds
export function clearLegacyAuthToken() {
  try {
    if (typeof window !== 'undefined' && window.localStorage?.getItem('token')) {
      window.localStorage.removeItem('token');
    }
  } catch {
    // Ignore storage access errors
  }
}

clearLegacyAuthToken();

// Attach CSRF non-simple header, cookie-transport marker, and per-tab company header
api.interceptors.request.use((config) => {
  config.headers = config.headers || {};
  config.headers['X-Requested-With'] = 'KarkhanaFlow';
  config.headers['X-Auth-Transport'] = 'cookie';

  const hasExplicitHeader =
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

// Normalize API errors and emit confirmed session expiration / rate-limit events cleanly
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const url = String(error?.config?.url || '');
    const isAuthEndpoint = /\/auth\/(login|register|invite-login|google|forgot-password|verify-otp|reset-password|logout|me)\b/.test(url);
    const parsed = parseApiError(error);
    error.parsedError = parsed;

    if (parsed.isRateLimited) {
      if (
        isSafeIdempotentRead(error.config) &&
        parsed.retryAfter > 0 &&
        parsed.retryAfter <= 3
      ) {
        error.config._kfRateLimitRetried = true;
        await new Promise((resolve) => setTimeout(resolve, parsed.retryAfter * 1000));
        return api.request(error.config);
      }

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('kf:rate-limited', { detail: parsed }));
      }

      const inlineFormHandlesBanner =
        Boolean(error?.config?.suppressRateLimitToast) ||
        /\/auth\/(login|register|invite-login|google|forgot-password|verify-otp|reset-password)\b/.test(url);

      if (!inlineFormHandlesBanner && rateLimitNotifier.shouldNotify(parsed.code)) {
        toast.error(parsed.message);
      }

      return Promise.reject(error);
    }

    if (
      parsed.isAuthInvalid &&
      !isAuthEndpoint &&
      typeof window !== 'undefined'
    ) {
      window.dispatchEvent(new CustomEvent('kf:session-expired', { detail: parsed }));
    }

    return Promise.reject(error);
  }
);

export { parseApiError, focusFirstError, isFractionalUnit };
export default api;
