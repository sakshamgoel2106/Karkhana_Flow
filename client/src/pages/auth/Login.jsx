import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Eye, EyeOff, BarChart3, Boxes, Warehouse, Key, Lock, ArrowRight } from "lucide-react";
import { GoogleLogin } from '@react-oauth/google';
import toast from 'react-hot-toast';
import { parseApiError, focusFirstError } from '../../lib/api';
import { formatRateLimitMessage } from '../../lib/rateLimitHelper';
import useRateLimitCooldown from '../../hooks/useRateLimitCooldown';

const FEATURES = [
  { icon: Boxes, title: "Real-time Stock Tracking", desc: "Monitor inventory levels across every warehouse location instantly." },
  { icon: Warehouse, title: "Multi-Warehouse Support", desc: "Manage receipts, deliveries and transfers across multiple sites." },
  { icon: BarChart3, title: "Inventory Valuation & Aging", desc: "Real-time FIFO valuation, stock ledger, and aging reports at your fingertips." },
];

export default function Login() {
  const [authMethod, setAuthMethod] = useState('password'); // 'password' or 'invite'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteToken, setInviteToken] = useState('');
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const { remainingSeconds: cooldownSeconds, isCoolingDown, startCooldown } = useRateLimitCooldown();
  const formContainerRef = useRef(null);
  const { login, inviteLogin, googleLogin } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('token') || params.get('code');
    const mail = params.get('email');
    if (code) {
      setInviteToken(code);
      setAuthMethod('invite');
    }
    if (mail) {
      setEmail(mail);
    }
  }, []);

  const handleGoogleSuccess = async (credentialResponse) => {
    try {
      setLoading(true);
      setError(null);
      setFieldErrors({});
      await googleLogin(credentialResponse.credential);
      navigate('/');
    } catch (err) {
      const parsed = parseApiError(err, { context: 'auth' });
      if (parsed.isRateLimited && parsed.retryAfter) {
        startCooldown(parsed.retryAfter);
      }
      setError(parsed.message);
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    const clientErrors = {};
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      clientErrors.email = 'Enter a valid email address.';
    }
    if (!password) {
      clientErrors.password = 'Password is required.';
    }
    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      setError(Object.values(clientErrors)[0]);
      focusFirstError(clientErrors, formContainerRef);
      return;
    }
    try {
      setLoading(true);
      setError(null);
      setFieldErrors({});
      await login(email.trim(), password);
      navigate('/');
    } catch (err) {
      const parsed = parseApiError(err, { context: 'auth' });
      if (parsed.isRateLimited && parsed.retryAfter) {
        startCooldown(parsed.retryAfter);
      }
      setFieldErrors(parsed.fieldErrors || {});
      setError(parsed.message);
      focusFirstError(parsed.fieldErrors, formContainerRef);
    } finally {
      setLoading(false);
    }
  };

  const handleInviteSubmit = async (e) => {
    e.preventDefault();
    const clientErrors = {};
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      clientErrors.email = 'Enter a valid invited email address.';
    }
    if (!inviteToken.trim() || inviteToken.trim().length < 4) {
      clientErrors.token = 'Enter your single-use invitation code.';
    }
    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      setError(Object.values(clientErrors)[0]);
      focusFirstError(clientErrors, formContainerRef);
      return;
    }
    try {
      setLoading(true);
      setError(null);
      setFieldErrors({});
      await inviteLogin(email.trim(), inviteToken.trim());
      toast.success('Successfully authenticated! Welcome to your workspace.');
      navigate('/');
    } catch (err) {
      const parsed = parseApiError(err, { context: 'auth' });
      if (parsed.isRateLimited && parsed.retryAfter) {
        startCooldown(parsed.retryAfter);
      }
      setFieldErrors(parsed.fieldErrors || {});
      setError(parsed.message);
      focusFirstError(parsed.fieldErrors, formContainerRef);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex bg-espresso-50">
      {/* ── Left panel: form ── */}
      <div className="flex flex-1 flex-col justify-center px-6 py-12 lg:px-16 xl:px-24 bg-[#FFFDF9] shadow-editorial z-10 border-r border-espresso-200/70">
        <div ref={formContainerRef} className="mx-auto w-full max-w-sm">
          {/* Logo (Light canvas -> Dark charcoal + terracotta wordmark) */}
          <div className="mb-8">
            <Link to="/" aria-label="KarkhanaFlow Home" className="inline-flex items-center">
              <img
                src="/brand/karkhanaflow-logo-on-dark.png"
                alt="KarkhanaFlow"
                className="h-8 w-auto object-contain"
              />
            </Link>
          </div>

          {/* Heading */}
          <div className="mb-6">
            <h1 className="text-2xl font-extrabold tracking-tight text-espresso-900">
              {authMethod === 'password' ? 'Sign in to your account' : 'Sign in with Single-Use Code'}
            </h1>
            <p className="mt-1.5 text-sm text-espresso-500">
              {authMethod === 'password'
                ? 'Welcome back — enter your workspace credentials.'
                : 'No password required — enter your email and admin code.'}
            </p>
          </div>

          {/* Auth Method Switcher */}
          <div className="grid grid-cols-2 gap-1 p-1 bg-espresso-100/90 border border-espresso-200/70 rounded-2xl mb-5">
            <button
              type="button"
              onClick={() => { setAuthMethod('password'); setError(null); }}
              className={`py-2 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 ${
                authMethod === 'password'
                  ? 'bg-white text-brand-700 shadow-sm border border-espresso-200/60'
                  : 'text-espresso-500 hover:text-espresso-900'
              }`}
            >
              <Lock size={13} /> Password Login
            </button>
            <button
              type="button"
              onClick={() => { setAuthMethod('invite'); setError(null); }}
              className={`py-2 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 ${
                authMethod === 'invite'
                  ? 'bg-white text-brand-700 shadow-sm border border-espresso-200/60'
                  : 'text-espresso-500 hover:text-espresso-900'
              }`}
            >
              <Key size={13} /> Single-Use Code
            </button>
          </div>

          {/* Error */}
          {(error || isCoolingDown) && (
            <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50/90 px-4 py-3 text-sm text-red-700" role="alert">
              <span className="mt-0.5 shrink-0">⚠</span>
              <span>{isCoolingDown ? formatRateLimitMessage(cooldownSeconds, error) : error}</span>
            </div>
          )}

          {authMethod === 'password' ? (
            /* --- METHOD 1: STANDARD PASSWORD LOGIN --- */
            <>
              {/* Google SSO */}
              <div className="flex justify-center mb-5">
                <GoogleLogin
                  onSuccess={handleGoogleSuccess}
                  onError={() => setError('Google sign in failed')}
                  shape="rectangular"
                  size="large"
                  text="signin_with"
                  width={384}
                />
              </div>

              {/* Divider */}
              <div className="relative mb-5">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-espresso-200" />
                </div>
                <div className="relative flex justify-center">
                  <span className="bg-[#FFFDF9] px-3 text-xs font-medium text-espresso-400">or continue with email</span>
                </div>
              </div>

              {/* Form */}
              <form noValidate onSubmit={handlePasswordSubmit} className="space-y-4">
                <InputField
                  label="Email address"
                  name="email"
                  type="email"
                  value={email}
                  onChange={(v) => { setEmail(v); setFieldErrors((p) => ({ ...p, email: undefined })); }}
                  placeholder="you@company.com"
                  error={fieldErrors.email}
                  required
                />
                <InputField
                  label="Password"
                  name="password"
                  type="password"
                  value={password}
                  onChange={(v) => { setPassword(v); setFieldErrors((p) => ({ ...p, password: undefined })); }}
                  placeholder="Your password"
                  error={fieldErrors.password}
                  required
                />

                <div className="flex justify-end">
                  <Link to="/forgot-password" className="text-xs text-brand-600 hover:text-brand-700 font-semibold">
                    Forgot password?
                  </Link>
                </div>

                <button
                  type="submit"
                  disabled={loading || isCoolingDown}
                  className="w-full flex h-11 items-center justify-center rounded-xl bg-brand-600 px-4 text-sm font-bold text-cream shadow-terracotta transition-all hover:bg-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {loading ? (
                    <span className="flex items-center gap-2">
                      <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                      </svg>
                      Signing in…
                    </span>
                  ) : isCoolingDown ? `Try again in ${cooldownSeconds}s` : 'Sign in'}
                </button>
              </form>
            </>
          ) : (
            /* --- METHOD 2: SINGLE-USE INVITATION CODE (NO PASSWORD REQUIRED) --- */
            <form noValidate onSubmit={handleInviteSubmit} className="space-y-4">
              <InputField
                label="Invited Email Address"
                name="email"
                type="email"
                value={email}
                onChange={(v) => { setEmail(v); setFieldErrors((p) => ({ ...p, email: undefined })); }}
                placeholder="colleague@example.com"
                error={fieldErrors.email}
                required
              />

              <div>
                <label className="block text-sm font-semibold text-espresso-800 mb-1.5">
                  Single-Use Invitation Code
                </label>
                <div className="relative">
                  <input
                    name="token"
                    type="text"
                    value={inviteToken}
                    onChange={(e) => { setInviteToken(e.target.value); setFieldErrors((p) => ({ ...p, token: undefined })); }}
                    placeholder="Paste 64-character code from admin"
                    required
                    className={`block w-full font-mono rounded-xl border bg-white px-3.5 py-2.5 text-xs text-espresso-900 placeholder:text-espresso-400 shadow-2xs transition focus:outline-none focus:ring-2 ${
                      fieldErrors.token ? 'border-red-400 focus:border-red-500 focus:ring-red-100' : 'border-espresso-200 focus:border-brand-600 focus:ring-brand-100'
                    }`}
                  />
                </div>
                {fieldErrors.token && (
                  <p className="text-xs font-medium text-red-600 mt-1">{fieldErrors.token}</p>
                )}
                <p className="text-[11px] text-espresso-400 mt-1">
                  Issued by your Company Admin in Team & Access Management.
                </p>
              </div>

              <div className="p-3.5 bg-brand-50/70 border border-brand-200/80 rounded-2xl text-xs text-espresso-800 space-y-1">
                <p className="font-bold flex items-center gap-1.5 text-espresso-900">
                  <Key size={13} className="text-brand-600" /> Passwordless One-Click Access
                </p>
                <p className="text-espresso-600 text-[11px] leading-relaxed">
                  No password needed. Submitting this code activates your assigned warehouse scope and connects you directly to your company workspace.
                </p>
              </div>

              <button
                type="submit"
                disabled={loading || isCoolingDown || !email.trim() || !inviteToken.trim()}
                className="w-full flex h-11 items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-bold text-cream shadow-terracotta transition-all hover:bg-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2 disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {loading ? (
                  <span className="flex items-center gap-2">
                    <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                    </svg>
                    Verifying Code…
                  </span>
                ) : isCoolingDown ? (
                  `Try again in ${cooldownSeconds}s`
                ) : (
                  <>
                    Sign In with Invitation Code <ArrowRight size={16} />
                  </>
                )}
              </button>
            </form>
          )}

          <p className="mt-6 text-center text-sm text-espresso-500">
            Don't have an account or code?{' '}
            <Link to="/register" className="font-bold text-brand-600 hover:text-brand-700">
              Create one
            </Link>
          </p>
        </div>
      </div>

      {/* ── Right panel: Espresso & Terracotta Brand Showcase ── */}
      <div className="hidden lg:flex lg:flex-1 flex-col justify-between bg-gradient-to-br from-espresso-950 via-espresso-900 to-[#3D1D14] px-14 py-16 relative overflow-hidden">
        {/* Warm Terracotta Ambient Glows */}
        <div className="absolute -top-24 -right-24 h-96 w-96 rounded-full bg-brand-600/20 blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 -left-16 h-80 w-80 rounded-full bg-brand-400/15 blur-3xl pointer-events-none" />

        <div className="relative z-10">
          <div className="animate-in fade-in duration-300">
            <div className="mb-10">
              <img
                src="/brand/karkhanaflow-logo.png"
                alt="KarkhanaFlow"
                className="h-9 w-auto object-contain"
              />
            </div>
            <h2 className="text-3xl font-extrabold text-cream leading-snug tracking-tight">
              Inventory for shops, warehouses,<br />workshops, and factories.
            </h2>
            <p className="mt-4 text-base text-cream/75 max-w-md leading-relaxed">
              From receipts to deliveries, stock aging to smart audits — KarkhanaFlow gives your team total control.
            </p>
          </div>

          <div className="mt-10 space-y-5">
            {FEATURES.map((f) => (
              <div
                key={f.title}
                className="flex items-start gap-4"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-500/20 border border-brand-400/25 backdrop-blur">
                  <f.icon className="h-5 w-5 text-brand-300" />
                </div>
                <div>
                  <p className="text-sm font-bold text-cream">{f.title}</p>
                  <p className="mt-0.5 text-xs text-cream/65">{f.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Testimonial */}
        <div
          className="relative z-10 rounded-3xl border border-white/10 bg-white/[0.04] backdrop-blur-sm p-6"
        >
          <p className="text-sm text-cream/90 leading-relaxed">
            "Real-time visibility across all our locations, finally in one place. KarkhanaFlow just works."
          </p>
          <div className="mt-4 flex items-center gap-3">
            <img
              src="https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=80&h=80&fit=crop&q=80"
              alt="Marcus Chen"
              className="h-9 w-9 rounded-full object-cover border border-brand-400/30"
            />
            <div>
              <p className="text-sm font-bold text-cream">Marcus Chen</p>
              <p className="text-xs text-cream/60">Supply Chain Director</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function InputField({ label, name, placeholder, type = "text", value, onChange, error, required }) {
  const [showPassword, setShowPassword] = useState(false);

  return (
    <div>
      <label className="block text-sm font-semibold text-espresso-800 mb-1.5">{label}</label>
      <div className="relative">
        <input
          name={name}
          type={type === "password" ? (showPassword ? "text" : "password") : type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          required={required}
          aria-invalid={Boolean(error)}
          className={`block w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-espresso-900 placeholder:text-espresso-400 shadow-2xs transition focus:outline-none focus:ring-2 ${
            error ? 'border-red-400 focus:border-red-500 focus:ring-red-100' : 'border-espresso-200 focus:border-brand-600 focus:ring-brand-100'
          }`}
        />
        {type === "password" && (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setShowPassword((p) => !p)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-espresso-400 hover:text-espresso-700"
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        )}
      </div>
      {error && <p className="mt-1 text-xs font-medium text-red-600">{error}</p>}
    </div>
  );
}
