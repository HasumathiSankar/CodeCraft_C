import { useCallback, useEffect, useState } from 'react';
import {
  Award,
  BarChart3,
  BookOpen,
  ClipboardCheck,
  LogOut,
  RefreshCw,
  Settings,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { AdminAnalyticsTab } from '../components/admin/AdminAnalyticsTab.tsx';
import { AdminAntiCheatingTab } from '../components/admin/AdminAntiCheatingTab.tsx';
import { AdminCertificatesTab } from '../components/admin/AdminCertificatesTab.tsx';
import { AdminQuestionsTab } from '../components/admin/AdminQuestionsTab.tsx';
import { AdminResultsTab } from '../components/admin/AdminResultsTab.tsx';
import { AdminSettingsTab } from '../components/admin/AdminSettingsTab.tsx';
import { AdminStudentsTab } from '../components/admin/AdminStudentsTab.tsx';
import { apiFetch } from '../services/api.ts';
import {
  AdminAuditLog,
  AdminQuestion,
  AnalyticsSummary,
  CertificateEligibilityRow,
  CertificateRecord,
  CodeSubmissionRecord,
  CompilerLogRecord,
  ExamActivityLog,
  ExaminationSettings,
  PublicSiteConfig,
  ResultRecord,
  StudentRecord,
  ViolationRecord,
} from '../types.ts';

type AdminTab = 'overview' | 'anticheating' | 'students' | 'questions' | 'results' | 'certificates' | 'settings';

interface AdminDashboardProps {
  adminName: string;
  config: PublicSiteConfig | null;
  onConfigChanged: () => void;
  onLogout: () => void;
  onNavigate: (route: string) => void;
}

interface OverviewPayload {
  analytics: AnalyticsSummary;
  activeSessions: Array<{
    attemptId: string;
    studentName: string;
    registerNumber: string;
    department: string;
    startedAt: string;
    expiresAt: string;
    tabSwitchCount: number;
    fullscreenExitCount: number;
    answeredCount: number;
    isComplete?: boolean;
  }>;
  monitoringStats?: {
    startedCount: number;
    activeCount: number;
    answeredAllCount: number;
    incompleteActiveCount: number;
    submittedCount: number;
    incompleteExpiredCount: number;
    disqualifiedCount?: number;
    compilerErrorCount: number;
  };
  recentViolations?: ViolationRecord[];
  recentCompilerLogs?: CompilerLogRecord[];
  recentAuditLogs: AdminAuditLog[];
  recentActivityLogs: ExamActivityLog[];
  settings: ExaminationSettings;
  questionCount: number;
}

export interface RecoveryStatusPayload {
  summary: {
    totalAttempts: number;
    submitted: number;
    inProgress: number;
    incompleteExpired: number;
    disqualified: number;
    needsRecovery: number;
  };
  attempts: Array<{
    attemptId: string;
    studentId: string;
    studentName: string;
    registerNumber: string;
    department: string;
    status: string;
    startedAt: string;
    expiresAt: string;
    submittedAt: string | null;
    isExpired: boolean;
    savedAnswersCount: number;
    expectedCount: number;
    missingQuestionNumbers: number[];
    hasResult: boolean;
  }>;
}

export function AdminDashboardPage({
  adminName,
  config,
  onConfigChanged,
  onLogout,
  onNavigate,
}: AdminDashboardProps) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [questions, setQuestions] = useState<AdminQuestion[]>([]);
  const [results, setResults] = useState<ResultRecord[]>([]);
  const [submissions, setSubmissions] = useState<CodeSubmissionRecord[]>([]);
  const [certificates, setCertificates] = useState<CertificateRecord[]>([]);
  const [eligibilityRows, setEligibilityRows] = useState<CertificateEligibilityRow[]>([]);
  const [violations, setViolations] = useState<ViolationRecord[]>([]);
  const [recoveryStatus, setRecoveryStatus] = useState<RecoveryStatusPayload | null>(null);

  const loadAll = useCallback(async () => {
    setError('');
    try {
      const [ov, st, qs, rs, ct, vl, rec] = await Promise.all([
        apiFetch<OverviewPayload>('/api/admin/overview'),
        apiFetch<{ students: StudentRecord[] }>('/api/admin/students'),
        apiFetch<{ questions: AdminQuestion[] }>('/api/admin/questions'),
        apiFetch<{ results: ResultRecord[]; submissions: CodeSubmissionRecord[] }>('/api/admin/results'),
        apiFetch<{ certificates: CertificateRecord[]; eligibilityRows?: CertificateEligibilityRow[] }>(
          '/api/admin/certificates'
        ),
        apiFetch<{ violations: ViolationRecord[] }>('/api/admin/violations'),
        apiFetch<RecoveryStatusPayload>('/api/admin/recovery-status'),
      ]);
      setOverview(ov);
      setStudents(st.students);
      setQuestions(qs.questions);
      setResults(rs.results);
      setSubmissions(rs.submissions);
      setCertificates(ct.certificates);
      setEligibilityRows(ct.eligibilityRows || []);
      setViolations(vl.violations || []);
      setRecoveryStatus(rec);
      onConfigChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load administrator data.');
    } finally {
      setLoading(false);
    }
  }, [onConfigChanged]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof BarChart3 }> = [
    { id: 'overview', label: 'Analytics & Live', icon: BarChart3 },
    { id: 'anticheating', label: 'Anti-Cheating', icon: ShieldAlert },
    { id: 'students', label: 'Students', icon: Users },
    { id: 'questions', label: 'Question Bank', icon: BookOpen },
    { id: 'results', label: 'Results', icon: ClipboardCheck },
    { id: 'certificates', label: 'Certificates', icon: Award },
    { id: 'settings', label: 'Exam & Branding', icon: Settings },
  ];

  const effectivePublicConfig: PublicSiteConfig = config || {
    eventTitle: overview?.settings.eventTitle || 'CodeCraft C – From Syntax to Solutions',
    eventSubtitle: overview?.settings.eventSubtitle || '',
    organizerLine: overview?.settings.organizerLine || '',
    examDate: overview?.settings.examDate || '',
    startTime: overview?.settings.startTime || '09:30',
    durationMinutes: overview?.settings.durationMinutes || 90,
    registrationOpen: overview?.settings.registrationOpen ?? true,
    examActive: overview?.settings.examActive ?? true,
    paperPublished: overview?.settings.paperPublished ?? true,
    leaderboardPublished: overview?.settings.leaderboardPublished ?? false,
    totalQuestions: questions.length,
    rawTotalMarks: 100,
    finalTotalMarks: 100,
    passingPercentage: 50,
    instructions: overview?.settings.instructions || '',
    jitLogoDataUrl: overview?.settings.jitLogoDataUrl || '',
    clubLogoDataUrl: overview?.settings.clubLogoDataUrl || '',
    partnerLogoDataUrl: overview?.settings.partnerLogoDataUrl || '',
    hodName: overview?.settings.hodName || 'HoD, AI & DS',
    coordinatorName: overview?.settings.coordinatorName || 'Event Coordinator',
    eventCoordinatorSigUrl: overview?.settings.eventCoordinatorSigUrl || '',
    facultyCoordinatorsSigUrl: overview?.settings.facultyCoordinatorsSigUrl || '',
    hodSigUrl: overview?.settings.hodSigUrl || '',
    compilerConfigured: true,
  };

  return (
    <div className="min-h-screen bg-[#F5F1E3]/45 flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="w-full lg:w-64 shrink-0 bg-[#0B1F3D] text-[#FFFDF5] flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-[#D5A642]/25">
        <div>
          <div className="px-6 py-5 border-b border-white/10">
            <button onClick={() => onNavigate('/')} className="font-serif text-xl font-bold text-[#FFFDF5] cursor-pointer">
              CodeCraft C
            </button>
            <div className="text-[11px] text-[#E8CA82] mt-1">Administrator Console</div>
          </div>

          <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#D5A642] text-[#0B1F3D]'
                      : 'text-[#FFFDF5]/75 hover:text-[#FFFDF5] hover:bg-white/10'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-white/10 hidden lg:block space-y-3">
          <div className="text-xs text-[#FFFDF5]/70 truncate">Signed in as {adminName}</div>
          <button
            onClick={onLogout}
            className="w-full py-2 px-3 border border-white/20 rounded-md text-xs font-semibold text-[#FFFDF5] hover:bg-white/10 inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="bg-white border-b border-[#102C54]/10 px-6 h-16 flex items-center justify-between gap-4">
          <h1 className="font-serif text-xl font-bold text-[#102C54] truncate">
            {navItems.find((n) => n.id === tab)?.label}
          </h1>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={loadAll}
              className="px-3 py-1.5 border border-[#102C54]/20 rounded-md text-xs font-semibold text-[#102C54] hover:bg-[#FFFDF5] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
            <button
              onClick={onLogout}
              className="lg:hidden px-3 py-1.5 border border-[#102C54]/20 rounded-md text-xs font-semibold text-[#102C54] cursor-pointer"
            >
              Logout
            </button>
          </div>
        </header>

        <main className="flex-1 p-5 sm:p-7">
          {error && (
            <div className="mb-5 p-4 rounded-lg bg-[#741B35]/10 border border-[#741B35]/25 text-sm text-[#741B35]">
              {error}
            </div>
          )}

          {loading || !overview ? (
            <div className="py-16 text-center text-sm text-[#102C54]/60">Loading administrator console...</div>
          ) : tab === 'overview' ? (
            <AdminAnalyticsTab
              analytics={overview.analytics}
              activeSessions={overview.activeSessions}
              monitoringStats={overview.monitoringStats}
              compilerLogs={overview.recentCompilerLogs}
              totalQuestions={overview.settings.approvedQuestionCount || 50}
              recoveryStatus={recoveryStatus}
            />
          ) : tab === 'anticheating' ? (
            <AdminAntiCheatingTab violations={violations} onRefresh={loadAll} />
          ) : tab === 'students' ? (
            <AdminStudentsTab students={students} onRefresh={loadAll} />
          ) : tab === 'questions' ? (
            <AdminQuestionsTab questions={questions} settings={overview.settings} onRefresh={loadAll} />
          ) : tab === 'results' ? (
            <AdminResultsTab
              results={results}
              submissions={submissions}
              settings={overview.settings}
              onRefresh={loadAll}
            />
          ) : tab === 'certificates' ? (
            <AdminCertificatesTab
              certificates={certificates}
              eligibilityRows={eligibilityRows}
              config={effectivePublicConfig}
              onRefresh={loadAll}
            />
          ) : (
            <AdminSettingsTab
              settings={overview.settings}
              questionCount={questions.length}
              auditLogs={overview.recentAuditLogs}
              activityLogs={overview.recentActivityLogs}
              onRefresh={loadAll}
            />
          )}
        </main>
      </div>
    </div>
  );
}
