import { FormEvent, useEffect, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { apiFetch, setSessionToken } from '../services/api.ts';
import { AuthSession } from '../types.ts';

interface AdminAuthPageProps {
  onAuthenticated: (session: AuthSession) => void;
  onNavigate: (route: string) => void;
}

export function AdminAuthPage({ onAuthenticated, onNavigate }: AdminAuthPageProps) {
  const [loading, setLoading] = useState(true);
  const [setupRequired, setSetupRequired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');

  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  useEffect(() => {
    apiFetch<{ setupRequired: boolean; envConfigured: boolean }>('/api/auth/admin/status')
      .then((res) => setSetupRequired(res.setupRequired))
      .catch(() => setError('Unable to verify administrator configuration.'))
      .finally(() => setLoading(false));
  }, []);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const session = await apiFetch<AuthSession>('/api/auth/admin/login', {
        method: 'POST',
        body: JSON.stringify({ username: username.trim(), password }),
      });
      setSessionToken(session.token);
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid credentials.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSetup(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const session = await apiFetch<AuthSession>('/api/auth/admin/setup', {
        method: 'POST',
        body: JSON.stringify({
          username: username.trim(),
          fullName: fullName.trim() || 'Competition Administrator',
          email: email.trim(),
          password,
        }),
      });
      setSessionToken(session.token);
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Setup failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#0B1F3D] text-[#FFFDF5] flex flex-col">
      <header className="border-b border-white/10">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <button
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-2 text-sm font-medium text-[#FFFDF5]/75 hover:text-[#FFFDF5] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Home
          </button>
          <span className="font-serif text-lg font-bold text-[#E8CA82]">Administrator Console</span>
          <button
            onClick={() => onNavigate('/student-login')}
            className="text-xs font-medium text-[#FFFDF5]/75 hover:text-[#FFFDF5] cursor-pointer"
          >
            Student Portal
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white text-[#102C54] rounded-xl p-8 sm:p-10 shadow-lg border border-[#D5A642]/40">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-10 h-10 rounded-lg bg-[#102C54] text-[#D5A642] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-serif text-2xl font-bold text-[#102C54]">
                {setupRequired ? 'Initial Admin Setup' : 'Admin Sign In'}
              </h1>
              <p className="text-xs text-[#102C54]/65">
                {setupRequired
                  ? 'One-time secure administrator account claim'
                  : 'Authorized faculty and organizers only'}
              </p>
            </div>
          </div>

          {error && (
            <div className="mb-5 p-3 rounded-md bg-[#741B35]/10 border border-[#741B35]/25 text-xs text-[#741B35]">
              {error}
            </div>
          )}

          {loading ? (
            <div className="py-8 text-center text-sm text-[#102C54]/60">Checking authorization status...</div>
          ) : setupRequired ? (
            <form onSubmit={handleSetup} className="space-y-4">
              <div className="p-3 rounded-md bg-[#FFFDF5] border border-[#D5A642]/50 text-xs text-[#102C54]/80 leading-relaxed">
                No administrator password is configured yet. Create the first administrator account now. This setup
                form locks permanently after creation.
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">Admin Username *</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. jit_admin"
                  className="w-full px-3.5 py-2.5 text-sm border border-[#102C54]/20 rounded-md focus:border-[#102C54] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">Full Name *</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Faculty Coordinator Name"
                  className="w-full px-3.5 py-2.5 text-sm border border-[#102C54]/20 rounded-md focus:border-[#102C54] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">Email (Optional)</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="coordinator@jit.ac.in"
                  className="w-full px-3.5 py-2.5 text-sm border border-[#102C54]/20 rounded-md focus:border-[#102C54] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">Password (min 8 chars) *</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-[#102C54]/20 rounded-md focus:border-[#102C54] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">Confirm Password *</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-[#102C54]/20 rounded-md focus:border-[#102C54] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 px-4 bg-[#741B35] hover:bg-[#561226] disabled:opacity-60 text-[#FFFDF5] text-sm font-semibold rounded-md transition-colors cursor-pointer"
              >
                {busy ? 'Creating Administrator...' : 'Claim Administrator Account'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold mb-1.5">Username or Email</label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter admin username"
                  className="w-full px-3.5 py-2.5 text-sm border border-[#102C54]/20 rounded-md focus:border-[#102C54] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">Password</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full px-3.5 py-2.5 pr-10 text-sm border border-[#102C54]/20 rounded-md focus:border-[#102C54] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#102C54]/50 hover:text-[#102C54] cursor-pointer"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 px-4 bg-[#102C54] hover:bg-[#1B3F72] disabled:opacity-60 text-[#FFFDF5] text-sm font-semibold rounded-md transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Lock className="w-4 h-4" /> {busy ? 'Verifying...' : 'Sign In to Admin Console'}
              </button>
              <p className="text-[11px] text-center text-[#102C54]/55 pt-2">
                Public administrator registration is disabled. All administrative actions are recorded in the audit log.
              </p>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
