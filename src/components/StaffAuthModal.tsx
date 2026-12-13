import { useState, type FormEvent } from 'react';
import { Lock, ShieldCheck, X } from 'lucide-react';
import { apiFetch, setInMemoryStaffToken, type StaffSession } from '../lib/api';

interface StaffAuthModalProps {
  open: boolean;
  requiresFirstRunClaim: boolean;
  onClose: () => void;
  onAuthenticated: (session: StaffSession) => void;
}

export function StaffAuthModal({
  open,
  requiresFirstRunClaim,
  onClose,
  onAuthenticated,
}: StaffAuthModalProps) {
  const [staffName, setStaffName] = useState('Nurse Kavya Menon');
  const [passcode, setPasscode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = requiresFirstRunClaim ? '/api/auth/claim' : '/api/auth/login';
      const session = await apiFetch<StaffSession>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ passcode, staffName }),
      });
      setInMemoryStaffToken(session.token);
      onAuthenticated(session);
      setPasscode('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="staff-auth-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-[#0f1623]">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-teal-400 dark:bg-teal-500/15 dark:text-teal-300 dark:ring-1 dark:ring-teal-500/30">
              {requiresFirstRunClaim ? <ShieldCheck className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
            </div>
            <div>
              <h2 id="staff-auth-title" className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {requiresFirstRunClaim ? 'Claim Staff Desk Passcode' : 'Staff Desk Sign In'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {requiresFirstRunClaim
                  ? 'First-run setup: create an admin passcode for protected staff operations.'
                  : 'Authenticate to resolve escalations, approve knowledge, or edit AI rules.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close staff sign-in modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="staff-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Staff Coordinator Name
            </label>
            <input
              id="staff-name"
              type="text"
              required
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-teal-400"
            />
          </div>

          <div>
            <label htmlFor="staff-passcode" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {requiresFirstRunClaim ? 'Set New Staff Passcode (min 4 chars)' : 'Staff Passcode'}
            </label>
            <input
              id="staff-passcode"
              type="password"
              required
              minLength={4}
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder={requiresFirstRunClaim ? 'Create admin passcode' : 'Enter staff passcode'}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-teal-400"
            />
          </div>

          {error && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              {loading
                ? 'Verifying...'
                : requiresFirstRunClaim
                ? 'Claim & Sign In'
                : 'Sign In'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
