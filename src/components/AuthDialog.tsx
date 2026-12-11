import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';

type Mode = 'signin' | 'register';

const MESSAGES: Record<string, string> = {
  'auth/invalid-credential': 'Incorrect email or password.',
  'auth/email-already-in-use': 'An account with this email already exists. Sign in instead.',
  'auth/weak-password': 'Password must be at least 6 characters.',
  'auth/invalid-email': 'Enter a valid email address.',
  'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.',
  'auth/operation-not-allowed': 'This sign-in method is not enabled for this project.',
};

function describe(error: unknown): string {
  const code = (error as { code?: string })?.code ?? '';
  return MESSAGES[code] ?? (error instanceof Error ? error.message : 'Something went wrong.');
}

export function AuthDialog({ onClose }: { onClose: () => void }) {
  const { user, signInWithGoogle, signInWithEmail, registerWithEmail, resetPassword } = useAuth();
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (user) onClose();
  }, [user, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const action = mode === 'signin' ? signInWithEmail : registerWithEmail;
      await action(email.trim(), password);
    } catch (err) {
      setError(describe(err));
    } finally {
      setBusy(false);
    }
  };

  const forgot = async () => {
    setError(null);
    setNotice(null);
    if (!email.trim()) {
      setError('Enter your email address first.');
      return;
    }
    try {
      await resetPassword(email.trim());
      setNotice('If an account exists for this email, a reset link has been sent.');
    } catch (err) {
      setError(describe(err));
    }
  };

  const input = 'w-full px-3 py-2 text-sm border border-slate-300 rounded-lg';

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-title"
        className="w-full max-w-sm bg-white rounded-xl p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 id="auth-title" className="text-base font-bold">
            {mode === 'signin' ? 'Sign in' : 'Create account'}
          </h2>
          <button type="button" onClick={onClose} className="text-xs text-slate-500">
            Close
          </button>
        </div>

        <form onSubmit={submit} className="space-y-3">
          <input
            type="email"
            required
            autoFocus
            autoComplete="email"
            aria-label="Email"
            placeholder="Email"
            className={input}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <input
            type="password"
            required
            minLength={6}
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            aria-label="Password"
            placeholder="Password"
            className={input}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {error && <p className="text-xs text-red-700">{error}</p>}
          {notice && <p className="text-xs text-emerald-700">{notice}</p>}
          <button
            type="submit"
            disabled={busy}
            className="w-full py-2 text-sm font-medium text-white bg-slate-900 rounded-lg disabled:opacity-60"
          >
            {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        <button
          type="button"
          onClick={() => {
            setError(null);
            void signInWithGoogle().then(onClose);
          }}
          className="w-full py-2 text-sm font-medium border border-slate-300 rounded-lg"
        >
          Continue with Google
        </button>

        <div className="flex justify-between text-xs text-blue-700">
          <button
            type="button"
            onClick={() => {
              setMode(mode === 'signin' ? 'register' : 'signin');
              setError(null);
              setNotice(null);
            }}
          >
            {mode === 'signin' ? 'Create an account' : 'I already have an account'}
          </button>
          {mode === 'signin' && (
            <button type="button" onClick={() => void forgot()}>
              Forgot password?
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
