import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api, { parseApiError } from '../../lib/api';
import { formatRateLimitMessage } from '../../lib/rateLimitHelper';
import useRateLimitCooldown from '../../hooks/useRateLimitCooldown';

const ForgotPassword = () => {
  const [step, setStep] = useState(1);
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [timer, setTimer] = useState(0);
  const { remainingSeconds: cooldownSeconds, isCoolingDown, startCooldown } = useRateLimitCooldown();
  const navigate = useNavigate();

  useEffect(() => {
    let interval = null;
    if (timer > 0) {
      interval = setInterval(() => setTimer((t) => t - 1), 1000);
    }
    return () => clearInterval(interval);
  }, [timer]);

  const handleRequestOtp = async (e) => {
    e?.preventDefault();
    try {
      setLoading(true);
      setError(null);
      setMessage(null);
      const res = await api.post('/auth/forgot-password', { email });
      setMessage(res.data.message || 'OTP sent successfully');
      setStep(2);
      setTimer(60);
    } catch (err) {
      const parsed = parseApiError(err, { context: 'auth', fallback: 'Failed to request reset' });
      if (parsed.isRateLimited && parsed.retryAfter) {
        startCooldown(parsed.retryAfter);
      }
      setError(parsed.message);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    try {
      setLoading(true);
      setError(null);
      setMessage(null);
      const res = await api.post('/auth/verify-otp', { email, otp });
      // Pass the resetToken to the ResetPassword route via state
      navigate('/reset-password', { state: { email, resetToken: res.data.resetToken } });
    } catch (err) {
      const parsed = parseApiError(err, { context: 'auth', fallback: 'Failed to verify OTP' });
      if (parsed.isRateLimited && parsed.retryAfter) {
        startCooldown(parsed.retryAfter);
      }
      setError(parsed.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-espresso-50 via-[#FFFDF9] to-brand-50/40 py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-md w-full space-y-8 bg-[#FFFDF9] p-10 rounded-3xl border border-espresso-200 shadow-editorial-lg">
        <div className="text-center">
          <Link to="/" aria-label="KarkhanaFlow Home" className="inline-flex justify-center mb-4">
            <img src="/brand/karkhanaflow-logo-on-dark.png" alt="KarkhanaFlow" className="h-8 w-auto object-contain" />
          </Link>
          <h2 className="mt-2 text-2xl sm:text-3xl font-extrabold text-espresso-900 tracking-tight">Reset your password</h2>
          <p className="mt-1 text-xs font-semibold text-brand-600">Inventory for shops, warehouses, workshops, and factories.</p>
          <p className="mt-2 text-sm text-espresso-600">
            {step === 1 ? "Enter your email and we'll send you an OTP." : "Enter the 6-digit OTP sent to your email."}
          </p>
        </div>

        {step === 1 ? (
          <form className="mt-8 space-y-5" onSubmit={handleRequestOtp}>
            {(error || isCoolingDown) && (
              <div className="text-red-700 text-sm text-center bg-red-50 border border-red-200 p-3 rounded-2xl" role="alert">
                {isCoolingDown ? formatRateLimitMessage(cooldownSeconds, error) : error}
              </div>
            )}
            {message && <div className="text-emerald-700 text-sm text-center bg-emerald-50 border border-emerald-200 p-3 rounded-2xl">{message}</div>}
            <div>
              <input
                name="email"
                type="email"
                required
                className="appearance-none rounded-xl relative block w-full px-4 py-3 border border-espresso-200 bg-white placeholder-espresso-400 text-espresso-900 focus:outline-none focus:ring-2 focus:ring-brand-100 focus:border-brand-600 sm:text-sm"
                placeholder="Email address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div>
              <button
                type="submit"
                disabled={loading || isCoolingDown}
                className="w-full flex justify-center py-3 px-4 border border-transparent text-sm font-bold rounded-xl text-cream bg-brand-600 hover:bg-brand-700 shadow-terracotta focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-brand-500 disabled:opacity-70 transition-all"
              >
                {loading ? 'Sending...' : isCoolingDown ? `Try again in ${cooldownSeconds}s` : 'Send OTP'}
              </button>
            </div>
          </form>
        ) : (
          <form className="mt-8 space-y-5" onSubmit={handleVerifyOtp}>
            {(error || isCoolingDown) && (
              <div className="text-red-700 text-sm text-center bg-red-50 border border-red-200 p-3 rounded-2xl" role="alert">
                {isCoolingDown ? formatRateLimitMessage(cooldownSeconds, error) : error}
              </div>
            )}
            {message && <div className="text-emerald-700 text-sm text-center bg-emerald-50 border border-emerald-200 p-3 rounded-2xl">{message}</div>}
            <div>
              <input
                name="otp"
                type="text"
                required
                maxLength={6}
                className="appearance-none rounded-xl relative block w-full px-4 py-3 border border-espresso-200 bg-white placeholder-espresso-400 text-espresso-900 focus:outline-none focus:ring-2 focus:ring-brand-100 focus:border-brand-600 text-center tracking-widest text-lg font-mono"
                placeholder="000000"
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/[^0-9]/g, ''))}
              />
            </div>
            <div className="space-y-3">
              <button
                type="submit"
                disabled={loading || isCoolingDown || otp.length < 6}
                className="w-full flex justify-center py-3 px-4 border border-transparent text-sm font-bold rounded-xl text-cream bg-brand-600 hover:bg-brand-700 shadow-terracotta focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-brand-500 disabled:opacity-70 transition-all"
              >
                {loading ? 'Verifying...' : isCoolingDown ? `Try again in ${cooldownSeconds}s` : 'Verify OTP'}
              </button>

              <button
                type="button"
                onClick={handleRequestOtp}
                disabled={timer > 0 || loading || isCoolingDown}
                className="w-full flex justify-center py-2.5 px-4 border border-espresso-200 text-sm font-semibold rounded-xl text-espresso-700 bg-white hover:bg-espresso-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-brand-500 disabled:opacity-50 transition-colors"
              >
                {isCoolingDown ? `Rate limited (${cooldownSeconds}s)` : timer > 0 ? `Resend OTP in ${timer}s` : 'Resend OTP'}
              </button>
            </div>
          </form>
        )}

        <div className="text-center mt-4">
          <p className="text-sm text-espresso-500 mt-2">
            Remember your password?{' '}
            <Link to="/login" className="font-bold text-brand-600 hover:text-brand-700">
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
};

export default ForgotPassword;
