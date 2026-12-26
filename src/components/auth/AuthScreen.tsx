import React, { useState } from 'react';
import { Loader2, Eye, EyeOff, Mail } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { BrandLogo } from '../common/BrandLogo';

type AuthMode = 'login' | 'signup' | 'reset';

export const AuthScreen: React.FC = () => {
  const { signInWithGoogle, login, signUp, resetPassword, authError } = useAuth();
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [phone, setPhone] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleGoogle = async () => {
    setError(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      setError(msg.replace('Firebase: ', ''));
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (!email.trim()) {
      setError('Please enter your email address.');
      return;
    }
    if (mode !== 'reset' && password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (mode === 'signup') {
      if (!ownerName.trim()) {
        setError('Please enter the shop owner name.');
        return;
      }
      if (!/^[0-9]{10}$/.test(phone.trim())) {
        setError('Please enter a valid 10-digit mobile number.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else if (mode === 'signup') {
        await signUp(email, password, ownerName, phone);
      } else {
        await resetPassword(email);
        setSuccessMsg('Password reset link sent to your email.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      if (msg.includes('operation-not-allowed')) {
        setError(
          'Email/Password login is not enabled yet in Firebase Console. Please use "Continue with Google" or enable Email/Password under Authentication → Sign-in method.'
        );
      } else {
        setError(msg.replace('Firebase: ', ''));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const activeError = error || authError;

  return (
    <div className="min-h-screen bg-[#f7f5f0] dark:bg-[#08090c] pt-safe pb-safe flex items-center justify-center p-4">
      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 dm-card rounded-2xl overflow-hidden">
        {/* Luxury Obsidian Brand Showcase Panel */}
        <div
          className="lg:col-span-5 bg-[#090a0e] text-[#f5f6f8] p-7 sm:p-9 flex flex-col justify-between gap-7 border-b lg:border-b-0 lg:border-r border-[#d4af37]/20"
          style={{
            backgroundImage:
              'radial-gradient(circle at 20% 15%, rgba(212, 175, 55, 0.14) 0%, transparent 60%)',
          }}
        >
          <div className="space-y-5">
            <BrandLogo size="hero" variant="emblem" className="border-[#d4af37]/40" />
            <div className="space-y-1.5">
              <p className="text-[11px] font-medium tracking-[0.2em] text-[#d4af37]">
                Powered by BETU AI
              </p>
              <h1 className="font-display font-extrabold text-2xl sm:text-3xl tracking-tight text-white">
                Dukaan Manager
              </h1>
              <p className="text-sm font-medium text-[#f2dda0] pt-1">
                Manage Smarter, Grow Faster.
              </p>
              <p className="text-xs text-[#c9cdd4] leading-relaxed">
                One Platform. Complete Business Control.
              </p>
            </div>
          </div>

          <div className="border-t border-[#d4af37]/20 pt-4 space-y-2 text-xs text-[#a6aab5]">
            <p>Private cloud ledger isolated per shop owner</p>
            <p>Billing, inventory, udhaar, expenses &amp; date analytics</p>
            <p>Hindi, Hinglish &amp; English voice control via BETU AI</p>
          </div>
        </div>

        {/* Sign-in Action Panel */}
        <div className="lg:col-span-7 p-6 sm:p-9 flex flex-col justify-center bg-white dark:bg-[#101218]">
          <h2 className="font-display font-bold text-xl text-[#14151a] dark:text-[#f5f6f8]">
            Sign in to your shop
          </h2>
          <p className="text-sm text-[#5a5e6b] dark:text-[#a6aab5] mt-1 mb-6">
            Use your Google account to access your business securely.
          </p>

          {activeError && (
            <div className="mb-4 p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-800 dark:text-red-200">
              {activeError}
            </div>
          )}
          {successMsg && (
            <div className="mb-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-200">
              {successMsg}
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogle}
            disabled={submitting}
            className="w-full min-h-[48px] px-4 rounded-xl btn-royal-gold disabled:opacity-60 text-sm flex items-center justify-center gap-2.5"
          >
            {submitting && !showEmailForm ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="currentColor" d="M21.35 11.1h-9.18v2.92h5.27c-.23 1.24-.92 2.29-1.97 3v2.49h3.18c1.86-1.71 2.93-4.24 2.93-7.24 0-.41-.04-.8-.23-1.17Z" />
                <path fill="currentColor" opacity=".82" d="M12.17 22c2.66 0 4.89-.88 6.52-2.39l-3.18-2.49c-.88.59-2.01.94-3.34.94-2.57 0-4.74-1.73-5.52-4.06H3.36v2.56C4.98 19.78 8.31 22 12.17 22Z" />
                <path fill="currentColor" opacity=".68" d="M6.65 14c-.2-.59-.31-1.22-.31-1.87s.11-1.28.31-1.87V7.7H3.36C2.69 9.04 2.31 10.55 2.31 12.13s.38 3.09 1.05 4.43L6.65 14Z" />
                <path fill="currentColor" opacity=".92" d="M12.17 6.2c1.45 0 2.75.5 3.77 1.48l2.83-2.83C17.05 3.25 14.82 2.26 12.17 2.26c-3.86 0-7.19 2.22-8.81 5.44l3.29 2.56c.78-2.33 2.95-4.06 5.52-4.06Z" />
              </svg>
            )}
            <span>Continue with Google</span>
          </button>

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-black/10 dark:bg-white/10" />
            <button
              type="button"
              onClick={() => {
                setShowEmailForm(!showEmailForm);
                setError(null);
              }}
              className="text-xs font-medium text-[#5a5e6b] dark:text-[#a6aab5] hover:text-[#9a7412] dark:hover:text-[#e8c96b] flex items-center gap-1.5 whitespace-nowrap"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>{showEmailForm ? 'Hide email form' : 'Use email & password'}</span>
            </button>
            <div className="h-px flex-1 bg-black/10 dark:bg-white/10" />
          </div>

          {showEmailForm && (
            <form onSubmit={handleEmailSubmit} className="space-y-3.5">
              {mode === 'signup' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#3f4452] dark:text-[#c9cdd4] mb-1">
                      Owner name
                    </label>
                    <input
                      type="text"
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      placeholder="Rajesh Sharma"
                      className="w-full min-h-[44px] px-3.5 rounded-xl border dm-hairline bg-white dark:bg-[#161922] text-sm focus:outline-none focus:ring-2 focus:ring-[#d4af37]/60"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#3f4452] dark:text-[#c9cdd4] mb-1">
                      Mobile number
                    </label>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
                      placeholder="9876543210"
                      className="w-full min-h-[44px] px-3.5 rounded-xl border dm-hairline bg-white dark:bg-[#161922] text-sm font-mono-num focus:outline-none focus:ring-2 focus:ring-[#d4af37]/60"
                      required
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#3f4452] dark:text-[#c9cdd4] mb-1">
                  Email address
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="owner@shop.com"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border dm-hairline bg-white dark:bg-[#161922] text-sm focus:outline-none focus:ring-2 focus:ring-[#d4af37]/60"
                  required
                />
              </div>

              {mode !== 'reset' && (
                <div>
                  <label className="block text-xs font-medium text-[#3f4452] dark:text-[#c9cdd4] mb-1">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      className="w-full min-h-[44px] px-3.5 pr-11 rounded-xl border dm-hairline bg-white dark:bg-[#161922] text-sm focus:outline-none focus:ring-2 focus:ring-[#d4af37]/60"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label="Toggle password visibility"
                      className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-[#5a5e6b] dark:text-[#a6aab5] hover:text-[#d4af37]"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[44px] rounded-xl bg-[#14151a] dark:bg-[#f5f6f8] text-white dark:text-[#08090c] font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60 hover:opacity-90 transition-opacity"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                {mode === 'login' ? 'Sign In' : mode === 'signup' ? 'Create Account' : 'Send Reset Link'}
              </button>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5a5e6b] dark:text-[#a6aab5]">
                {mode === 'login' ? (
                  <>
                    <button type="button" onClick={() => { setMode('signup'); setError(null); }} className="text-[#9a7412] dark:text-[#e8c96b] font-medium hover:underline">
                      New shop? Register with email
                    </button>
                    <button type="button" onClick={() => { setMode('reset'); setError(null); }} className="hover:underline">
                      Forgot password?
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={() => { setMode('login'); setError(null); setSuccessMsg(null); }} className="text-[#9a7412] dark:text-[#e8c96b] font-medium hover:underline">
                    Back to Sign In
                  </button>
                )}
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
