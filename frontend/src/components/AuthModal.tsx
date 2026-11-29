import React, { useEffect, useState } from 'react';
import { X, Lock, Mail, Loader2, AlertCircle, CheckCircle2, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { apiCheckWaitlist } from '../lib/api';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenWaitlist: () => void;
  initialMode?: 'signin' | 'signup';
  prefilledEmail?: string;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  onOpenWaitlist,
  initialMode = 'signin',
  prefilledEmail = '',
}) => {
  const { signIn, signUp, session } = useAuth();
  const [mode, setMode] = useState<'signin' | 'signup'>(initialMode);
  const [email, setEmail] = useState(prefilledEmail);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isWaitlistBlocked, setIsWaitlistBlocked] = useState(false);

  const openKey = `${isOpen}:${initialMode}:${prefilledEmail}`;
  const [prevOpenKey, setPrevOpenKey] = useState(openKey);

  if (prevOpenKey !== openKey) {
    setPrevOpenKey(openKey);
    if (isOpen) {
      setMode(initialMode);
      if (prefilledEmail) {
        setEmail(prefilledEmail);
      }
      setErrorMsg(null);
      setSuccessMsg(null);
      setIsWaitlistBlocked(false);
    }
  }

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsWaitlistBlocked(false);

    const cleanEmail = email.trim();

    if (mode === 'signup' && password !== confirmPassword) {
      setErrorMsg('Паролите не съвпадат.');
      setLoading(false);
      return;
    }

    if (password.length < 6) {
      setErrorMsg('Паролата трябва да бъде поне 6 символа.');
      setLoading(false);
      return;
    }

    try {
      if (mode === 'signin') {
        const { error } = await signIn(cleanEmail, password);
        if (error) throw error;
        onClose();
      } else {
        // 1. If user already authenticated via an invite token redirect, simply set password
        if (session?.user) {
          const { error: updateErr } = await supabase.auth.updateUser({ password });
          if (updateErr) throw updateErr;
          setSuccessMsg('Паролата е зададена успешно! Влизане в таблото...');
          setTimeout(() => {
            onClose();
            window.location.href = window.location.origin + '/#jobs';
          }, 800);
          return;
        }

        // 2. Whitelist Verification
        const check = await apiCheckWaitlist(cleanEmail);
        if (!check.allowed) {
          setIsWaitlistBlocked(true);
          setErrorMsg(check.message || 'Този имейл адрес не е в списъка с одобрени потребители. Моля, първо заявете ранен достъп през Waitlist.');
          setLoading(false);
          return;
        }

        // 3. Perform Sign Up or Set Password
        const { error: signUpError } = await signUp(cleanEmail, password);
        if (signUpError) {
          const errMsg = signUpError.message?.toLowerCase() || '';
          if (errMsg.includes('already') || errMsg.includes('registered')) {
            // User was invited by email, try signing in or updating password
            const { error: signInErr } = await signIn(cleanEmail, password);
            if (signInErr) {
              // Try updating user password directly
              const { error: updateErr } = await supabase.auth.updateUser({ password });
              if (updateErr) throw signUpError;
            }
          } else {
            throw signUpError;
          }
        } else {
          // Immediately auto-signin so the user lands straight inside the dashboard
          const { error: signInErr } = await signIn(cleanEmail, password);
          if (signInErr) {
            setSuccessMsg('Регистрацията е успешна! Можете да влезете в профила си.');
            setMode('signin');
            return;
          }
        }

        setSuccessMsg('Добре дошли! Влизане в таблото...');
        setTimeout(() => {
          onClose();
          window.location.href = window.location.origin + '/#jobs';
        }, 800);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Грешка при автентикация.';
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    setEmail('');
    setPassword('');
    setConfirmPassword('');
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsWaitlistBlocked(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/40">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        className="relative w-full max-w-md bg-surface border border-line rounded-lg shadow-sm overflow-hidden p-6 sm:p-8"
      >
        <button
          type="button"
          onClick={handleClose}
          aria-label="Затвори"
          className="absolute top-3 right-3 min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded text-muted hover:text-ink hover:bg-subtle focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        >
          <X className="w-5 h-5" />
        </button>

        <h2 id="auth-modal-title" className="text-2xl font-extrabold tracking-tight text-ink mb-4 pr-10">
          {mode === 'signin' ? 'Вход' : 'Регистрация'}
        </h2>

        <div className="flex border-b border-line mb-6" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'signin'}
            onClick={() => { setMode('signin'); setErrorMsg(null); setIsWaitlistBlocked(false); }}
            className={`min-h-[44px] pb-2 pr-4 font-semibold text-sm border-b-2 -mb-px ${
              mode === 'signin' ? 'text-ink border-ink' : 'text-muted border-transparent hover:text-ink'
            }`}
          >
            Вход
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'signup'}
            onClick={() => { setMode('signup'); setErrorMsg(null); setIsWaitlistBlocked(false); }}
            className={`min-h-[44px] pb-2 px-4 font-semibold text-sm border-b-2 -mb-px ${
              mode === 'signup' ? 'text-ink border-ink' : 'text-muted border-transparent hover:text-ink'
            }`}
          >
            Регистрация и парола
          </button>
        </div>

        {errorMsg && (
          <div role="alert" className="mb-4 p-3.5 rounded border border-line bg-subtle text-ink text-sm flex items-start gap-2.5">
            {isWaitlistBlocked ? (
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <div className="flex-1">
              <span>{errorMsg}</span>
              {isWaitlistBlocked && (
                <div className="mt-2">
                  <button
                    type="button"
                    onClick={() => {
                      handleClose();
                      onOpenWaitlist();
                    }}
                    className="min-h-[44px] text-ink font-semibold underline underline-offset-2 text-sm"
                  >
                    Подайте заявка за достъп сега
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {successMsg && (
          <div role="status" className="mb-4 p-3 rounded border border-line bg-subtle text-ink text-sm flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="auth-email" className="block text-[13px] font-semibold uppercase tracking-wider text-muted">
                Имейл адрес
              </label>
              {prefilledEmail && mode === 'signup' && (
                <span className="text-xs text-muted font-semibold flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" /> Одобрен за достъп
                </span>
              )}
            </div>
            <div className="relative">
              <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="developer@example.com"
                className="w-full pl-10 pr-3.5 min-h-[44px] rounded bg-surface border border-line text-ink placeholder:text-muted text-base focus:outline-none focus:border-ink"
              />
            </div>
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-[13px] font-semibold uppercase tracking-wider text-muted mb-1.5">
              {mode === 'signup' ? 'Създай парола' : 'Парола'}
            </label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
              <input
                id="auth-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pl-10 pr-3.5 min-h-[44px] rounded bg-surface border border-line text-ink placeholder:text-muted text-base focus:outline-none focus:border-ink"
              />
            </div>
          </div>

          {mode === 'signup' && (
            <div>
              <label htmlFor="auth-confirm" className="block text-[13px] font-semibold uppercase tracking-wider text-muted mb-1.5">
                Потвърди паролата
              </label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
                <input
                  id="auth-confirm"
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-3.5 min-h-[44px] rounded bg-surface border border-line text-ink placeholder:text-muted text-base focus:outline-none focus:border-ink"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full mt-2 min-h-[44px] px-4 rounded bg-accent text-on-accent font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Зареждане...</span>
              </>
            ) : mode === 'signin' ? (
              <span>Вход</span>
            ) : (
              <span>Завърши регистрацията и задай парола</span>
            )}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-line text-center">
          <p className="text-sm text-muted">
            Нямате одобрен акаунт?{' '}
            <button
              type="button"
              onClick={() => {
                handleClose();
                onOpenWaitlist();
              }}
              className="min-h-[44px] text-ink font-semibold underline underline-offset-2"
            >
              Поискайте достъп през Waitlist
            </button>
          </p>
        </div>
      </div>
    </div>
  );
};
