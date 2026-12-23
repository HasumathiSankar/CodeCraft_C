import { useEffect, useState } from 'react';
import { Award, CheckCircle2, Clock, Download, LogOut, Play, XCircle } from 'lucide-react';
import { InstitutionalLogoStrip } from '../components/BrandMark.tsx';
import { CertificatePreview } from '../components/CertificatePreview.tsx';
import { apiFetch } from '../services/api.ts';
import {
  CertificateRecord,
  ExaminationAttempt,
  PublicQuestion,
  PublicSiteConfig,
  ResultRecord,
  SavedAnswer,
  StudentRecord,
  ViolationRecord,
} from '../types.ts';
import { downloadCertificatePdf } from '../utils/certificatePdf.ts';

interface StudentDashboardProps {
  onStartExam: (payload: {
    student: StudentRecord;
    attempt: ExaminationAttempt;
    serverNow: string;
    questions: PublicQuestion[];
    savedAnswers: SavedAnswer[];
  }) => void;
  onLogout: () => void;
  onNavigate: (route: string) => void;
}

interface DashboardData {
  student: StudentRecord;
  config: PublicSiteConfig;
  latestAttempt: ExaminationAttempt | null;
  result: ResultRecord | null;
  certificate: CertificateRecord | null;
  certificates?: CertificateRecord[];
  violation?: ViolationRecord | null;
  canStart: boolean;
}

