import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AnalyticsSummary, CompilerLogRecord } from '../../types.ts';

interface MonitoringStats {
  startedCount: number;
  activeCount: number;
  answeredAllCount: number;
  incompleteActiveCount: number;
  submittedCount: number;
  incompleteExpiredCount: number;
  disqualifiedCount?: number;
  compilerErrorCount: number;
}

interface RecoveryStatusSummary {
  totalAttempts: number;
  submitted: number;
  inProgress: number;
  incompleteExpired: number;
  disqualified: number;
  needsRecovery: number;
}

interface RecoveryAttemptRow {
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
}

interface AdminAnalyticsTabProps {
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
  monitoringStats?: MonitoringStats;
  compilerLogs?: CompilerLogRecord[];
  totalQuestions?: number;
  recoveryStatus?: {
    summary: RecoveryStatusSummary;
    attempts: RecoveryAttemptRow[];
  } | null;
}

const PIE_COLORS = ['#102C54', '#741B35'];

export function AdminAnalyticsTab({
  analytics,
  activeSessions,
  monitoringStats,
  compilerLogs = [],
  totalQuestions = 50,
  recoveryStatus = null,
}: AdminAnalyticsTabProps) {
  const kpis = [
    { label: 'Total Registered', value: analytics.totalRegistered, accent: 'text-[#102C54]' },
    { label: 'Exam Attempts', value: analytics.totalAttempts, accent: 'text-[#102C54]' },
    { label: 'Completed Exams', value: analytics.completedAttempts, accent: 'text-[#102C54]' },
    { label: 'Pending Students', value: analytics.pendingStudents, accent: 'text-[#741B35]' },
    { label: 'Pass Percentage', value: `${analytics.passPercentage.toFixed(1)}%`, accent: 'text-[#102C54]' },
    { label: 'Average Score', value: analytics.averageFinalScore.toFixed(2), accent: 'text-[#102C54]' },
    { label: 'Highest Score', value: analytics.highestFinalScore.toFixed(2), accent: 'text-[#741B35]' },
    { label: 'Certificates Issued', value: analytics.totalCertificates, accent: 'text-[#102C54]' },
  ];

  const statusMetrics = monitoringStats
    ? [
        { label: 'Started Attempts', value: monitoringStats.startedCount, cls: 'text-[#102C54]' },
        { label: `Active (${totalQuestions}/${totalQuestions} Ready)`, value: monitoringStats.answeredAllCount, cls: 'text-emerald-700' },
        { label: 'Active (Incomplete)', value: monitoringStats.incompleteActiveCount, cls: 'text-amber-700' },
        { label: 'Submitted Successfully', value: monitoringStats.submittedCount, cls: 'text-emerald-700' },
        { label: 'Incomplete Expired', value: monitoringStats.incompleteExpiredCount, cls: 'text-amber-700' },
        { label: 'Disqualified (Violations)', value: monitoringStats.disqualifiedCount ?? 0, cls: 'text-red-700' },
        { label: 'Compiler Failures Logged', value: monitoringStats.compilerErrorCount, cls: 'text-[#741B35]' },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((k) => (
          <div key={k.label} className="bg-white border border-[#102C54]/12 rounded-lg p-5">
            <div className="text-xs text-[#102C54]/60">{k.label}</div>
            <div className={`font-serif text-3xl font-bold tabular-nums mt-1.5 ${k.accent}`}>{k.value}</div>
          </div>
        ))}
      </div>

      {/* Submission & Completion Integrity Monitoring */}
      {statusMetrics.length > 0 && (
        <div className="bg-white border border-[#102C54]/12 rounded-lg p-5">
          <h3 className="font-serif text-lg font-bold text-[#102C54] mb-1">Submission &amp; Completion Monitoring</h3>
          <p className="text-xs text-[#102C54]/60 mb-4">
            Live tracking of compulsory {totalQuestions}-question completion and compiler reliability
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            {statusMetrics.map((m) => (
              <div key={m.label} className="p-3 rounded bg-[#FFFDF5] border border-[#102C54]/10">
                <div className="text-[11px] text-[#102C54]/65 leading-snug">{m.label}</div>
                <div className={`font-mono text-2xl font-bold tabular-nums mt-1 ${m.cls}`}>{m.value}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Live Active Examination Sessions Monitor */}
      <div className="bg-white border border-[#102C54]/12 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-[#102C54]/10 flex items-center justify-between">
          <div>
            <h3 className="font-serif text-lg font-bold text-[#102C54]">Currently Active Attempts</h3>
            <p className="text-xs text-[#102C54]/60">Live session overview and {totalQuestions}-question completion indicators</p>
          </div>
          <span className="font-mono text-sm font-semibold text-[#741B35] tabular-nums">
            {activeSessions.length} active
          </span>
        </div>

        {activeSessions.length === 0 ? (
          <div className="px-6 py-8 text-center text-xs text-[#102C54]/55">
            No students are actively taking the examination right now.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#FFFDF5] border-b border-[#102C54]/10 text-[#102C54]/65">
                <tr>
                  <th className="py-2.5 px-5 text-left font-semibold">Student</th>
                  <th className="py-2.5 px-5 text-left font-semibold">Register No</th>
                  <th className="py-2.5 px-5 text-left font-semibold">Answered</th>
                  <th className="py-2.5 px-5 text-left font-semibold">Status</th>
                  <th className="py-2.5 px-5 text-left font-semibold">Tab Switches</th>
                  <th className="py-2.5 px-5 text-left font-semibold">FS Exits</th>
                  <th className="py-2.5 px-5 text-right font-semibold">Expires At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#102C54]/8">
                {activeSessions.map((s) => (
                  <tr key={s.attemptId}>
                    <td className="py-2.5 px-5 font-medium text-[#102C54]">{s.studentName}</td>
                    <td className="py-2.5 px-5 font-mono text-[#102C54]/75">{s.registerNumber}</td>
                    <td className="py-2.5 px-5 font-mono tabular-nums">{s.answeredCount} / {totalQuestions}</td>
                    <td className="py-2.5 px-5 font-semibold">
                      <span className={s.isComplete ? 'text-emerald-700' : 'text-amber-700'}>
                        {s.isComplete ? `Ready (${totalQuestions}/${totalQuestions})` : 'Incomplete'}
                      </span>
                    </td>
                    <td className="py-2.5 px-5 font-mono tabular-nums text-[#741B35]">{s.tabSwitchCount}</td>
                    <td className="py-2.5 px-5 font-mono tabular-nums">{s.fullscreenExitCount}</td>
                    <td className="py-2.5 px-5 text-right font-mono tabular-nums">
                      {new Date(s.expiresAt).toLocaleTimeString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Attempt Recovery Audit (Read-Only) */}
      {recoveryStatus && (
        <div className="bg-white border border-[#102C54]/12 rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-[#102C54]/10 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-serif text-lg font-bold text-[#102C54]">Attempt Recovery Audit</h3>
              <p className="text-xs text-[#102C54]/60">
                Read-only verification of server-saved answers, missing questions, and submission status per attempt
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
              <span className="text-[#102C54]">Total: {recoveryStatus.summary.totalAttempts}</span>
              <span className="text-emerald-700">Submitted: {recoveryStatus.summary.submitted}</span>
              <span className={recoveryStatus.summary.needsRecovery > 0 ? 'text-amber-700 font-semibold' : 'text-[#102C54]/60'}>
                Needs Recovery: {recoveryStatus.summary.needsRecovery}
              </span>
              {recoveryStatus.summary.disqualified > 0 && (
                <span className="text-[#741B35]">Disqualified: {recoveryStatus.summary.disqualified}</span>
              )}
            </div>
          </div>

          {recoveryStatus.attempts.length === 0 ? (
            <div className="px-6 py-6 text-center text-xs text-[#102C54]/55">
              No examination attempts recorded in the database.
            </div>
          ) : (
            <div className="overflow-x-auto max-h-80 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#FFFDF5] border-b border-[#102C54]/10 text-[#102C54]/65 sticky top-0">
                  <tr>
                    <th className="py-2.5 px-5 text-left font-semibold">Student</th>
                    <th className="py-2.5 px-4 text-left font-semibold">Register No</th>
                    <th className="py-2.5 px-4 text-left font-semibold">Attempt ID</th>
                    <th className="py-2.5 px-4 text-left font-semibold">Status</th>
                    <th className="py-2.5 px-4 text-left font-semibold">Saved Answers</th>
                    <th className="py-2.5 px-4 text-left font-semibold">Expired</th>
                    <th className="py-2.5 px-4 text-left font-semibold">Result</th>
                    <th className="py-2.5 px-5 text-left font-semibold">Missing Q#</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#102C54]/8">
                  {recoveryStatus.attempts.map((a) => {
                    const isNeedsRecovery = a.status === 'in_progress' || a.status === 'incomplete_expired';
                    const isSubmitted = a.status === 'submitted' || a.status === 'auto_submitted';
                    const missingPreview =
                      a.missingQuestionNumbers.length === 0
                        ? 'None'
                        : a.missingQuestionNumbers.length <= 8
                          ? a.missingQuestionNumbers.join(', ')
                          : `${a.missingQuestionNumbers.slice(0, 8).join(', ')} (+${a.missingQuestionNumbers.length - 8} more)`;
                    return (
                      <tr key={a.attemptId} className={isNeedsRecovery ? 'bg-amber-50/50' : undefined}>
                        <td className="py-2.5 px-5 font-medium text-[#102C54] whitespace-nowrap">{a.studentName}</td>
                        <td className="py-2.5 px-4 font-mono text-[#102C54]/75 whitespace-nowrap">{a.registerNumber}</td>
                        <td className="py-2.5 px-4 font-mono text-[11px] text-[#102C54]/70 whitespace-nowrap" title={a.attemptId}>
                          {a.attemptId.slice(0, 8)}…
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap font-semibold">
                          <span
                            className={
                              isSubmitted
                                ? 'text-emerald-700'
                                : isNeedsRecovery
                                  ? 'text-amber-700'
                                  : 'text-[#741B35]'
                            }
                          >
                            {a.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap">
                          {a.savedAnswersCount} / {a.expectedCount}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          {a.isExpired ? <span className="text-amber-700 font-medium">Yes</span> : 'No'}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          {a.hasResult ? <span className="text-emerald-700 font-medium">Recorded</span> : 'None'}
                        </td>
                        <td
                          className="py-2.5 px-5 font-mono text-[11px] text-[#102C54]/70 max-w-xs truncate"
                          title={a.missingQuestionNumbers.join(', ')}
                        >
                          {missingPreview}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Compiler Service Failures Log */}
      <div className="bg-white border border-[#102C54]/12 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-[#102C54]/10 flex items-center justify-between">
          <div>
            <h3 className="font-serif text-lg font-bold text-[#102C54]">Compiler Service Error Logs</h3>
            <p className="text-xs text-[#102C54]/60">Recent remote compiler availability or timeout incidents</p>
          </div>
          <span className="font-mono text-xs font-semibold text-[#102C54]/70 tabular-nums">
            {compilerLogs.length} recent
          </span>
        </div>
        {compilerLogs.length === 0 ? (
          <div className="px-6 py-6 text-center text-xs text-[#102C54]/55">
            No compiler outages or service errors recorded.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-64 overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#FFFDF5] border-b border-[#102C54]/10 text-[#102C54]/65 sticky top-0">
                <tr>
                  <th className="py-2 px-5 text-left font-semibold">Time</th>
                  <th className="py-2 px-5 text-left font-semibold">Student</th>
                  <th className="py-2 px-5 text-left font-semibold">Provider</th>
                  <th className="py-2 px-5 text-left font-semibold">Status</th>
                  <th className="py-2 px-5 text-left font-semibold">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#102C54]/8">
                {compilerLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2 px-5 font-mono tabular-nums whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleTimeString()}
                    </td>
                    <td className="py-2 px-5 whitespace-nowrap">
                      {log.studentName} ({log.registerNumber})
                    </td>
                    <td className="py-2 px-5 font-mono">{log.provider}</td>
                    <td className="py-2 px-5 font-semibold text-[#741B35]">{log.status}</td>
                    <td className="py-2 px-5 text-[#102C54]/75 max-w-md truncate" title={log.message}>
                      {log.message}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Charts Grid */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-[#102C54]/12 rounded-lg p-6">
          <h3 className="font-serif text-lg font-bold text-[#102C54] mb-1">Score Distribution</h3>
          <p className="text-xs text-[#102C54]/60 mb-4">Normalized final scores out of 100</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.scoreDistribution}>
                <CartesianGrid strokeDasharray="3 3" stroke="#102C5418" />
                <XAxis dataKey="range" tick={{ fontSize: 11, fill: '#102C54' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#102C54' }} />
                <Tooltip />
                <Bar dataKey="count" fill="#102C54" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-[#102C54]/12 rounded-lg p-6">
          <h3 className="font-serif text-lg font-bold text-[#102C54] mb-1">Pass / Not Passed Distribution</h3>
          <p className="text-xs text-[#102C54]/60 mb-4">Based on unrounded 50.00% threshold</p>
          <div className="h-64">
            {analytics.completedAttempts === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#102C54]/55">
                No completed submissions yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={analytics.passFailData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={84}
                    paddingAngle={2}
                  >
                    {analytics.passFailData.map((entry, idx) => (
                      <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
          <div className="flex justify-center gap-6 text-xs mt-2">
            <span className="text-[#102C54] font-medium tabular-nums">Passed: {analytics.passCount}</span>
            <span className="text-[#741B35] font-medium tabular-nums">Not Passed: {analytics.failCount}</span>
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white border border-[#102C54]/12 rounded-lg p-6">
          <h3 className="font-serif text-lg font-bold text-[#102C54] mb-1">Section-wise Average (%)</h3>
          <p className="text-xs text-[#102C54]/60 mb-4">Mean attainment across Sections A–C</p>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.sectionPerformance}>
                <CartesianGrid strokeDasharray="3 3" stroke="#102C5418" />
                <XAxis dataKey="section" tick={{ fontSize: 11, fill: '#102C54' }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#102C54' }} />
                <Tooltip />
                <Bar dataKey="percentage" fill="#741B35" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-6 bg-white border border-[#102C54]/12 rounded-lg p-6 overflow-hidden">
          <h3 className="font-serif text-lg font-bold text-[#102C54] mb-1">Department Summary</h3>
          <p className="text-xs text-[#102C54]/60 mb-4">Registrations, submissions, and average scores</p>
          {analytics.departmentStats.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#102C54]/55">No registered students yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="border-b border-[#102C54]/10 text-[#102C54]/65">
                  <tr>
                    <th className="py-2 text-left font-semibold">Department</th>
                    <th className="py-2 text-right font-semibold">Registered</th>
                    <th className="py-2 text-right font-semibold">Submitted</th>
                    <th className="py-2 text-right font-semibold">Avg Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#102C54]/8">
                  {analytics.departmentStats.map((d) => (
                    <tr key={d.department}>
                      <td className="py-2.5 pr-3 text-[#102C54]">{d.department}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums">{d.registered}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums">{d.submitted}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums font-semibold">
                        {d.avgScore.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
