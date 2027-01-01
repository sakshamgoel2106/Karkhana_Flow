import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import api, { parseApiError } from '../../lib/api';
import { formatRateLimitMessage } from '../../lib/rateLimitHelper';
import useRateLimitCooldown from '../../hooks/useRateLimitCooldown';

const ResetPassword = () => {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const { remainingSeconds: cooldownSeconds, isCoolingDown, startCooldown } = useRateLimitCooldown();
  
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state || {};
  const { email, resetToken } = state;

  useEffect(() => {
    if (!email || !resetToken) {
      navigate('/forgot-password');
    }
  }, [email, resetToken, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (password !== confirmPassword) {
      return setError('Passwords do not match');
    }
    if (password.length < 6) {
      return setError('Password must be at least 6 characters');
    }

    try {
      setLoading(true);
      setError(null);
      await api.post('/auth/reset-password', { email, resetToken, password });
      alert('Password reset successful. Please login.');
      navigate('/login');
    } catch (err) {
      const parsed = parseApiError(err, { context: 'auth', fallback: 'Failed to reset password' });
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
          <h2 className="mt-2 text-2xl sm:text-3xl font-extrabold text-espresso-900 tracking-tight">Set new password</h2>
          <p className="mt-1 text-xs font-semibold text-brand-600">Inventory for shops, warehouses, workshops, and factories.</p>
        </div>
        <form className="mt-8 space-y-5" onSubmit={handleSubmit}>
          {(error || isCoolingDown) && (
            <div className="text-red-700 text-sm text-center bg-red-50 border border-red-200 p-3 rounded-2xl" role="alert">
              {isCoolingDown ? formatRateLimitMessage(cooldownSeconds, error) : error}
            </div>
          )}
          <div className="space-y-3">
            <div>
              <input
                name="password"
                type="password"
                required
                className="appearance-none rounded-xl relative block w-full px-4 py-3 border border-espresso-200 bg-white placeholder-espresso-400 text-espresso-900 focus:outline-none focus:ring-2 focus:ring-brand-100 focus:border-brand-600 sm:text-sm"
                placeholder="New Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <div>
              <input
                name="confirmPassword"
                type="password"
                required
                className="appearance-none rounded-xl relative block w-full px-4 py-3 border border-espresso-200 bg-white placeholder-espresso-400 text-espresso-900 focus:outline-none focus:ring-2 focus:ring-brand-100 focus:border-brand-600 sm:text-sm"
                placeholder="Confirm Password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </div>
          </div>

          <div>
            <button
              type="submit"
              disabled={loading || isCoolingDown}
              className="w-full flex justify-center py-3 px-4 border border-transparent text-sm font-bold rounded-xl text-cream bg-brand-600 hover:bg-brand-700 shadow-terracotta focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-brand-500 disabled:opacity-70 transition-all"
            >
              {loading ? 'Resetting...' : isCoolingDown ? `Try again in ${cooldownSeconds}s` : 'Reset Password'}
            </button>
          </div>
        </form>
        <div className="text-center mt-4">
          <p className="text-sm text-espresso-500">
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

export default ResetPassword;
