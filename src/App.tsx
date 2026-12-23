import { useCallback, useEffect, useState } from 'react';
import { AdminAuthPage } from './pages/AdminAuthPage.tsx';
import { AdminDashboardPage } from './pages/AdminDashboardPage.tsx';
import { ExamPage } from './pages/ExamPage.tsx';
import { LandingPage } from './pages/LandingPage.tsx';
import { PublicLeaderboardPage } from './pages/PublicLeaderboardPage.tsx';
import { StudentAuthPage } from './pages/StudentAuthPage.tsx';
import { StudentDashboardPage } from './pages/StudentDashboardPage.tsx';
import { apiFetch, setSessionToken } from './services/api.ts';
import {
  AuthSession,
  ExaminationAttempt,
  PublicQuestion,
  PublicSiteConfig,
  SavedAnswer,
  StudentRecord,
} from './types.ts';

interface ActiveExamState {
  student: StudentRecord;
  attempt: ExaminationAttempt;
  serverNow: string;
  questions: PublicQuestion[];
  savedAnswers: SavedAnswer[];
}

export default function App() {
  const [route, setRoute] = useState<string>(() => window.location.pathname || '/');
  const [config, setConfig] = useState<PublicSiteConfig | null>(null);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [activeExam, setActiveExam] = useState<ActiveExamState | null>(null);
  const [configError, setConfigError] = useState<string>('');

  const loadConfig = useCallback(() => {
    apiFetch<PublicSiteConfig>('/api/public/config')
      .then((next) => {
        setConfig(next);
        setConfigError('');
      })
      .catch((err) => {
        setConfigError(err instanceof Error ? err.message : 'Unable to connect to the server.');
      });
  }, []);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  useEffect(() => {
    const onPop = () => setRoute(window.location.pathname || '/');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((nextRoute: string) => {
    if (window.location.pathname !== nextRoute) {
      window.history.pushState({}, '', nextRoute);
    }
    setRoute(nextRoute);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const handleLogout = useCallback(() => {
    apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    setSessionToken(null);
    setSession(null);
    setActiveExam(null);
    navigate('/');
  }, [navigate]);

  // Public Leaderboard
  if (route === '/leaderboard') {
    return <PublicLeaderboardPage onNavigate={navigate} />;
  }

  // Active Examination Workspace (highest priority for authenticated students)
  if (activeExam && session?.role === 'student') {
    return (
      <ExamPage
        key={activeExam.attempt.id}
        student={activeExam.student}
        attempt={activeExam.attempt}
        serverNow={activeExam.serverNow}
        questions={activeExam.questions}
        initialAnswers={activeExam.savedAnswers}
        enforceFullscreen={Boolean(config?.enforceFullscreen)}
        onFinished={() => {
          setActiveExam(null);
          navigate('/student-dashboard');
        }}
        onExitToDashboard={() => {
          setActiveExam(null);
          navigate('/student-dashboard');
        }}
      />
    );
  }

  // Student Dashboard
  if (route === '/student-dashboard') {
    if (session?.role !== 'student') {
      return (
        <StudentAuthPage
          config={config}
          onAuthenticated={(next) => {
            setSession(next);
            navigate('/student-dashboard');
          }}
          onNavigate={navigate}
        />
      );
    }
    return (
      <StudentDashboardPage
        onStartExam={(examPayload) => {
          setActiveExam(examPayload);
          navigate('/exam');
        }}
        onLogout={handleLogout}
        onNavigate={navigate}
      />
    );
  }

  // Admin Dashboard
  if (route === '/admin-dashboard') {
    if (session?.role !== 'admin') {
      return (
        <AdminAuthPage
          onAuthenticated={(next) => {
            setSession(next);
            navigate('/admin-dashboard');
          }}
          onNavigate={navigate}
        />
      );
    }
    const adminName =
      'username' in session.user ? session.user.fullName || session.user.username : 'Administrator';
    return (
      <AdminDashboardPage
        adminName={adminName}
        config={config}
        onConfigChanged={loadConfig}
        onLogout={handleLogout}
        onNavigate={navigate}
      />
    );
  }

  // Student Login / Registration
  if (route === '/student-login') {
    return (
      <StudentAuthPage
        config={config}
        onAuthenticated={(next) => {
          setSession(next);
          navigate('/student-dashboard');
        }}
        onNavigate={navigate}
      />
    );
  }

  // Separate Admin Login / First-Run Setup
  if (route === '/admin-login') {
    return (
      <AdminAuthPage
        onAuthenticated={(next) => {
          setSession(next);
          navigate('/admin-dashboard');
        }}
        onNavigate={navigate}
      />
    );
  }

  const connectionBanner =
    configError && !activeExam ? (
      <div className="bg-amber-50 border-b border-amber-300 px-4 py-2 text-xs text-amber-950 flex flex-wrap items-center justify-center gap-3">
        <span>{configError}</span>
        <button
          type="button"
          onClick={loadConfig}
          className="px-2.5 py-1 rounded bg-[#102C54] text-[#FFFDF5] font-semibold cursor-pointer"
        >
          Retry Connection
        </button>
      </div>
    ) : null;

  return (
    <>
      {connectionBanner}
      <LandingPage config={config} onNavigate={navigate} />
    </>
  );
}
