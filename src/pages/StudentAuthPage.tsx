import { FormEvent, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, KeyRound, LogIn, UserPlus } from 'lucide-react';
import { InstitutionalLogoStrip } from '../components/BrandMark.tsx';
import { apiFetch, setSessionToken } from '../services/api.ts';
import { AuthSession, PublicSiteConfig } from '../types.ts';

interface StudentAuthPageProps {
  config: PublicSiteConfig | null;
  onAuthenticated: (session: AuthSession) => void;
  onNavigate: (route: string) => void;
}

const DEPARTMENTS = [
  'Artificial Intelligence and Data Science',
  'Computer Science and Engineering',
  'Information Technology',
  'Electronics and Communication Engineering',
  'Electrical and Electronics Engineering',
  'Mechanical Engineering',
  'Civil Engineering',
  'Artificial Intelligence and Machine Learning',
];

export function StudentAuthPage({ config, onAuthenticated, onNavigate }: StudentAuthPageProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  // Login fields
  const [loginReg, setLoginReg] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Registration fields
  const [fullName, setFullName] = useState('');
  const [registerNumber, setRegisterNumber] = useState('');
  const [department, setDepartment] = useState(DEPARTMENTS[0]);
  const [yearOfStudy, setYearOfStudy] = useState('II Year');
  const [section, setSection] = useState('A');
  const [email, setEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError('');
    setInfo('');
    setBusy(true);
    try {
      const session = await apiFetch<AuthSession>('/api/auth/student/login', {
        method: 'POST',
        body: JSON.stringify({ registerNumber: loginReg.trim(), password: loginPassword }),
      });
      setSessionToken(session.token);
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setError('');
    setInfo('');
    if (regPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const session = await apiFetch<AuthSession>('/api/auth/student/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName: fullName.trim(),
          registerNumber: registerNumber.trim().toUpperCase(),
          department,
          yearOfStudy,
          section: section.trim().toUpperCase(),
          email: email.trim(),
          password: regPassword,
        }),
      });
      setSessionToken(session.token);
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleForgot(e: FormEvent) {
    e.preventDefault();
    setError('');
    setInfo('');
    setBusy(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/student/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ registerNumber: loginReg.trim() }),
      });
      setInfo(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process request.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#FFFDF5] flex flex-col">
      <header className="bg-white border-b border-[#102C54]/10">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <button
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-2 text-sm font-medium text-[#102C54]/75 hover:text-[#102C54] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Home
          </button>
          <span className="font-serif text-lg font-bold text-[#102C54]">Student Portal</span>
          <button
            onClick={() => onNavigate('/admin-login')}
            className="text-xs font-semibold text-[#741B35] hover:underline cursor-pointer"
          >
            Admin Login
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6 py-12">
        <div className="w-full max-w-5xl grid lg:grid-cols-12 bg-white border border-[#102C54]/15 rounded-xl overflow-hidden shadow-sm">
          {/* Left Institutional Panel */}
          <div className="lg:col-span-5 bg-[#102C54] text-[#FFFDF5] p-8 flex flex-col justify-between">
            <div className="space-y-6">
              <InstitutionalLogoStrip config={config} compact dark />
              <div>
                <p className="text-xs tracking-[0.12em] text-[#E8CA82] font-semibold">Participant Access</p>
                <h1 className="font-serif text-3xl font-bold mt-2 leading-tight">
                  CodeCraft C Student Portal
                </h1>
                <p className="text-sm text-[#FFFDF5]/75 mt-3 leading-relaxed">
                  Register with your official college register number to receive your unique participant ID and attend
                  the final-day C11 programming examination.
                </p>
              </div>
            </div>

            <div className="border-t border-white/15 pt-5 mt-8 space-y-2 text-xs text-[#FFFDF5]/80">
              <div>· 50 questions across Sections A, B &amp; C (100 marks)</div>
              <div>· {config?.durationMinutes ?? 90} minutes with automatic progress saving</div>
              <div>· Instant score out of 100 &amp; dual PDF certificates</div>
            </div>
          </div>

          {/* Right Form Panel */}
          <div className="lg:col-span-7 p-8 sm:p-10">
            <div className="flex items-center gap-1 p-1 bg-[#F5F1E3] rounded-lg mb-7 max-w-xs">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                  setInfo('');
                }}
                className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  mode === 'login' ? 'bg-white text-[#102C54] shadow-sm' : 'text-[#102C54]/65 hover:text-[#102C54]'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                  setInfo('');
                }}
                className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  mode === 'register' ? 'bg-white text-[#102C54] shadow-sm' : 'text-[#102C54]/65 hover:text-[#102C54]'
                }`}
              >
                New Registration
              </button>
            </div>

            {error && (
              <div className="mb-5 p-3.5 rounded-md bg-[#741B35]/8 border border-[#741B35]/25 text-sm text-[#741B35]">
                {error}
              </div>
            )}
            {info && (
              <div className="mb-5 p-3.5 rounded-md bg-[#102C54]/5 border border-[#102C54]/20 text-sm text-[#102C54]">
                {info}
              </div>
            )}

            {mode === 'login' && (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-[#102C54] mb-1.5">Register Number</label>
                  <input
                    type="text"
                    required
                    value={loginReg}
                    onChange={(e) => setLoginReg(e.target.value)}
                    placeholder="e.g. 711123243001"
                    className="w-full px-3.5 py-2.5 text-sm border border-[#102C54]/20 rounded-md bg-white focus:border-[#102C54] focus:outline-none uppercase font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#102C54] mb-1.5">Password</label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full px-3.5 py-2.5 pr-10 text-sm border border-[#102C54]/20 rounded-md bg-white focus:border-[#102C54] focus:outline-none"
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

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('forgot');
                      setError('');
                      setInfo('');
                    }}
                    className="text-xs font-medium text-[#741B35] hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 px-4 bg-[#102C54] hover:bg-[#1B3F72] disabled:opacity-60 text-[#FFFDF5] text-sm font-semibold rounded-md transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <LogIn className="w-4 h-4" /> {busy ? 'Signing in...' : 'Sign In to Dashboard'}
                </button>
              </form>
            )}

            {mode === 'register' && (
              <form onSubmit={handleRegister} className="space-y-4">
                {config && !config.registrationOpen && (
                  <div className="p-3 rounded-md bg-[#D5A642]/15 border border-[#D5A642]/40 text-xs text-[#102C54]">
                    Registration is currently closed by the administrator.
                  </div>
                )}

                <div className="grid sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-[#102C54] mb-1.5">Full Name *</label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="As it should appear on your certificate"
                      className="w-full px-3.5 py-2.5 text-sm border border-[#102C54]/20 rounded-md focus:border-[#102C54] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#102C54] mb-1.5">Register Number *</label>
                    <input
                      type="text"
                      required
                      value={registerNumber}
                      onChange={(e) => setRegisterNumber(e.target.value)}
                      placeholder="e.g. 711123243001"
                      className="w-full px-3.5 py-2.5 text-sm border border-[#102C54]/20 rounded-md focus:border-[#102C54] focus:outline-none uppercase font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#102C54] mb-1.5">Email Address (Optional)</label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="student@jit.ac.in"
                      className="w-full px-3.5 py-2.5 text-sm border border-[#102C54]/20 rounded-md focus:border-[#102C54] focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-[#102C54] mb-1.5">Department *</label>
                    <select
                      value={department}
                      onChange={(e) => setDepartment(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm border border-[#102C54]/20 rounded-md bg-white focus:border-[#102C54] focus:outline-none"
                    >
                      {DEPARTMENTS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#102C54] mb-1.5">Year of Study *</label>
                    <select
                      value={yearOfStudy}
                      onChange={(e) => setYearOfStudy(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm border border-[#102C54]/20 rounded-md bg-white focus:border-[#102C54] focus:outline-none"
                    >
                      <option>I Year</option>
                      <option>II Year</option>
                      <option>III Year</option>
                      <option>IV Year</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#102C54] mb-1.5">Section *</label>
                    <input
                      type="text"
                      required
                      maxLength={8}
                      value={section}
                      onChange={(e) => setSection(e.target.value)}
                      placeholder="A"
                      className="w-full px-3.5 py-2.5 text-sm border border-[#102C54]/20 rounded-md focus:border-[#102C54] focus:outline-none uppercase"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#102C54] mb-1.5">Password *</label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      className="w-full px-3.5 py-2.5 text-sm border border-[#102C54]/20 rounded-md focus:border-[#102C54] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#102C54] mb-1.5">Confirm Password *</label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full px-3.5 py-2.5 text-sm border border-[#102C54]/20 rounded-md focus:border-[#102C54] focus:outline-none"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy || (config ? !config.registrationOpen : false)}
                  className="w-full py-2.5 px-4 bg-[#741B35] hover:bg-[#561226] disabled:opacity-60 text-[#FFFDF5] text-sm font-semibold rounded-md transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" /> {busy ? 'Registering...' : 'Complete Student Registration'}
                </button>
              </form>
            )}

            {mode === 'forgot' && (
              <form onSubmit={handleForgot} className="space-y-4">
                <p className="text-sm text-[#102C54]/75">
                  Enter your register number to see password recovery instructions.
                </p>
                <input
                  type="text"
                  required
                  value={loginReg}
                  onChange={(e) => setLoginReg(e.target.value)}
                  placeholder="e.g. 711123243001"
                  className="w-full px-3.5 py-2.5 text-sm border border-[#102C54]/20 rounded-md uppercase font-mono focus:border-[#102C54] focus:outline-none"
                />
                <div className="flex gap-3">
                  <button
                    type="submit"
                    disabled={busy}
                    className="flex-1 py-2.5 px-4 bg-[#102C54] text-[#FFFDF5] text-sm font-semibold rounded-md inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4" /> Request Assistance
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('login')}
                    className="py-2.5 px-4 border border-[#102C54]/20 text-sm font-medium text-[#102C54] rounded-md cursor-pointer"
                  >
                    Back
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
