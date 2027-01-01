/**
 * Centralized rate-limit policy catalog for KarkhanaFlow REST APIs and Socket.IO.
 * Adjust thresholds here without scattering hardcoded limits across routes or sockets.
 */

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

const RATE_LIMIT_POLICIES = Object.freeze({
  COARSE_IP: {
    name: 'coarse_ip',
    windowMs: MINUTE,
    max: 600,
    code: 'RATE_LIMIT_EXCEEDED',
    message: 'Too many requests from this network. Please slow down and try again shortly.',
    scope: 'ip',
  },
  GENERAL_API: {
    name: 'general_api',
    windowMs: MINUTE,
    max: 300,
    code: 'RATE_LIMIT_EXCEEDED',
    message: 'Too many requests for this workspace session. Please try again shortly.',
    scope: 'company_user',
  },

  // Public & account authentication policies
  AUTH_LOGIN: {
    name: 'auth_login',
    windowMs: 15 * MINUTE,
    max: 10,
    code: 'AUTH_RATE_LIMITED',
    message: 'Too many sign-in attempts. Please wait before trying again.',
    scope: 'ip_email',
  },
  AUTH_LOGIN_IP: {
    name: 'auth_login_ip',
    windowMs: 15 * MINUTE,
    max: 30,
    code: 'AUTH_RATE_LIMITED',
    message: 'Too many sign-in attempts from this network. Please wait before trying again.',
    scope: 'ip',
  },
  AUTH_GOOGLE: {
    name: 'auth_google',
    windowMs: 15 * MINUTE,
    max: 15,
    code: 'AUTH_RATE_LIMITED',
    message: 'Too many Google sign-in attempts. Please wait before trying again.',
    scope: 'ip',
  },
  AUTH_REGISTER: {
    name: 'auth_register',
    windowMs: HOUR,
    max: 5,
    code: 'REGISTER_RATE_LIMITED',
    message: 'Too many registration requests from this network. Please try again later.',
    scope: 'ip',
  },
  AUTH_FORGOT_PASSWORD: {
    name: 'auth_forgot_password',
    windowMs: 15 * MINUTE,
    max: 3,
    code: 'OTP_RATE_LIMITED',
    message: 'Too many password reset requests. Please wait before requesting another OTP.',
    scope: 'email',
  },
  AUTH_FORGOT_PASSWORD_IP: {
    name: 'auth_forgot_password_ip',
    windowMs: 15 * MINUTE,
    max: 10,
    code: 'OTP_RATE_LIMITED',
    message: 'Too many password reset requests from this network. Please wait before trying again.',
    scope: 'ip',
  },
  AUTH_VERIFY_OTP: {
    name: 'auth_verify_otp',
    windowMs: 15 * MINUTE,
    max: 5,
    code: 'OTP_VERIFY_RATE_LIMITED',
    message: 'Too many verification attempts. Please wait before trying again.',
    scope: 'email',
  },
  AUTH_VERIFY_OTP_IP: {
    name: 'auth_verify_otp_ip',
    windowMs: 15 * MINUTE,
    max: 20,
    code: 'OTP_VERIFY_RATE_LIMITED',
    message: 'Too many verification attempts from this network. Please try again later.',
    scope: 'ip',
  },
  AUTH_RESET_PASSWORD: {
    name: 'auth_reset_password',
    windowMs: 15 * MINUTE,
    max: 5,
    code: 'OTP_VERIFY_RATE_LIMITED',
    message: 'Too many password reset confirmation attempts. Please try again shortly.',
    scope: 'email',
  },
  AUTH_RESET_PASSWORD_IP: {
    name: 'auth_reset_password_ip',
    windowMs: 15 * MINUTE,
    max: 15,
    code: 'OTP_VERIFY_RATE_LIMITED',
    message: 'Too many password reset requests from this network. Please try again later.',
    scope: 'ip',
  },
  AUTH_CHANGE_PASSWORD: {
    name: 'auth_change_password',
    windowMs: 15 * MINUTE,
    max: 5,
    code: 'PASSWORD_CHANGE_RATE_LIMITED',
    message: 'Too many password update attempts. Please wait before trying again.',
    scope: 'user',
  },

  // Authenticated tenant business policies
  INVENTORY_READ: {
    name: 'inventory_read',
    windowMs: MINUTE,
    max: 200,
    code: 'RATE_LIMIT_EXCEEDED',
    message: 'Too many inventory queries. Please wait a moment and try again.',
    scope: 'company_user',
  },
  INVENTORY_WRITE: {
    name: 'inventory_write',
    windowMs: MINUTE,
    max: 60,
    code: 'RATE_LIMIT_EXCEEDED',
    message: 'Too many stock modification requests. Please wait a moment before retrying.',
    scope: 'company_user',
  },
  INVENTORY_DECISION: {
    name: 'inventory_decision',
    windowMs: MINUTE,
    max: 30,
    code: 'RATE_LIMIT_EXCEEDED',
    message: 'Too many validation or approval requests. Please wait a moment before retrying.',
    scope: 'company_user',
  },
  PRODUCT_WRITE: {
    name: 'product_write',
    windowMs: MINUTE,
    max: 60,
    code: 'RATE_LIMIT_EXCEEDED',
    message: 'Too many catalog modification requests. Please wait a moment.',
    scope: 'company_user',
  },
  WAREHOUSE_WRITE: {
    name: 'warehouse_write',
    windowMs: MINUTE,
    max: 30,
    code: 'RATE_LIMIT_EXCEEDED',
    message: 'Too many warehouse modification requests. Please wait a moment.',
    scope: 'company_user',
  },
  PURCHASE_ORDER_WRITE: {
    name: 'purchase_order_write',
    windowMs: MINUTE,
    max: 30,
    code: 'RATE_LIMIT_EXCEEDED',
    message: 'Too many purchase order requests. Please wait a moment.',
    scope: 'company_user',
  },
  INVOICE_WRITE: {
    name: 'invoice_write',
    windowMs: MINUTE,
    max: 30,
    code: 'RATE_LIMIT_EXCEEDED',
    message: 'Too many invoice requests. Please wait a moment before retrying.',
    scope: 'company_user',
  },
  PAYMENT_WRITE: {
    name: 'payment_write',
    windowMs: MINUTE,
    max: 20,
    code: 'RATE_LIMIT_EXCEEDED',
    message: 'Too many payment requests. Please wait a moment before retrying.',
    scope: 'company_user',
  },
  FILE_UPLOAD: {
    name: 'file_upload',
    windowMs: MINUTE,
    max: 10,
    code: 'RATE_LIMIT_EXCEEDED',
    message: 'Too many file upload requests. Please wait a moment before uploading again.',
    scope: 'company_or_user',
  },
  TEAM_INVITATION: {
    name: 'team_invitation',
    windowMs: 15 * MINUTE,
    max: 10,
    code: 'RATE_LIMIT_EXCEEDED',
    message: 'Too many team invitation requests. Please wait before sending more invitations.',
    scope: 'company_user',
  },
  ROLE_PERMISSION_WRITE: {
    name: 'role_permission_write',
    windowMs: 15 * MINUTE,
    max: 20,
    code: 'RATE_LIMIT_EXCEEDED',
    message: 'Too many team access changes. Please wait before making further updates.',
    scope: 'company_user',
  },
  REPORT_EXPORT: {
    name: 'report_export',
    windowMs: MINUTE,
    max: 5,
    code: 'RATE_LIMIT_EXCEEDED',
    message: 'Too many report export requests. Please wait a moment before exporting again.',
    scope: 'company_user',
  },

  // Socket.IO realtime limits
  SOCKET_CONNECT: {
    name: 'socket_connect',
    windowMs: MINUTE,
    max: 30,
    code: 'RATE_LIMITED',
    message: 'Too many real-time connection attempts. Please retry shortly.',
    scope: 'ip',
  },
  SOCKET_AUTH: {
    name: 'socket_auth',
    windowMs: MINUTE,
    max: 20,
    code: 'RATE_LIMITED',
    message: 'Too many socket authentication attempts. Please retry shortly.',
    scope: 'ip',
  },
  SOCKET_EVENT: {
    name: 'socket_event',
    windowMs: MINUTE,
    max: 60,
    code: 'RATE_LIMITED',
    message: 'Too many incoming real-time events. Please slow down.',
    scope: 'company_user',
  },
});

const SOCKET_CONCURRENT_LIMIT_PER_USER = 5;
const IN_MEMORY_MAX_BUCKETS = 5000;

module.exports = {
  RATE_LIMIT_POLICIES,
  SOCKET_CONCURRENT_LIMIT_PER_USER,
  IN_MEMORY_MAX_BUCKETS,
};
