import React, { useEffect, useState } from 'react';
import { Lock, ArrowRight, QrCode, ShieldCheck } from 'lucide-react';
import { BrandMark } from '../../components/BrandMark';
import { useAuth } from '../../contexts/AuthContext';
import { apiFetch } from '../../lib/api';
import type { StaffUser } from '../../types/mow';

interface LoginPageProps {
  onOpenCustomerPortal: () => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onOpenCustomerPortal }) => {
  const { loginSuccess } = useAuth();
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [hasEnvAdmin, setHasEnvAdmin] = useState(false);
  const [staffCount, setStaffCount] = useState(0);
  const [modeLabel, setModeLabel] = useState<'local_sqlite' | 'supabase'>('local_sqlite');
  const [loadingStatus, setLoadingStatus] = useState(true);

  const [name, setName] = useState('MOW Owner');
  const [email, setEmail] = useState('owner@mealsonwheels.in');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiFetch<{ needsBootstrap: boolean; hasEnvAdmin?: boolean; staffCount?: number; mode: 'local_sqlite' | 'supabase' }>('/api/auth/status')
      .then((res) => {
        setNeedsBootstrap(res.needsBootstrap);
        setHasEnvAdmin(Boolean(res.hasEnvAdmin));
        setStaffCount(res.staffCount ?? 0);
        setModeLabel(res.mode);
      })
      .catch(() => {})
      .finally(() => setLoadingStatus(false));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const endpoint = needsBootstrap ? '/api/auth/bootstrap' : '/api/auth/login';
      const body = needsBootstrap ? { name, email, password, phone } : { email, password };
      const data = await apiFetch<{ token: string; staff: StaffUser }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      loginSuccess(data.token, data.staff);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#111111] text-white flex flex-col justify-between p-6">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between">
        <div className="flex items-center gap-3">
          <BrandMark size={38} />
          <div>
            <span className="font-display text-lg font-bold tracking-tight text-white">MEALS ON WHEELS</span>
            <p className="text-xs text-[#FACC15]">MOW OS · Stop. Scan. Eat. Refresh.</p>
          </div>
        </div>
        <button
          onClick={onOpenCustomerPortal}
          className="flex items-center gap-2 rounded-xl border border-white/15 bg-[#1C1C1C] px-4 py-2 text-xs font-semibold text-white hover:border-[#FACC15] whitespace-nowrap shrink-0"
        >
          <QrCode className="h-4 w-4 text-[#FACC15]" />
          <span>Customer QR Preview</span>
        </button>
      </header>

      <main className="mx-auto w-full max-w-md my-auto py-8">
        <div className="rounded-2xl bg-[#1C1C1C] border border-white/10 p-7">
          <div className="flex items-center gap-2.5 text-[#FACC15] text-xs font-semibold mb-2">
            <Lock className="h-4 w-4" />
            <span>{needsBootstrap ? 'Initial Owner Setup' : 'Staff & POS Sign In'}</span>
          </div>

          <h1 className="font-display text-2xl font-bold text-white">
            {needsBootstrap ? 'Claim Owner Account' : 'Sign in to MOW OS'}
          </h1>
          <p className="mt-1.5 text-sm text-[#A3A3A3]">
            {needsBootstrap
              ? 'Create the primary Owner account to manage your food cart, staff, POS, and reports.'
              : hasEnvAdmin && staffCount === 0
                ? 'Sign in as owner@mealsonwheels.in using the MOW_ADMIN_PASSWORD configured in your Secrets.'
                : 'Enter your staff email and password assigned by the Owner.'}
          </p>

          {error && (
            <div className="mt-4 rounded-xl bg-[#EF4444]/15 border border-[#EF4444]/40 px-4 py-2.5 text-sm text-[#FCA5A5]">
              {error}
            </div>
          )}

          {loadingStatus ? (
            <div className="mt-6 h-40 rounded-xl bg-[#111111] animate-pulse" />
          ) : (
            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              {needsBootstrap && (
                <div>
                  <label className="block text-xs font-medium text-[#A3A3A3] mb-1.5">Owner Full Name</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-[#111111] px-3.5 py-2.5 text-sm text-white focus:border-[#FACC15] focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#A3A3A3] mb-1.5">Staff Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@mealsonwheels.in"
                  className="w-full rounded-xl border border-white/10 bg-[#111111] px-3.5 py-2.5 text-sm text-white focus:border-[#FACC15] focus:outline-none"
                />
              </div>

              {needsBootstrap && (
                <div>
                  <label className="block text-xs font-medium text-[#A3A3A3] mb-1.5">Phone (Optional)</label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full rounded-xl border border-white/10 bg-[#111111] px-3.5 py-2.5 text-sm text-white focus:border-[#FACC15] focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#A3A3A3] mb-1.5">
                  {needsBootstrap ? 'Choose Password (min 6 characters)' : 'Password'}
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-white/10 bg-[#111111] px-3.5 py-2.5 text-sm text-white focus:border-[#FACC15] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#FACC15] py-3 text-sm font-bold text-[#111111] hover:bg-[#FACC15]/90 disabled:opacity-50"
              >
                <span>{submitting ? 'Please wait...' : needsBootstrap ? 'Create Owner Account & Enter' : 'Sign In'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          )}

          <div className="mt-5 pt-4 border-t border-white/10 flex items-center justify-between text-xs text-[#A3A3A3]">
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-[#22C55E]" />
              <span>Role-based secure access</span>
            </span>
            <span>{modeLabel === 'supabase' ? 'Supabase Mode' : 'Local Demo / SQLite Mode'}</span>
          </div>
        </div>
      </main>

      <footer className="mx-auto w-full max-w-5xl text-center text-xs text-[#A3A3A3]">
        MEALS ON WHEELS · Fast Food &amp; Mojito Café · Customers order via Table QR without login.
      </footer>
    </div>
  );
};