export function StudentDashboardPage({ onStartExam, onLogout, onNavigate }: StudentDashboardProps) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<{ id: string; message: string } | null>(null);
  const [error, setError] = useState('');
  const [recoveryNotice, setRecoveryNotice] = useState('');
  const [recovering, setRecovering] = useState(false);
  const [pendingLocalCount, setPendingLocalCount] = useState(0);

  function readLocalPending(attemptId: string): Array<{
    questionId: string;
    answerText: string;
    markedForReview: boolean;
    clientVersion: number;
  }> {
    try {
      const raw = window.localStorage.getItem(`codecraft_pending_${attemptId}`);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as Record<
        string,
        { questionId: string; answerText: string; markedForReview: boolean; clientVersion: number }
      >;
      if (!parsed || typeof parsed !== 'object') return [];
      return Object.values(parsed).filter((item) => item && typeof item.questionId === 'string');
    } catch {
      return [];
    }
  }

  async function loadDashboard() {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<DashboardData>('/api/student/dashboard');
      setData(res);
      if (res.latestAttempt?.id) {
        setPendingLocalCount(readLocalPending(res.latestAttempt.id).length);
      } else {
        setPendingLocalCount(0);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();
  }, []);

  async function syncLocalPending(attemptId: string): Promise<boolean> {
    const items = readLocalPending(attemptId);
    if (items.length === 0) return true;
    const res = await apiFetch<{
      ok: boolean;
      mergedCount: number;
      totalSavedForAttempt: number;
      expectedCount: number;
    }>('/api/student/recover-pending-answers', {
      method: 'POST',
      body: JSON.stringify({ attemptId, pendingAnswers: items }),
    });
    if (res.ok) {
      try {
        window.localStorage.removeItem(`codecraft_pending_${attemptId}`);
      } catch {
        // Ignore storage error
      }
      setPendingLocalCount(0);
      setRecoveryNotice(
        `Recovered ${res.mergedCount} unsynced answer(s) safely (${res.totalSavedForAttempt}/${res.expectedCount} saved on server).`
      );
      return true;
    }
    return false;
  }

  async function handleSyncPendingOnly() {
    if (!data?.latestAttempt) return;
    setRecovering(true);
    setError('');
    setRecoveryNotice('');
    try {
      await syncLocalPending(data.latestAttempt.id);
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sync pending answers. Local copies were kept intact.');
    } finally {
      setRecovering(false);
    }
  }

  async function handleRecoverAndSubmit() {
    if (!data?.latestAttempt) return;
    setRecovering(true);
    setError('');
    setRecoveryNotice('');
    try {
      const attemptId = data.latestAttempt.id;
      const items = readLocalPending(attemptId);
      const res = await apiFetch<{
        alreadySubmitted?: boolean;
        status: string;
      }>(`/api/student/attempts/${encodeURIComponent(attemptId)}/recover-submit`, {
        method: 'POST',
        body: JSON.stringify({ pendingAnswers: items }),
      });
      try {
        window.localStorage.removeItem(`codecraft_pending_${attemptId}`);
      } catch {
        // Ignore storage error
      }
      setPendingLocalCount(0);
      setRecoveryNotice(
        res.alreadySubmitted
          ? 'Your original examination attempt was already safely submitted.'
          : 'Your recovered answers were submitted and confirmed successfully.'
      );
      await loadDashboard();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not finalize recovered attempt. Your local answers remain untouched.'
      );
      await loadDashboard();
    } finally {
      setRecovering(false);
    }
  }

  async function handleStart() {
    if (!data) return;
    setStarting(true);
    setError('');
    try {
      // Flush any unsynced browser-saved answers BEFORE resuming or triggering expiry finalization
      if (data.latestAttempt?.status === 'in_progress' && readLocalPending(data.latestAttempt.id).length > 0) {
        await syncLocalPending(data.latestAttempt.id).catch(() => undefined);
      }

      const res = await apiFetch<{
        attempt: ExaminationAttempt;
        serverNow: string;
        questions: PublicQuestion[];
        savedAnswers: SavedAnswer[];
      }>('/api/exam/start', { method: 'POST' });

      // Attempt fullscreen gently without blocking exam entry
      try {
        if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
          document.documentElement.requestFullscreen().catch(() => undefined);
        }
      } catch {
        // Ignore fullscreen rejection in embedded frames
      }

      onStartExam({ student: data.student, ...res });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start examination.');
      await loadDashboard();
    } finally {
      setStarting(false);
    }
  }

  async function handleDownloadCertificate(cert: CertificateRecord) {
    if (!data) return;
    setDownloadingId(cert.id);
    setDownloadError(null);
    try {
      await downloadCertificatePdf(cert, 'student');
    } catch (err) {
      setDownloadError({
        id: cert.id,
        message: err instanceof Error ? err.message : 'Unable to download certificate PDF. Please try again.',
      });
    } finally {
      setDownloadingId(null);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FFFDF5] flex items-center justify-center text-sm text-[#102C54]/70">
        Loading student dashboard...
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen bg-[#FFFDF5] flex items-center justify-center p-6">
        <div className="bg-white border border-[#741B35]/25 rounded-lg p-8 max-w-md text-center space-y-4">
          <div className="text-sm font-semibold text-[#741B35]">{error || 'Session expired.'}</div>
          <button
            onClick={onLogout}
            className="px-4 py-2 bg-[#102C54] text-[#FFFDF5] text-xs font-semibold rounded-md cursor-pointer"
          >
            Return to Login
          </button>
        </div>
      </div>
    );
  }

  const { student, config, latestAttempt, result, certificate, violation, canStart } = data;
  const isResuming = latestAttempt?.status === 'in_progress';
  const isIncompleteExpired = latestAttempt?.status === 'incomplete_expired';
  const isDisqualified = latestAttempt?.status === 'disqualified';
  const rawCerts: CertificateRecord[] =
    data.certificates && data.certificates.length > 0
      ? data.certificates
      : certificate
        ? [certificate]
        : [];
  const issuedCertificates: CertificateRecord[] =
    !isDisqualified &&
    (latestAttempt?.status === 'submitted' || latestAttempt?.status === 'auto_submitted')
      ? rawCerts
      : [];
  const examStatusLabel = isDisqualified
    ? 'DISQUALIFIED'
    : isResuming
      ? 'In Progress'
      : isIncompleteExpired
        ? 'Expired (Incomplete)'
        : latestAttempt?.status === 'submitted' || latestAttempt?.status === 'auto_submitted'
          ? 'Completed'
          : 'Not Started';

  return (
    <div className="min-h-screen bg-[#FFFDF5] flex flex-col">
      <header className="bg-white border-b border-[#102C54]/10">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
          <button
            onClick={() => onNavigate('/')}
            className="font-serif text-lg font-bold text-[#102C54] cursor-pointer whitespace-nowrap"
          >
            CodeCraft C
          </button>
          <div className="flex items-center gap-4 text-xs">
            <button
              onClick={() => onNavigate('/leaderboard')}
              className="text-[#102C54]/75 hover:text-[#102C54] font-medium cursor-pointer whitespace-nowrap"
            >
              Leaderboard
            </button>
            <button
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#102C54]/20 rounded-md text-[#102C54] hover:bg-[#F5F1E3] font-semibold cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" /> Logout
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-10 space-y-8">
        {error && (
          <div className="p-4 rounded-lg bg-[#741B35]/8 border border-[#741B35]/25 text-sm text-[#741B35]">
            {error}
          </div>
        )}

        {recoveryNotice && (
          <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-900">
            {recoveryNotice}
          </div>
        )}

        {pendingLocalCount > 0 && latestAttempt?.status === 'in_progress' && (
          <section className="p-5 rounded-xl bg-amber-50 border-2 border-amber-400 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 text-xs text-amber-950">
              <div className="text-sm font-bold text-[#741B35]">
                Unsynced Examination Answers Found on This Device ({pendingLocalCount})
              </div>
              <p className="leading-relaxed">
                Your browser kept {pendingLocalCount} pending answer(s) from your original attempt. Sync them to the
                server before resuming or submitting — nothing will be overwritten.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleSyncPendingOnly}
                disabled={recovering}
                className="px-3.5 py-2 rounded-md border border-[#102C54]/25 bg-white text-[#102C54] text-xs font-semibold hover:bg-[#FFFDF5] disabled:opacity-60 cursor-pointer"
              >
                {recovering ? 'Syncing...' : 'Sync Answers Only'}
              </button>
              <button
                type="button"
                onClick={handleRecoverAndSubmit}
                disabled={recovering}
                className="px-3.5 py-2 rounded-md bg-[#741B35] hover:bg-[#561226] text-[#FFFDF5] text-xs font-semibold disabled:opacity-60 cursor-pointer"
              >
                {recovering ? 'Submitting...' : 'Sync & Submit Attempt'}
              </button>
            </div>
          </section>
        )}

        {/* Student Profile Summary Band */}
        <section className="bg-white border border-[#102C54]/12 rounded-xl p-7 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <InstitutionalLogoStrip config={config} compact />
            <h1 className="font-serif text-3xl font-bold text-[#102C54] pt-2">{student.fullName}</h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#102C54]/70">
              <span className="font-mono font-semibold text-[#102C54]">{student.studentCode}</span>
              <span>·</span>
              <span className="font-mono">{student.registerNumber}</span>
              <span>·</span>
              <span>{student.department}</span>
              <span>·</span>
              <span>
                {student.yearOfStudy} · Section {student.section}
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:items-end gap-2 shrink-0">
            <div className="text-xs text-[#102C54]/60">Examination Status</div>
            <div className="font-serif text-xl font-bold text-[#741B35]">{examStatusLabel}</div>
            {canStart && (
              <button
                onClick={handleStart}
                disabled={starting}
                className="mt-1 px-5 py-2.5 bg-[#102C54] hover:bg-[#1B3F72] disabled:opacity-60 text-[#FFFDF5] text-sm font-semibold rounded-md inline-flex items-center gap-2 cursor-pointer"
              >
                <Play className="w-4 h-4" />
                {starting
                  ? 'Preparing Examination...'
                  : isResuming
                    ? 'Resume Examination'
                    : student.retestAuthorized
                      ? 'Start Authorized Retest'
                      : 'Start Examination'}
              </button>
            )}
          </div>
        </section>

        {/* Permanent Disqualification Notice */}
        {isDisqualified && (
          <section className="bg-red-50 border-2 border-red-700 rounded-xl overflow-hidden">
            <div className="bg-red-700 text-white px-7 py-4 flex items-center gap-3">
              <XCircle className="w-6 h-6 shrink-0" />
              <div>
                <h2 className="font-serif text-xl font-bold tracking-wide">EXAMINATION TERMINATED</h2>
                <div className="text-xs text-white/90 font-semibold">
                  DISQUALIFIED – TAB SWITCH DETECTED
                </div>
              </div>
            </div>
            <div className="p-6 text-sm text-red-950 space-y-2 leading-relaxed">
              <p className="font-semibold">
                Your examination has been disqualified because a tab switch or examination-window departure was
                detected.
              </p>
              <p>Your examination access has been permanently locked.</p>
              <p>Please contact the event administrator.</p>
              <p className="text-xs text-red-900 pt-1">
                Participation certificates are not issued for disqualified attempts.
              </p>
              {(violation || latestAttempt?.disqualifiedAt) && (
                <div className="mt-3 p-3 rounded bg-white border border-red-200 text-xs font-mono text-red-900 space-y-1">
                  <div>
                    Violation: {(violation?.violationType || latestAttempt?.disqualificationType || 'tab_switch').replace(/_/g, ' ').toUpperCase()}
                  </div>
                  <div>
                    Detected at:{' '}
                    {new Date(
                      violation?.eventTimestamp || latestAttempt?.disqualifiedAt || new Date().toISOString()
                    ).toLocaleString()}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Incomplete Expired Notice (No Participation Certificate Issued) */}
        {isIncompleteExpired && latestAttempt && (
          <section className="bg-amber-50 border border-amber-300 rounded-xl p-6 text-sm text-amber-950 space-y-1.5">
            <div className="font-semibold text-[#741B35]">
              Examination Expired Without Completing All {config.totalQuestions} Compulsory Questions
            </div>
            <p className="text-xs leading-relaxed text-amber-900">
              Your timer ended with{' '}
              <strong>{latestAttempt.unansweredCount ?? latestAttempt.unansweredQuestionNumbers?.length ?? 'some'}</strong>{' '}
              unanswered compulsory question(s). Your attempted answers were recorded for faculty review, but a
              Certificate of Participation is issued only when all {config.totalQuestions} questions are answered and submitted.
            </p>
            {latestAttempt.unansweredQuestionNumbers && latestAttempt.unansweredQuestionNumbers.length > 0 && (
              <p className="text-xs font-mono text-amber-900/90">
                Unanswered: {latestAttempt.unansweredQuestionNumbers.map((n) => `Q${n}`).join(', ')}
              </p>
            )}
          </section>
        )}

        {/* Result Card (Shown Immediately After Submission) */}
        {result && (
          <section className="bg-white border border-[#102C54]/12 rounded-xl overflow-hidden">
            <div
              className={`px-7 py-5 flex flex-wrap items-center justify-between gap-4 ${
                result.passed ? 'bg-[#102C54] text-[#FFFDF5]' : 'bg-[#741B35] text-[#FFFDF5]'
              }`}
            >
              <div className="flex items-center gap-3">
                {result.passed ? (
                  <CheckCircle2 className="w-6 h-6 text-[#D5A642]" />
                ) : (
                  <XCircle className="w-6 h-6 text-[#E8CA82]" />
                )}
                <div>
                  <div className="text-xs text-[#FFFDF5]/75">Official Examination Result</div>
                  <h2 className="font-serif text-2xl font-bold">
                    {result.passed ? 'PASS' : 'NOT PASSED'}
                  </h2>
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs text-[#FFFDF5]/75">Percentage Score</div>
                <div className="font-mono text-3xl font-bold tabular-nums text-[#E8CA82]">
                  {result.finalScore.toFixed(2)}%
                </div>
              </div>
            </div>

            <div className="p-7 grid sm:grid-cols-2 lg:grid-cols-4 gap-4 border-b border-[#102C54]/10">
              <div className="p-4 rounded-lg bg-[#FFFDF5] border border-[#102C54]/10">
                <div className="text-xs text-[#102C54]/60">Section A · MCQ</div>
                <div className="font-mono text-xl font-bold text-[#102C54] tabular-nums mt-1">
                  {result.sectionAMarks.toFixed(2)} / {result.sectionAMax ?? 50}
                </div>
              </div>
              <div className="p-4 rounded-lg bg-[#FFFDF5] border border-[#102C54]/10">
                <div className="text-xs text-[#102C54]/60">Section B · Coding</div>
                <div className="font-mono text-xl font-bold text-[#102C54] tabular-nums mt-1">
                  {result.sectionBMarks.toFixed(2)} / {result.sectionBMax ?? 20}
                </div>
              </div>
              <div className="p-4 rounded-lg bg-[#FFFDF5] border border-[#102C54]/10">
                <div className="text-xs text-[#102C54]/60">Section C · Output</div>
                <div className="font-mono text-xl font-bold text-[#102C54] tabular-nums mt-1">
                  {result.sectionCMarks.toFixed(2)} / {result.sectionCMax ?? 30}
                </div>
              </div>
              <div className="p-4 rounded-lg bg-[#102C54]/5 border border-[#102C54]/15">
                <div className="text-xs text-[#102C54]/70">Total Score</div>
                <div className="font-mono text-xl font-bold text-[#741B35] tabular-nums mt-1">
                  {result.rawScore.toFixed(2)} / {result.rawMax}
                </div>
              </div>
            </div>

            <div className="px-7 py-4 text-xs text-[#102C54]/65 flex flex-wrap items-center justify-between gap-2">
              <span>
                Percentage: <strong className="font-mono text-[#102C54]">{result.finalScore.toFixed(2)}%</strong> · Status:{' '}
                <strong className={result.passed ? 'text-emerald-700' : 'text-[#741B35]'}>
                  {result.passed ? 'PASS' : 'NOT PASSED'}
                </strong>
              </span>
              <span className="font-mono tabular-nums">
                Submitted: {new Date(result.submittedAt).toLocaleString()}
              </span>
            </div>
          </section>
        )}

        {/* MY CERTIFICATES Section (Strict Dual-Certificate Gating) */}
        {issuedCertificates.length > 0 && (
          <section className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Award className="w-5 h-5 text-[#D5A642]" />
                <h2 className="font-serif text-2xl font-bold text-[#102C54] tracking-wide">
                  MY CERTIFICATES
                </h2>
              </div>
              <span className="text-xs text-[#102C54]/65">
                {issuedCertificates.length === 2
                  ? 'Both Participation and Achievement certificates issued'
                  : 'Participation certificate issued'}
              </span>
            </div>

            <div className="space-y-6">
              {issuedCertificates.map((cert) => {
                const isAch = cert.certificateType === 'ACHIEVEMENT';
                const label = isAch ? 'Certificate of Achievement' : 'Certificate of Participation';
                const buttonLabel = isAch
                  ? 'Download Achievement Certificate'
                  : 'Download Participation Certificate';
                const isBusy = downloadingId === cert.id;
                return (
                  <div
                    key={cert.id}
                    className={`bg-white rounded-xl p-6 sm:p-7 space-y-5 border ${
                      isAch ? 'border-[#741B35]/30' : 'border-[#102C54]/15'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-serif text-xl font-bold text-[#102C54]">{label}</h3>
                          <span
                            className={`text-[11px] font-semibold uppercase tracking-wide ${
                              isAch ? 'text-[#741B35]' : 'text-[#102C54]/70'
                            }`}
                          >
                            · {cert.status}
                          </span>
                        </div>
                        <p className="text-xs text-[#102C54]/70 font-mono mt-1">
                          Certificate ID: {cert.certificateCode} · Issued: {cert.issuedAt.slice(0, 10)}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          onClick={() => handleDownloadCertificate(cert)}
                          disabled={isBusy}
                          className={`px-4 py-2 disabled:opacity-60 text-[#FFFDF5] text-xs font-semibold rounded-md inline-flex items-center gap-1.5 cursor-pointer ${
                            isAch
                              ? 'bg-[#741B35] hover:bg-[#561226]'
                              : 'bg-[#102C54] hover:bg-[#1B3F72]'
                          }`}
                        >
                          <Download className="w-3.5 h-3.5" />
                          {isBusy ? 'Generating PDF...' : buttonLabel}
                        </button>
                      </div>
                    </div>

                    {downloadError?.id === cert.id && (
                      <div className="p-3 rounded-lg bg-[#741B35]/8 border border-[#741B35]/25 text-xs text-[#741B35] flex flex-wrap items-center justify-between gap-2">
                        <span>{downloadError.message}</span>
                        <button
                          onClick={() => handleDownloadCertificate(cert)}
                          disabled={isBusy}
                          className="font-semibold underline cursor-pointer shrink-0"
                        >
                          Retry Download
                        </button>
                      </div>
                    )}

                    <CertificatePreview certificate={cert} config={config} />
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Examination Instructions */}
        <section className="bg-white border border-[#102C54]/12 rounded-xl p-7">
          <div className="flex items-center gap-2 mb-4">
            <Clock className="w-4 h-4 text-[#741B35]" />
            <h2 className="font-serif text-xl font-bold text-[#102C54]">Examination Instructions</h2>
          </div>
          <div className="space-y-2.5 text-sm text-[#102C54]/80 leading-relaxed whitespace-pre-line">
            {config.instructions}
          </div>
        </section>
      </main>
    </div>
  );
}
