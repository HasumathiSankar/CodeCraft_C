import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Editor from '@monaco-editor/react';
import {
  AlertTriangle,
  BookmarkCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cloud,
  CloudOff,
  Loader2,
  Play,
  RotateCcw,
  Send,
  Terminal,
  XCircle,
} from 'lucide-react';
import {
  CertificateRecord,
  CodeRunResponse,
  ExaminationAttempt,
  PublicQuestion,
  ResultRecord,
  SavedAnswer,
  StudentRecord,
  UnansweredQuestionInfo,
  ViolationRecord,
  ViolationType,
} from '../types.ts';
import { apiFetch, getSessionToken, setSessionToken } from '../services/api.ts';

interface ExamPageProps {
  student: StudentRecord;
  attempt: ExaminationAttempt;
  serverNow: string;
  questions: PublicQuestion[];
  initialAnswers: SavedAnswer[];
  enforceFullscreen?: boolean;
  onFinished: (payload: {
    status?: 'submitted' | 'auto_submitted' | 'incomplete_expired';
    result: ResultRecord;
    certificate: CertificateRecord | null;
  }) => void;
  onExitToDashboard: () => void;
}

interface PendingViolationPayload {
  attemptId: string;
  violationType: ViolationType;
  eventTimestamp: string;
  eventKey: string;
  metadata: string;
}

type QuestionSaveState = 'idle' | 'saving' | 'saved' | 'error' | 'offline';

interface AnswerEntry {
  answerText: string;
  markedForReview: boolean;
}

interface PendingSyncItem {
  questionId: string;
  answerText: string;
  markedForReview: boolean;
  clientVersion: number;
}

const DEFAULT_C_CODE = `#include <stdio.h>

int main() {
    // Write your C program here

    return 0;
}`;

function normalizeCodeSnippet(code: string): string {
  return (code || '').replace(/\r\n/g, '\n').replace(/\s+/g, '').trim();
}

function isAnswerTextValid(q: PublicQuestion, rawAnswer: string | undefined): boolean {
  const text = (rawAnswer || '').trim();
  if (!text) return false;
  if (q.type === 'mcq') {
    return ['A', 'B', 'C', 'D'].includes(text.toUpperCase());
  }
  if (q.type === 'predict_output') {
    if (q.options && q.options.length > 0) {
      return ['A', 'B', 'C', 'D'].includes(text.toUpperCase());
    }
    return text.length > 0;
  }
  if (q.type === 'programming') {
    const norm = normalizeCodeSnippet(text);
    const starter = normalizeCodeSnippet(q.starterCode || DEFAULT_C_CODE);
    return Boolean(norm) && norm !== starter;
  }
  return text.length > 0;
}

function formatTimer(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function loadPendingQueue(storageKey: string): Record<string, PendingSyncItem> {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, PendingSyncItem>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writePendingQueue(storageKey: string, queue: Record<string, PendingSyncItem>): void {
  try {
    if (Object.keys(queue).length === 0) {
      window.localStorage.removeItem(storageKey);
    } else {
      window.localStorage.setItem(storageKey, JSON.stringify(queue));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function ExamPage({
  student,
  attempt,
  serverNow,
  questions,
  initialAnswers,
  enforceFullscreen = false,
  onFinished,
  onExitToDashboard,
}: ExamPageProps) {
  const pendingKey = useMemo(() => `codecraft_pending_${attempt.id}`, [attempt.id]);
  const pendingViolationKey = useMemo(() => `codecraft_violation_${attempt.id}`, [attempt.id]);

  // Build initial answers and version counters merging server state with any newer unsynced local items
  const initialBootstrap = useMemo(() => {
    const ansMap: Record<string, AnswerEntry> = {};
    const verMap: Record<string, number> = {};
    const stateMap: Record<string, QuestionSaveState> = {};

    for (const q of questions) {
      ansMap[q.id] = {
        answerText: q.type === 'programming' ? q.starterCode || DEFAULT_C_CODE : '',
        markedForReview: false,
      };
      verMap[q.id] = 0;
      stateMap[q.id] = 'idle';
    }

    for (const saved of initialAnswers) {
      ansMap[saved.questionId] = {
        answerText: saved.answerText ?? '',
        markedForReview: Boolean(saved.markedForReview),
      };
      verMap[saved.questionId] = typeof saved.clientVersion === 'number' ? saved.clientVersion : 1;
      stateMap[saved.questionId] = 'saved';
    }

    const pending = loadPendingQueue(`codecraft_pending_${attempt.id}`);
    for (const [qId, item] of Object.entries(pending)) {
      if (item && ansMap[qId] && item.clientVersion >= (verMap[qId] || 0)) {
        ansMap[qId] = {
          answerText: item.answerText ?? '',
          markedForReview: Boolean(item.markedForReview),
        };
        verMap[qId] = item.clientVersion;
        stateMap[qId] = 'offline';
      }
    }

    return { ansMap, verMap, stateMap, pending };
  }, [attempt.id, initialAnswers, questions]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [paletteSectionFilter, setPaletteSectionFilter] = useState<'ALL' | 'A' | 'B' | 'C'>('ALL');
  const [answers, setAnswers] = useState<Record<string, AnswerEntry>>(initialBootstrap.ansMap);
  const [questionSaveStates, setQuestionSaveStates] = useState<Record<string, QuestionSaveState>>(
    initialBootstrap.stateMap
  );
  const [pendingCount, setPendingCount] = useState<number>(Object.keys(initialBootstrap.pending).length);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const answersRef = useRef<Record<string, AnswerEntry>>(initialBootstrap.ansMap);
  const versionsRef = useRef<Record<string, number>>(initialBootstrap.verMap);
  const pendingRef = useRef<Record<string, PendingSyncItem>>(initialBootstrap.pending);
  const saveTimersRef = useRef<Record<string, number>>({});
  const inFlightVersionRef = useRef<Record<string, number>>({});
  const autoSubmittedRef = useRef(false);

  // Keep answersRef synchronized
  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  // Server-authoritative countdown offset
  const serverOffsetMs = useRef<number>(new Date(serverNow).getTime() - Date.now());
  const [secondsLeft, setSecondsLeft] = useState<number>(() =>
    Math.max(0, Math.floor((new Date(attempt.expiresAt).getTime() - new Date(serverNow).getTime()) / 1000))
  );

  const [customStdin, setCustomStdin] = useState<Record<string, string>>({});
  const [codeOutput, setCodeOutput] = useState<Record<string, CodeRunResponse | null>>({});
  const [codeSaveFeedback, setCodeSaveFeedback] = useState<
    Record<string, { tone: 'saving' | 'saved' | 'error'; text: string } | null>
  >({});
  const [runningCode, setRunningCode] = useState(false);
  const [submittingCode, setSubmittingCode] = useState(false);
  const [showReviewWarningModal, setShowReviewWarningModal] = useState(false);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [submittingExam, setSubmittingExam] = useState(false);
  const [validationError, setValidationError] = useState<{
    message: string;
    unansweredNumbers: number[];
  } | null>(null);
  const [highlightUnanswered, setHighlightUnanswered] = useState(false);
  const [activityNotice, setActivityNotice] = useState('');
  const [disqualified, setDisqualified] = useState<{
    violationType: ViolationType;
    eventTimestamp: string;
    synced: boolean;
    violation?: ViolationRecord | null;
  } | null>(() => {
    if (attempt.status === 'disqualified') {
      return {
        violationType: attempt.disqualificationType || 'tab_switch',
        eventTimestamp: attempt.disqualifiedAt || new Date().toISOString(),
        synced: true,
      };
    }
    try {
      const raw = window.localStorage.getItem(`codecraft_violation_${attempt.id}`);
      if (raw) {
        const parsed = JSON.parse(raw) as PendingViolationPayload;
        if (parsed && parsed.attemptId === attempt.id) {
          return {
            violationType: parsed.violationType,
            eventTimestamp: parsed.eventTimestamp,
            synced: false,
          };
        }
      }
    } catch {
      // Ignore storage read errors
    }
    return null;
  });

  const disqualifiedRef = useRef<boolean>(Boolean(disqualified));
  const [reauthRequired, setReauthRequired] = useState<boolean>(false);
  const [reauthPassword, setReauthPassword] = useState<string>('');
  const [reauthBusy, setReauthBusy] = useState<boolean>(false);
  const [reauthError, setReauthError] = useState<string>('');
  const reauthRef = useRef<boolean>(false);
  useEffect(() => {
    reauthRef.current = reauthRequired;
  }, [reauthRequired]);
  const enteredFullscreenRef = useRef<boolean>(
    typeof document !== 'undefined' && Boolean(document.fullscreenElement)
  );
  const blurTimerRef = useRef<number | null>(null);

  const currentQuestion = questions[currentIndex];
  const currentEntry: AnswerEntry = currentQuestion
    ? answers[currentQuestion.id] || { answerText: '', markedForReview: false }
    : { answerText: '', markedForReview: false };

  const sendViolationToBackend = useCallback(
    async (payload: PendingViolationPayload, useKeepalive = false): Promise<boolean> => {
      const token = getSessionToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      try {
        const res = await fetch('/api/exam/violation', {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          keepalive: useKeepalive,
        });
        if (!res.ok) return false;
        const data = (await res.json()) as { disqualified?: boolean; violation?: ViolationRecord | null };
        try {
          window.localStorage.removeItem(pendingViolationKey);
        } catch {
          // Ignore
        }
        setDisqualified((prev) =>
          prev
            ? { ...prev, synced: true, violation: data.violation ?? prev.violation }
            : {
                violationType: payload.violationType,
                eventTimestamp: payload.eventTimestamp,
                synced: true,
                violation: data.violation ?? null,
              }
        );
        return true;
      } catch {
        return false;
      }
    },
    [pendingViolationKey]
  );

  const triggerDisqualification = useCallback(
    (violationType: ViolationType, metadata: string, useKeepalive = false) => {
      if (disqualifiedRef.current || autoSubmittedRef.current || reauthRef.current) return;
      disqualifiedRef.current = true;

      // Cancel all pending auto-save timers immediately
      for (const timerId of Object.values(saveTimersRef.current)) {
        window.clearTimeout(timerId);
      }
      saveTimersRef.current = {};
      if (blurTimerRef.current) {
        window.clearTimeout(blurTimerRef.current);
        blurTimerRef.current = null;
      }

      const eventTimestamp = new Date().toISOString();
      const eventKey = `${attempt.id}:${violationType}:${eventTimestamp.slice(0, 19)}`;
      const payload: PendingViolationPayload = {
        attemptId: attempt.id,
        violationType,
        eventTimestamp,
        eventKey,
        metadata,
      };

      // Persist locally first so delayed network delivery still locks & syncs
      try {
        window.localStorage.setItem(pendingViolationKey, JSON.stringify(payload));
      } catch {
        // Ignore storage errors
      }

      setShowSubmitModal(false);
      setRunningCode(false);
      setSubmittingCode(false);
      setSubmittingExam(false);
      setDisqualified({ violationType, eventTimestamp, synced: false });

      sendViolationToBackend(payload, useKeepalive).catch(() => undefined);
    },
    [attempt.id, pendingViolationKey, sendViolationToBackend]
  );

  // Retry any unsynced violation record on mount, reconnect, and periodically
  useEffect(() => {
    function trySyncViolation() {
      try {
        const raw = window.localStorage.getItem(pendingViolationKey);
        if (!raw) return;
        const payload = JSON.parse(raw) as PendingViolationPayload;
        if (payload && payload.attemptId === attempt.id) {
          sendViolationToBackend(payload, false).catch(() => undefined);
        }
      } catch {
        // Ignore
      }
    }
    trySyncViolation();
    window.addEventListener('online', trySyncViolation);
    const interval = window.setInterval(() => {
      if (disqualifiedRef.current && navigator.onLine) trySyncViolation();
    }, 4000);
    return () => {
      window.removeEventListener('online', trySyncViolation);
      window.clearInterval(interval);
    };
  }, [attempt.id, pendingViolationKey, sendViolationToBackend]);

  const setPendingQueueItem = useCallback(
    (item: PendingSyncItem | null, questionId: string) => {
      if (item) {
        pendingRef.current = { ...pendingRef.current, [questionId]: item };
      } else {
        const next = { ...pendingRef.current };
        delete next[questionId];
        pendingRef.current = next;
      }
      writePendingQueue(pendingKey, pendingRef.current);
      setPendingCount(Object.keys(pendingRef.current).length);
    },
    [pendingKey]
  );

  const clearAllPending = useCallback(() => {
    pendingRef.current = {};
    writePendingQueue(pendingKey, {});
    setPendingCount(0);
  }, [pendingKey]);

  const persistAnswer = useCallback(
    async (
      questionId: string,
      answerText: string,
      markedForReview: boolean,
      explicitVersion?: number
    ): Promise<boolean> => {
      const version =
        typeof explicitVersion === 'number'
          ? explicitVersion
          : Math.max((versionsRef.current[questionId] || 0) + 1, 1);
      versionsRef.current[questionId] = Math.max(versionsRef.current[questionId] || 0, version);
      inFlightVersionRef.current[questionId] = Math.max(inFlightVersionRef.current[questionId] || 0, version);

      // If browser is known offline, queue directly without failing noisily
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setPendingQueueItem({ questionId, answerText, markedForReview, clientVersion: version }, questionId);
        setQuestionSaveStates((prev) => ({ ...prev, [questionId]: 'offline' }));
        return false;
      }

      setQuestionSaveStates((prev) => ({ ...prev, [questionId]: 'saving' }));

      try {
        if (disqualifiedRef.current) return false;
        await apiFetch('/api/exam/save-answer', {
          method: 'POST',
          body: JSON.stringify({
            attemptId: attempt.id,
            questionId,
            answerText,
            markedForReview,
            clientVersion: version,
          }),
        });

        // Clear from pending queue only if no newer version was queued while in flight
        const queued = pendingRef.current[questionId];
        if (queued && queued.clientVersion <= version) {
          setPendingQueueItem(null, questionId);
        }

        // Only show 'saved' if no newer edit occurred while this request was running
        if ((versionsRef.current[questionId] || 0) <= version) {
          setQuestionSaveStates((prev) => ({ ...prev, [questionId]: 'saved' }));
        }
        return true;
      } catch (err) {
        const e = err as Error & {
          status?: number;
          payload?: {
            disqualified?: boolean;
            violation?: ViolationRecord | null;
            autoSubmitted?: boolean;
            status?: 'submitted' | 'auto_submitted' | 'incomplete_expired';
            result?: ResultRecord;
            certificate?: CertificateRecord | null;
          };
        };
        if (e.payload?.disqualified) {
          disqualifiedRef.current = true;
          setShowSubmitModal(false);
          setDisqualified({
            violationType: e.payload.violation?.violationType || 'tab_switch',
            eventTimestamp: e.payload.violation?.eventTimestamp || new Date().toISOString(),
            synced: true,
            violation: e.payload.violation || null,
          });
          return false;
        }
        if (e.payload?.autoSubmitted && e.payload.result && !autoSubmittedRef.current) {
          autoSubmittedRef.current = true;
          clearAllPending();
          onFinished({
            status: e.payload.status,
            result: e.payload.result,
            certificate: e.payload.certificate ?? null,
          });
          return false;
        }

        // Queue locally so edits are never lost during transient outages or session expiration
        setPendingQueueItem({ questionId, answerText, markedForReview, clientVersion: version }, questionId);
        if (e.status === 401) {
          setReauthRequired(true);
          setReauthError('Your session expired after a server update. Sign in below to sync and submit your saved answers safely.');
          setQuestionSaveStates((prev) => ({ ...prev, [questionId]: 'offline' }));
          return false;
        }
        const offlineNow = typeof navigator !== 'undefined' && !navigator.onLine;
        setQuestionSaveStates((prev) => ({
          ...prev,
          [questionId]: offlineNow || e.status === undefined || e.status === 0 ? 'offline' : 'error',
        }));
        return false;
      }
    },
    [attempt.id, clearAllPending, onFinished, setPendingQueueItem]
  );

  const flushPendingQueue = useCallback(async (): Promise<void> => {
    // Also flush any debounced timers immediately
    const activeTimers = Object.entries(saveTimersRef.current);
    for (const [qId, timerId] of activeTimers) {
      window.clearTimeout(timerId);
      delete saveTimersRef.current[qId];
      const entry = answersRef.current[qId];
      if (entry) {
        const v = (versionsRef.current[qId] || 0) + 1;
        versionsRef.current[qId] = v;
        setPendingQueueItem(
          { questionId: qId, answerText: entry.answerText, markedForReview: entry.markedForReview, clientVersion: v },
          qId
        );
      }
    }

    const items = Object.values(pendingRef.current);
    if (items.length === 0) return;

    for (const item of items) {
      await persistAnswer(item.questionId, item.answerText, item.markedForReview, item.clientVersion);
    }
  }, [persistAnswer, setPendingQueueItem]);

  // Network online/offline listeners + auto-sync pending queue
  useEffect(() => {
    function handleOnline() {
      setIsOnline(true);
      flushPendingQueue().catch(() => undefined);
    }
    function handleOffline() {
      setIsOnline(false);
    }
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Sync any recovered pending entries right after mount
    if (Object.keys(pendingRef.current).length > 0 && navigator.onLine) {
      flushPendingQueue().catch(() => undefined);
    }

    // Periodic retry if pending entries exist
    const interval = window.setInterval(() => {
      if (navigator.onLine && !reauthRef.current && Object.keys(pendingRef.current).length > 0) {
        flushPendingQueue().catch(() => undefined);
      }
    }, 8000);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.clearInterval(interval);
    };
  }, [flushPendingQueue]);

  async function handleInlineReauth(e: FormEvent) {
    e.preventDefault();
    if (reauthBusy) return;
    setReauthBusy(true);
    setReauthError('');
    try {
      const session = await apiFetch<{
        role: 'student' | 'admin';
        token: string;
        user: { id: string; registerNumber?: string };
      }>('/api/auth/student/login', {
        method: 'POST',
        body: JSON.stringify({ registerNumber: student.registerNumber, password: reauthPassword }),
      });
      if (session.role !== 'student' || session.user.id !== student.id) {
        setReauthError('Please sign in with the same student account that started this attempt.');
        return;
      }
      setSessionToken(session.token);
      setReauthPassword('');
      setReauthRequired(false);
      reauthRef.current = false;
      await flushPendingQueue();
      setActivityNotice('Session restored. Pending answers are syncing — you may safely continue or submit your examination.');
    } catch (err) {
      setReauthError(err instanceof Error ? err.message : 'Unable to verify credentials. Please try again.');
    } finally {
      setReauthBusy(false);
    }
  }

  // Warn user if closing/refreshing with unsynced answers
  useEffect(() => {
    function handleBeforeUnload(e: BeforeUnloadEvent) {
      if (Object.keys(pendingRef.current).length > 0 || Object.keys(saveTimersRef.current).length > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    }
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  const getUnansweredList = useCallback((): PublicQuestion[] => {
    return questions.filter((q) => !isAnswerTextValid(q, answersRef.current[q.id]?.answerText));
  }, [questions]);

  const handleFinalSubmit = useCallback(
    async (auto = false) => {
      if (submittingExam || autoSubmittedRef.current) return;

      // Flush debounced + offline edits before submitting
      await flushPendingQueue();

      if (!auto) {
        const unsyncedCount = Object.keys(pendingRef.current).length;
        if (unsyncedCount > 0) {
          setShowSubmitModal(false);
          setActivityNotice(
            `Unable to submit yet: ${unsyncedCount} answer${unsyncedCount === 1 ? ' is' : 's are'} still waiting to sync. Please check your connection and try again.`
          );
          return;
        }
        const missing = getUnansweredList();
        if (missing.length > 0) {
          setShowSubmitModal(false);
          setHighlightUnanswered(true);
          const displayNums = missing.map((m) => questions.findIndex((q) => q.id === m.id) + 1);
          setValidationError({
            message: `Cannot submit your examination. You have ${missing.length} unanswered question${missing.length === 1 ? '' : 's'}.`,
            unansweredNumbers: displayNums,
          });
          const firstIdx = questions.findIndex((q) => q.id === missing[0].id);
          if (firstIdx >= 0) setCurrentIndex(firstIdx);
          return;
        }
      }

      autoSubmittedRef.current = true;
      setSubmittingExam(true);
      setValidationError(null);

      try {
        const res = await apiFetch<{
          status: 'submitted' | 'auto_submitted' | 'incomplete_expired';
          result: ResultRecord;
          certificate: CertificateRecord | null;
        }>('/api/exam/submit', {
          method: 'POST',
          body: JSON.stringify({ attemptId: attempt.id, auto }),
        });
        clearAllPending();
        onFinished(res);
      } catch (err) {
        autoSubmittedRef.current = false;
        setSubmittingExam(false);
        setShowSubmitModal(false);

        const e = err as Error & {
          status?: number;
          payload?: {
            disqualified?: boolean;
            violation?: ViolationRecord | null;
            unansweredQuestions?: UnansweredQuestionInfo[];
            unansweredCount?: number;
          };
        };

        if (e.status === 401) {
          setReauthRequired(true);
          setReauthError('Your session expired before submission finished. Re-enter your password below to preserve your answers and submit.');
          return;
        }

        if (e.payload?.disqualified) {
          disqualifiedRef.current = true;
          setDisqualified({
            violationType: e.payload.violation?.violationType || 'tab_switch',
            eventTimestamp: e.payload.violation?.eventTimestamp || new Date().toISOString(),
            synced: true,
            violation: e.payload.violation || null,
          });
          return;
        }

        if (e.payload?.unansweredQuestions && e.payload.unansweredQuestions.length > 0) {
          const missing = e.payload.unansweredQuestions;
          setHighlightUnanswered(true);
          const displayNums = missing.map((m) => {
            const foundIdx = questions.findIndex((q) => q.id === m.id);
            return foundIdx >= 0 ? foundIdx + 1 : m.questionNumber;
          });
          setValidationError({
            message: `Cannot submit your examination. You have ${missing.length} unanswered question${missing.length === 1 ? '' : 's'}.`,
            unansweredNumbers: displayNums,
          });
          const firstIdx = questions.findIndex((q) => q.id === missing[0].id);
          if (firstIdx >= 0) setCurrentIndex(firstIdx);
          return;
        }

        setActivityNotice(e.message || 'Unable to submit examination. Please retry.');
      }
    },
    [attempt.id, clearAllPending, flushPendingQueue, getUnansweredList, onFinished, questions, submittingExam]
  );

  // Countdown tick aligned with server time (stops automatically if disqualified)
  useEffect(() => {
    const id = window.setInterval(() => {
      if (disqualifiedRef.current || autoSubmittedRef.current) return;
      const approxServerNow = Date.now() + serverOffsetMs.current;
      const rem = Math.max(0, Math.floor((new Date(attempt.expiresAt).getTime() - approxServerNow) / 1000));
      setSecondsLeft(rem);
      if (rem <= 0 && !autoSubmittedRef.current && !disqualifiedRef.current) {
        handleFinalSubmit(true);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [attempt.expiresAt, handleFinalSubmit]);

  // Debounced auto-save (1s) with clientVersion sequencing
  function updateAnswer(questionId: string, answerText: string, markedForReview?: boolean) {
    const prev = answersRef.current[questionId] || { answerText: '', markedForReview: false };
    const nextMarked = markedForReview !== undefined ? markedForReview : prev.markedForReview;
    const nextVersion = (versionsRef.current[questionId] || 0) + 1;
    versionsRef.current[questionId] = nextVersion;

    const updated = { answerText, markedForReview: nextMarked };
    answersRef.current = { ...answersRef.current, [questionId]: updated };
    setAnswers((curr) => ({ ...curr, [questionId]: updated }));

    // Clear validation banner automatically once all questions are answered
    if (highlightUnanswered) {
      const remainingMissing = questions.filter((q) => !isAnswerTextValid(q, answersRef.current[q.id]?.answerText));
      if (remainingMissing.length === 0) {
        setHighlightUnanswered(false);
        setValidationError(null);
      }
    }

    // Track as pending immediately if offline
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setPendingQueueItem({ questionId, answerText, markedForReview: nextMarked, clientVersion: nextVersion }, questionId);
      setQuestionSaveStates((prevStates) => ({ ...prevStates, [questionId]: 'offline' }));
      return;
    }

    if (saveTimersRef.current[questionId]) {
      window.clearTimeout(saveTimersRef.current[questionId]);
    }
    setQuestionSaveStates((prevStates) => ({ ...prevStates, [questionId]: 'saving' }));
    saveTimersRef.current[questionId] = window.setTimeout(() => {
      delete saveTimersRef.current[questionId];
      persistAnswer(questionId, answerText, nextMarked, nextVersion);
    }, 1000);
  }

  function saveImmediate(questionId: string, answerText: string, markedForReview: boolean) {
    if (saveTimersRef.current[questionId]) {
      window.clearTimeout(saveTimersRef.current[questionId]);
      delete saveTimersRef.current[questionId];
    }
    const nextVersion = (versionsRef.current[questionId] || 0) + 1;
    versionsRef.current[questionId] = nextVersion;
    answersRef.current = { ...answersRef.current, [questionId]: { answerText, markedForReview } };
    return persistAnswer(questionId, answerText, markedForReview, nextVersion);
  }

  // STRICT ZERO-TOLERANCE ANTI-CHEATING MONITORING:
  // Document Visibility API + window blur/focus + pagehide + fullscreenchange
  useEffect(() => {
    if (disqualifiedRef.current || autoSubmittedRef.current) return;

    function onVisibilityChange() {
      if (document.hidden || document.visibilityState === 'hidden') {
        triggerDisqualification('tab_switch', `visibilityState=${document.visibilityState}`, true);
      }
    }

    function onWindowBlur() {
      if (disqualifiedRef.current || autoSubmittedRef.current) return;
      // Short verification check avoids false positives from transient focus transfers inside the page
      if (blurTimerRef.current) window.clearTimeout(blurTimerRef.current);
      blurTimerRef.current = window.setTimeout(() => {
        if (!disqualifiedRef.current && !autoSubmittedRef.current && !document.hasFocus()) {
          if (document.hidden || document.visibilityState === 'hidden') {
            triggerDisqualification('tab_switch', 'window_blur_and_hidden', true);
          } else {
            triggerDisqualification('window_blur', 'window_lost_focus', true);
          }
        }
      }, 150);
    }

    function onWindowFocus() {
      if (blurTimerRef.current) {
        window.clearTimeout(blurTimerRef.current);
        blurTimerRef.current = null;
      }
    }

    function onPageHide() {
      if (!disqualifiedRef.current && !autoSubmittedRef.current) {
        triggerDisqualification('page_leave', 'pagehide_event', true);
      }
    }

    function onFullscreenChange() {
      if (document.fullscreenElement) {
        enteredFullscreenRef.current = true;
        return;
      }
      if (enforceFullscreen && enteredFullscreenRef.current) {
        triggerDisqualification('fullscreen_exit', 'exited_fullscreen_mode', true);
      }
    }

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('focus', onWindowFocus);
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('fullscreenchange', onFullscreenChange);

    // Check immediately if page is already hidden on mount
    if (document.hidden || document.visibilityState === 'hidden') {
      triggerDisqualification('visibility_hidden', 'hidden_on_mount', true);
    }

    return () => {
      if (blurTimerRef.current) window.clearTimeout(blurTimerRef.current);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('focus', onWindowFocus);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
    };
  }, [enforceFullscreen, triggerDisqualification]);

  // Question status metrics (4 distinct palette states)
  const stats = useMemo(() => {
    let answered = 0;
    let answeredOnly = 0;
    let answeredAndMarked = 0;
    let markedOnly = 0;
    let marked = 0;
    let saved = 0;
    let saving = 0;
    let failed = 0;
    const markedQuestions: PublicQuestion[] = [];
    for (const q of questions) {
      const e = answers[q.id];
      const st = questionSaveStates[q.id] || 'idle';
      const isAns = isAnswerTextValid(q, e?.answerText);
      const isMrk = Boolean(e?.markedForReview);
      if (isAns) {
        answered += 1;
        if (st === 'saved') saved += 1;
      }
      if (isMrk) {
        marked += 1;
        markedQuestions.push(q);
      }
      if (isAns && isMrk) answeredAndMarked += 1;
      else if (isAns) answeredOnly += 1;
      else if (isMrk) markedOnly += 1;
      if (st === 'saving') saving += 1;
      if (st === 'error') failed += 1;
    }
    return {
      answered,
      answeredOnly,
      answeredAndMarked,
      markedOnly,
      unanswered: Math.max(0, questions.length - answered),
      marked,
      markedQuestions,
      saved,
      saving,
      failed,
    };
  }, [answers, questionSaveStates, questions]);

  // Header global save indicator
  const globalSaveIndicator = useMemo(() => {
    if (!isOnline || pendingCount > 0) {
      if (!isOnline) {
        return {
          tone: 'offline' as const,
          label: 'OFFLINE – WAITING TO SYNC',
          className: 'bg-amber-500/20 border-amber-300/60 text-amber-100',
        };
      }
      return {
        tone: 'saving' as const,
        label: `SYNCING (${pendingCount})...`,
        className: 'bg-amber-500/20 border-amber-300/60 text-amber-100',
      };
    }
    if (stats.failed > 0) {
      return {
        tone: 'error' as const,
        label: 'SAVE FAILED',
        className: 'bg-[#741B35] border-[#E8CA82]/60 text-[#FFFDF5]',
      };
    }
    if (stats.saving > 0) {
      return {
        tone: 'saving' as const,
        label: 'SAVING...',
        className: 'bg-[#0B1F3D] border-white/25 text-[#E8CA82]',
      };
    }
    return {
      tone: 'saved' as const,
      label: 'All answers saved',
      className: 'bg-emerald-900/40 border-emerald-400/40 text-emerald-100',
    };
  }, [isOnline, pendingCount, stats.failed, stats.saving]);

  function navigateTo(idx: number) {
    if (idx < 0 || idx >= questions.length) return;
    if (currentQuestion) {
      const entry = answersRef.current[currentQuestion.id];
      if (entry) {
        // Always flush current question immediately on navigation/section jump
        if (saveTimersRef.current[currentQuestion.id]) {
          window.clearTimeout(saveTimersRef.current[currentQuestion.id]);
          delete saveTimersRef.current[currentQuestion.id];
          persistAnswer(
            currentQuestion.id,
            entry.answerText,
            entry.markedForReview,
            versionsRef.current[currentQuestion.id] || 1
          ).catch(() => undefined);
        }
      }
    }
    setCurrentIndex(idx);
  }

  async function handleOpenSubmitClick() {
    // 1. Flush any pending auto-saves before checking readiness
    await flushPendingQueue();
    const unsyncedCount = Object.keys(pendingRef.current).length;
    if (unsyncedCount > 0) {
      setActivityNotice(
        `Cannot submit yet: ${unsyncedCount} answer${unsyncedCount === 1 ? ' is' : 's are'} waiting to sync. Please check your connection and try again.`
      );
      return;
    }

    // 2. Enforce all compulsory questions answered first
    const missing = getUnansweredList();
    if (missing.length > 0) {
      setHighlightUnanswered(true);
      const displayNums = missing.map((m) => questions.findIndex((q) => q.id === m.id) + 1);
      setValidationError({
        message: `Cannot submit your examination. You have ${missing.length} unanswered question${missing.length === 1 ? '' : 's'}.`,
        unansweredNumbers: displayNums,
      });
      const firstIdx = questions.findIndex((q) => q.id === missing[0].id);
      if (firstIdx >= 0) setCurrentIndex(firstIdx);
      return;
    }
    setValidationError(null);
    setHighlightUnanswered(false);

    // 3. Warn if any question is still marked for review
    const markedList = questions.filter((q) => Boolean(answersRef.current[q.id]?.markedForReview));
    if (markedList.length > 0) {
      setShowReviewWarningModal(true);
      return;
    }

    setShowSubmitModal(true);
  }

  async function handleRunCode() {
    if (!currentQuestion || runningCode || submittingCode) return;
    const sourceCode = currentEntry.answerText || '';
    if (!sourceCode.trim()) {
      setCodeOutput((prev) => ({
        ...prev,
        [currentQuestion.id]: {
          available: true,
          status: 'Empty Code',
          stdout: '',
          stderr: 'Please write a C program before clicking Run Code.',
          compileOutput: '',
        },
      }));
      return;
    }

    setRunningCode(true);
    const stdin = customStdin[currentQuestion.id] ?? currentQuestion.sampleInput ?? '';
    try {
      const res = await apiFetch<CodeRunResponse>('/api/exam/run-code', {
        method: 'POST',
        body: JSON.stringify({
          attemptId: attempt.id,
          sourceCode,
          stdin,
        }),
      });
      setCodeOutput((prev) => ({ ...prev, [currentQuestion.id]: res }));
    } catch (err) {
      const e = err as Error & { status?: number; payload?: { disqualified?: boolean; violation?: ViolationRecord | null } };
      if (e.status === 401) {
        setReauthRequired(true);
        setReauthError('Your session expired. Sign in below to continue running code without losing your editor content.');
        return;
      }
      if (e.payload?.disqualified) {
        disqualifiedRef.current = true;
        setDisqualified({
          violationType: e.payload.violation?.violationType || 'tab_switch',
          eventTimestamp: e.payload.violation?.eventTimestamp || new Date().toISOString(),
          synced: true,
          violation: e.payload.violation || null,
        });
        return;
      }
      setCodeOutput((prev) => ({
        ...prev,
        [currentQuestion.id]: {
          available: false,
          status: 'Compiler Error',
          stdout: '',
          stderr: err instanceof Error ? err.message : 'Execution request failed. Please try again.',
          compileOutput: '',
        },
      }));
    } finally {
      setRunningCode(false);
    }
  }

  async function handleSubmitCode() {
    if (!currentQuestion || runningCode || submittingCode) return;
    const qId = currentQuestion.id;
    const sourceCode = answersRef.current[qId]?.answerText || '';

    if (!sourceCode.trim()) {
      setCodeSaveFeedback((prev) => ({
        ...prev,
        [qId]: { tone: 'error', text: 'Cannot save empty code. Please enter your C program first.' },
      }));
      return;
    }

    if (saveTimersRef.current[qId]) {
      window.clearTimeout(saveTimersRef.current[qId]);
      delete saveTimersRef.current[qId];
    }

    const version = (versionsRef.current[qId] || 0) + 1;
    versionsRef.current[qId] = version;

    setSubmittingCode(true);
    setQuestionSaveStates((prev) => ({ ...prev, [qId]: 'saving' }));
    setCodeSaveFeedback((prev) => ({
      ...prev,
      [qId]: { tone: 'saving', text: 'Saving...' },
    }));

    try {
      const res = await apiFetch<CodeRunResponse>('/api/exam/submit-code', {
        method: 'POST',
        body: JSON.stringify({
          attemptId: attempt.id,
          questionId: qId,
          sourceCode,
          clientVersion: version,
        }),
      });

      setCodeOutput((prev) => ({ ...prev, [qId]: res }));

      // Code is ALWAYS persisted to DB by backend on 200 OK, even when compilation fails or compiler is unavailable.
      // Only mark as 'saved' if the student has not typed newer code while evaluation was running.
      const queued = pendingRef.current[qId];
      if (queued && queued.clientVersion <= version) {
        setPendingQueueItem(null, qId);
      }
      const hasNewerLocalEdit = (versionsRef.current[qId] || 0) > version;
      if (!hasNewerLocalEdit) {
        setQuestionSaveStates((prev) => ({ ...prev, [qId]: 'saved' }));
      }
      setCodeSaveFeedback((prev) => ({
        ...prev,
        [qId]: {
          tone: hasNewerLocalEdit ? 'saving' : 'saved',
          text: hasNewerLocalEdit
            ? 'Earlier snapshot evaluated · Saving your latest changes...'
            : res.available
              ? 'Saved successfully · Code evaluated against test cases.'
              : 'Saved successfully · Your code is saved for evaluation even though the compiler is currently unavailable.',
        },
      }));
    } catch (err) {
      const e = err as Error & {
        status?: number;
        payload?: {
          disqualified?: boolean;
          violation?: ViolationRecord | null;
          autoSubmitted?: boolean;
          status?: 'submitted' | 'auto_submitted' | 'incomplete_expired';
          result?: ResultRecord;
          certificate?: CertificateRecord | null;
        };
      };
      if (e.status === 401) {
        setPendingQueueItem(
          {
            questionId: qId,
            answerText: sourceCode,
            markedForReview: Boolean(answersRef.current[qId]?.markedForReview),
            clientVersion: version,
          },
          qId
        );
        setQuestionSaveStates((prev) => ({ ...prev, [qId]: 'offline' }));
        setReauthRequired(true);
        setReauthError('Your session expired. Your code is preserved on this device — sign in below to save and evaluate it.');
        return;
      }
      if (e.payload?.disqualified) {
        disqualifiedRef.current = true;
        setDisqualified({
          violationType: e.payload.violation?.violationType || 'tab_switch',
          eventTimestamp: e.payload.violation?.eventTimestamp || new Date().toISOString(),
          synced: true,
          violation: e.payload.violation || null,
        });
        return;
      }
      if (e.payload?.autoSubmitted && e.payload.result && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        clearAllPending();
        onFinished({
          status: e.payload.status,
          result: e.payload.result,
          certificate: e.payload.certificate ?? null,
        });
        return;
      }

      // Queue locally so code is never lost
      setPendingQueueItem(
        {
          questionId: qId,
          answerText: sourceCode,
          markedForReview: Boolean(answersRef.current[qId]?.markedForReview),
          clientVersion: version,
        },
        qId
      );
      setQuestionSaveStates((prev) => ({
        ...prev,
        [qId]: navigator.onLine ? 'error' : 'offline',
      }));
      setCodeSaveFeedback((prev) => ({
        ...prev,
        [qId]: { tone: 'error', text: 'Save failed. Please retry.' },
      }));
      setCodeOutput((prev) => ({
        ...prev,
        [qId]: {
          available: false,
          saved: false,
          status: 'Save Failed',
          stdout: '',
          stderr: e.message || 'Could not reach server to save your code. Queued locally for retry.',
          compileOutput: '',
        },
      }));
    } finally {
      setSubmittingCode(false);
    }
  }

  function handleResetCode() {
    if (!currentQuestion) return;
    const starter = currentQuestion.starterCode || DEFAULT_C_CODE;
    updateAnswer(currentQuestion.id, starter);
    saveImmediate(currentQuestion.id, starter, currentEntry.markedForReview);
    setCodeSaveFeedback((prev) => ({ ...prev, [currentQuestion.id]: null }));
  }

  const activeOutput = currentQuestion ? codeOutput[currentQuestion.id] : null;
  const activeSaveFeedback = currentQuestion ? codeSaveFeedback[currentQuestion.id] : null;
  const activeStdin = currentQuestion ? customStdin[currentQuestion.id] ?? currentQuestion.sampleInput ?? '' : '';
  const activeSaveState: QuestionSaveState = currentQuestion
    ? questionSaveStates[currentQuestion.id] || 'idle'
    : 'idle';

  const groupedBySection = useMemo(() => {
    const groups: Array<{
      section: 'A' | 'B' | 'C';
      label: string;
      titlePrefix: string;
      marksSum: number;
      firstIdx: number;
      items: Array<{ q: PublicQuestion; idx: number }>;
    }> = [
      { section: 'A', titlePrefix: 'Section A · MCQ', label: '', marksSum: 0, firstIdx: -1, items: [] },
      { section: 'B', titlePrefix: 'Section B · Coding', label: '', marksSum: 0, firstIdx: -1, items: [] },
      { section: 'C', titlePrefix: 'Section C · Output', label: '', marksSum: 0, firstIdx: -1, items: [] },
    ];
    questions.forEach((q, idx) => {
      const g = groups.find((item) => item.section === q.section);
      if (g) {
        if (g.firstIdx === -1) g.firstIdx = idx;
        g.marksSum += Number(q.marks) || 0;
        g.items.push({ q, idx });
      }
    });
    for (const g of groups) {
      g.label = `${g.titlePrefix} (${g.marksSum} Marks)`;
    }
    return groups;
  }, [questions]);

  // Full-screen permanent lock screen when disqualified
  if (disqualified) {
    return (
      <div className="min-h-screen bg-[#0B1F3D] flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white rounded-xl border-2 border-red-700 shadow-2xl overflow-hidden">
          <div className="bg-red-700 text-white px-7 py-5 text-center space-y-1">
            <XCircle className="w-12 h-12 mx-auto text-white/95" />
            <h1 className="font-serif text-2xl sm:text-3xl font-bold tracking-wide">
              EXAMINATION TERMINATED
            </h1>
          </div>
          <div className="p-7 sm:p-8 space-y-5 text-center">
            <div className="space-y-3 text-sm sm:text-base text-[#102C54] leading-relaxed">
              <p className="font-semibold text-red-800">
                Your examination has been disqualified because a tab switch or examination-window departure was
                detected.
              </p>
              <p>Your examination access has been permanently locked.</p>
              <p className="font-medium">Please contact the event administrator.</p>
            </div>

            <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-left text-xs space-y-1.5 text-red-950 font-mono">
              <div>
                <strong>Student:</strong> {student.fullName} ({student.registerNumber})
              </div>
              <div>
                <strong>Status:</strong> DISQUALIFIED – TAB SWITCH DETECTED
              </div>
              <div>
                <strong>Event:</strong> {disqualified.violationType.replace(/_/g, ' ').toUpperCase()}
              </div>
              <div>
                <strong>Timestamp:</strong> {new Date(disqualified.eventTimestamp).toLocaleString()}
              </div>
              <div>
                <strong>Server Sync:</strong>{' '}
                {disqualified.synced ? 'Confirmed and locked' : 'Syncing violation record...'}
              </div>
            </div>

            <button
              type="button"
              onClick={onExitToDashboard}
              className="px-6 py-2.5 bg-[#102C54] hover:bg-[#1B3F72] text-[#FFFDF5] text-xs font-semibold rounded-md cursor-pointer"
            >
              Return to Student Dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!currentQuestion) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FFFDF5] p-8 text-center">
        <div>
          <p className="text-base font-semibold text-[#102C54]">No published questions available.</p>
          <button
            onClick={onExitToDashboard}
            className="mt-4 px-4 py-2 bg-[#102C54] text-white text-sm rounded-md cursor-pointer"
          >
            Back to Dashboard
          </button>
        </div>
      </div>
    );
  }

  const isLowTime = secondsLeft <= 300;
  const currentAnswered = isAnswerTextValid(currentQuestion, currentEntry.answerText);

  return (
    <div className="min-h-screen bg-[#F5F1E3]/45 flex flex-col">
      {/* Persistent Examination Header */}
      <header className="sticky top-0 z-30 bg-[#102C54] text-[#FFFDF5] border-b border-[#D5A642]/40">
        <div className="px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            <span className="font-serif text-lg font-bold text-[#FFFDF5] whitespace-nowrap shrink-0">
              CodeCraft C
            </span>
            <span className="hidden md:inline-block h-5 w-px bg-white/20" />
            <div className="hidden lg:block truncate text-xs text-[#FFFDF5]/80">
              <span className="font-semibold text-[#FFFDF5]">{student.fullName}</span> ·{' '}
              <span className="font-mono">{student.registerNumber}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-4 shrink-0">
            {/* Global Auto-Save Status Indicator */}
            <div
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] font-semibold whitespace-nowrap ${globalSaveIndicator.className}`}
            >
              {globalSaveIndicator.tone === 'offline' ? (
                <CloudOff className="w-3.5 h-3.5" />
              ) : globalSaveIndicator.tone === 'saving' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : globalSaveIndicator.tone === 'error' ? (
                <AlertTriangle className="w-3.5 h-3.5" />
              ) : (
                <Cloud className="w-3.5 h-3.5" />
              )}
              <span>{globalSaveIndicator.label}</span>
            </div>

            <div className="hidden xl:block text-xs text-[#FFFDF5]/80 tabular-nums">
              {stats.answered}/{questions.length} answered
            </div>

            <div
              className={`flex items-center gap-2 px-3 py-1.5 rounded-md font-mono text-sm font-semibold tabular-nums border ${
                isLowTime
                  ? 'bg-[#741B35] border-[#E8CA82] text-[#FFFDF5]'
                  : 'bg-[#0B1F3D] border-[#D5A642]/50 text-[#E8CA82]'
              }`}
              title="Server-authoritative remaining time"
            >
              <Clock className="w-4 h-4" />
              {formatTimer(secondsLeft)}
            </div>

            <button
              onClick={handleOpenSubmitClick}
              disabled={submittingExam}
              className="px-3.5 sm:px-4 py-2 bg-[#741B35] hover:bg-[#561226] disabled:opacity-60 text-[#FFFDF5] text-xs font-semibold rounded-md whitespace-nowrap transition-colors cursor-pointer"
            >
              Final Submit
            </button>
          </div>
        </div>
      </header>

      {/* Compulsory Questions Validation Error Banner */}
      {validationError && (
        <div className="bg-red-50 border-b-2 border-red-600 px-6 py-3.5 text-red-900">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 text-xs">
              <div className="font-semibold text-sm flex items-center gap-2 text-red-800">
                <XCircle className="w-4 h-4 shrink-0 text-red-700" />
                {validationError.message}
              </div>
              <div className="text-red-800/90">
                <strong>Unanswered questions:</strong>{' '}
                <span className="font-mono">
                  {validationError.unansweredNumbers.map((n) => `Q${n}`).join(', ')}
                </span>
              </div>
            </div>
            <button
              onClick={() => setValidationError(null)}
              className="text-xs font-semibold text-red-800 hover:underline cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {(!isOnline || pendingCount > 0 || stats.failed > 0) && (
        <div className="bg-amber-50 border-b border-amber-400 px-6 py-2.5 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-2 font-medium">
            {!isOnline ? (
              <CloudOff className="w-4 h-4 text-amber-700 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
            )}
            {!isOnline
              ? `Connection lost. ${pendingCount > 0 ? `${pendingCount} unsaved change(s) are` : 'Your editor content is'} stored safely on this device and will sync automatically when online.`
              : pendingCount > 0
                ? `${pendingCount} change(s) waiting to sync with the server. Do not close this tab until saved.`
                : `${stats.failed} answer(s) failed to save. Your work is kept locally in the editor.`}
          </span>
          <button
            type="button"
            onClick={() => {
              flushPendingQueue().catch(() => undefined);
            }}
            className="px-3 py-1 rounded bg-[#102C54] hover:bg-[#1B3F72] text-[#FFFDF5] font-semibold cursor-pointer shrink-0"
          >
            Retry Save Now
          </button>
        </div>
      )}

      {activityNotice && (
        <div className="bg-[#D5A642]/20 border-b border-[#D5A642]/50 px-6 py-2 text-xs text-[#102C54] flex items-center justify-between gap-4">
          <span className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[#741B35] shrink-0" />
            {activityNotice}
          </span>
          <button
            onClick={() => setActivityNotice('')}
            className="text-xs font-semibold text-[#741B35] hover:underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Workspace Body */}
      <div className="flex-1 flex flex-col lg:flex-row">
        {/* Main Question Area */}
        <main className="flex-1 p-4 sm:p-6 min-w-0">
          <div className="bg-white border border-[#102C54]/12 rounded-lg overflow-hidden">
            {/* Question Header */}
            <div className="px-6 py-4 bg-[#FFFDF5] border-b border-[#102C54]/10 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="font-mono text-xs font-semibold text-[#FFFDF5] bg-[#102C54] px-2.5 py-1 rounded">
                  Q{currentIndex + 1} / {questions.length}
                </span>
                <span className="text-xs font-semibold text-[#741B35]">
                  Section {currentQuestion.section} ·{' '}
                  {currentQuestion.type === 'mcq'
                    ? 'Multiple Choice'
                    : currentQuestion.type === 'predict_output'
                      ? 'Output Prediction'
                      : 'Write C Program (C11)'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span
                  className={`font-semibold px-2 py-0.5 rounded border ${
                    highlightUnanswered && !currentAnswered
                      ? 'bg-red-50 border-red-400 text-red-700'
                      : currentAnswered
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : 'bg-slate-100 border-slate-200 text-slate-600'
                  }`}
                >
                  {currentAnswered ? 'ANSWERED' : 'NOT ANSWERED'}
                </span>
                <span className="font-mono font-semibold text-[#102C54] tabular-nums">
                  {currentQuestion.marks} {currentQuestion.marks === 1 ? 'mark' : 'marks'}
                </span>
                <span
                  className={`font-semibold ${
                    activeSaveState === 'saving'
                      ? 'text-[#102C54]'
                      : activeSaveState === 'saved'
                        ? 'text-emerald-700'
                        : activeSaveState === 'error'
                          ? 'text-red-700'
                          : activeSaveState === 'offline'
                            ? 'text-amber-700'
                            : 'text-[#102C54]/55'
                  }`}
                >
                  {activeSaveState === 'saving'
                    ? 'SAVING...'
                    : activeSaveState === 'saved'
                      ? 'SAVED'
                      : activeSaveState === 'error'
                        ? 'SAVE FAILED'
                        : activeSaveState === 'offline'
                          ? 'OFFLINE (QUEUED)'
                          : 'Auto-save ready'}
                </span>
              </div>
            </div>

            {/* Question Content by Type */}
            {currentQuestion.type !== 'programming' ? (
              <div className="p-6 sm:p-8 space-y-6">
                <div>
                  <h2 className="font-serif text-xl sm:text-2xl font-bold text-[#102C54]">
                    {currentQuestion.title}
                  </h2>
                  <p className="text-sm sm:text-base text-[#102C54]/85 leading-relaxed mt-3 whitespace-pre-wrap">
                    {currentQuestion.prompt}
                  </p>
                </div>

                {currentQuestion.codeSnippet && (
                  <pre className="p-5 rounded-lg bg-[#0B1F3D] text-[#FFFDF5] font-mono text-xs sm:text-sm leading-relaxed overflow-x-auto border border-[#102C54]">
                    <code>{currentQuestion.codeSnippet}</code>
                  </pre>
                )}

                {(currentQuestion.type === 'mcq' ||
                  (currentQuestion.type === 'predict_output' &&
                    currentQuestion.options &&
                    currentQuestion.options.length > 0)) && (
                  <div className="space-y-3 pt-1">
                    {(currentQuestion.options || []).map((opt) => {
                      const selected = currentEntry.answerText === opt.key;
                      return (
                        <label
                          key={opt.key}
                          className={`flex items-start gap-3.5 p-4 rounded-lg border cursor-pointer transition-colors ${
                            selected
                              ? 'border-[#102C54] bg-[#102C54]/5'
                              : 'border-[#102C54]/15 hover:border-[#102C54]/40 bg-white'
                          }`}
                        >
                          <input
                            type="radio"
                            name={`q-${currentQuestion.id}`}
                            value={opt.key}
                            checked={selected}
                            onChange={() => {
                              updateAnswer(currentQuestion.id, opt.key);
                              saveImmediate(currentQuestion.id, opt.key, currentEntry.markedForReview);
                            }}
                            className="mt-1 accent-[#102C54]"
                          />
                          <div className="text-sm text-[#102C54] font-mono">
                            <span className="font-semibold mr-2">{opt.key}.</span>
                            <span className={currentQuestion.type === 'mcq' ? 'font-sans' : 'whitespace-pre-wrap'}>
                              {opt.text}
                            </span>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}

                {currentQuestion.type === 'predict_output' &&
                  (!currentQuestion.options || currentQuestion.options.length === 0) && (
                    <div>
                      <label className="block text-xs font-semibold text-[#102C54] mb-2">Predicted Output</label>
                      <textarea
                        rows={4}
                        value={currentEntry.answerText}
                        onChange={(e) => updateAnswer(currentQuestion.id, e.target.value)}
                        onBlur={() =>
                          saveImmediate(currentQuestion.id, currentEntry.answerText, currentEntry.markedForReview)
                        }
                        placeholder="Enter the exact output printed by the program above"
                        className="w-full max-w-xl px-4 py-3 text-sm font-mono border border-[#102C54]/25 rounded-md focus:border-[#102C54] focus:outline-none"
                      />
                    </div>
                  )}
              </div>
            ) : (
              /* SECTION B: Split-Pane C11 Monaco Compiler Workspace */
              <div className="divide-y divide-[#102C54]/12">
                <div className="grid xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-[#102C54]/12">
                  {/* Left Problem Description */}
                  <div className="xl:col-span-5 p-6 space-y-5 bg-white">
                    <div>
                      <h2 className="font-serif text-xl font-bold text-[#102C54]">{currentQuestion.title}</h2>
                      <p className="text-sm text-[#102C54]/85 leading-relaxed mt-3 whitespace-pre-wrap">
                        {currentQuestion.prompt}
                      </p>
                    </div>

                    <div className="space-y-3 pt-2 border-t border-[#102C54]/10">
                      <div>
                        <div className="text-xs font-semibold text-[#741B35] mb-1">Sample Input</div>
                        <pre className="p-3 rounded bg-[#FFFDF5] border border-[#102C54]/15 font-mono text-xs text-[#102C54] overflow-x-auto">
                          {currentQuestion.sampleInput || '(No input)'}
                        </pre>
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-[#741B35] mb-1">Sample Output</div>
                        <pre className="p-3 rounded bg-[#FFFDF5] border border-[#102C54]/15 font-mono text-xs text-[#102C54] overflow-x-auto">
                          {currentQuestion.sampleOutput || ''}
                        </pre>
                      </div>
                      <p className="text-[11px] text-[#102C54]/60 leading-relaxed">
                        Hidden test cases allocate partial marks across all 2 marks. Programs are compiled with C11
                        (GCC) in an isolated remote sandbox with strict CPU and memory limits. Your code auto-saves as
                        you type; click <strong>Submit Code</strong> to evaluate against hidden test cases.
                      </p>
                    </div>
                  </div>

                  {/* Right Monaco Code Editor */}
                  <div className="xl:col-span-7 flex flex-col bg-[#0B1F3D]">
                    <div className="px-4 py-2.5 bg-[#102C54] border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-mono text-[#E8CA82] flex items-center gap-2">
                        <Terminal className="w-3.5 h-3.5" /> solution.c (C11)
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleResetCode}
                          disabled={runningCode || submittingCode}
                          className="px-2.5 py-1.5 text-xs text-[#FFFDF5]/80 hover:text-white border border-white/20 rounded inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> Reset Code
                        </button>
                        <button
                          type="button"
                          onClick={handleRunCode}
                          disabled={runningCode || submittingCode}
                          className="px-3 py-1.5 text-xs font-semibold bg-[#D5A642] hover:bg-[#E8CA82] text-[#102C54] rounded inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                        >
                          {runningCode ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Play className="w-3.5 h-3.5" />
                          )}
                          {runningCode ? 'Running...' : 'Run Code'}
                        </button>
                        <button
                          type="button"
                          onClick={handleSubmitCode}
                          disabled={runningCode || submittingCode}
                          className="px-3 py-1.5 text-xs font-semibold bg-[#741B35] hover:bg-[#561226] text-[#FFFDF5] rounded inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                        >
                          {submittingCode ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Send className="w-3.5 h-3.5" />
                          )}
                          {submittingCode ? 'Saving...' : 'Submit Code'}
                        </button>
                      </div>
                    </div>

                    {activeSaveFeedback && (
                      <div
                        className={`px-4 py-2 text-xs font-medium border-b flex items-center gap-2 ${
                          activeSaveFeedback.tone === 'saved'
                            ? 'bg-emerald-950/90 text-emerald-100 border-emerald-700/60'
                            : activeSaveFeedback.tone === 'error'
                              ? 'bg-red-950/90 text-red-100 border-red-700/60'
                              : 'bg-[#0F294E] text-[#E8CA82] border-white/10'
                        }`}
                      >
                        {activeSaveFeedback.tone === 'saved' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                        ) : activeSaveFeedback.tone === 'error' ? (
                          <XCircle className="w-3.5 h-3.5 text-red-300 shrink-0" />
                        ) : (
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        )}
                        {activeSaveFeedback.text}
                      </div>
                    )}

                    <div className="h-[360px] w-full">
                      <Editor
                        key={currentQuestion.id}
                        height="360px"
                        defaultLanguage="c"
                        theme="vs-dark"
                        value={currentEntry.answerText}
                        onChange={(val) => updateAnswer(currentQuestion.id, val ?? '')}
                        options={{
                          fontSize: 14,
                          fontFamily: "'JetBrains Mono', monospace",
                          minimap: { enabled: false },
                          scrollBeyondLastLine: false,
                          automaticLayout: true,
                          tabSize: 4,
                          wordWrap: 'on',
                        }}
                      />
                    </div>
                  </div>
                </div>

                {/* Bottom Console Panel */}
                <div className="grid md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#102C54]/12 bg-[#FFFDF5]">
                  <div className="p-4">
                    <label className="block text-xs font-semibold text-[#102C54] mb-1.5">Input Console (stdin)</label>
                    <textarea
                      rows={4}
                      value={activeStdin}
                      onChange={(e) => setCustomStdin((prev) => ({ ...prev, [currentQuestion.id]: e.target.value }))}
                      placeholder="Provide custom input for Run Code"
                      className="w-full p-2.5 text-xs font-mono border border-[#102C54]/20 rounded bg-white focus:border-[#102C54] focus:outline-none"
                    />
                  </div>
                  <div className="p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                      <span className="text-xs font-semibold text-[#102C54]">Output Console &amp; Test Results</span>
                      <div className="flex items-center gap-2">
                        {activeOutput?.provider && (
                          <span className="text-[10px] font-mono text-[#102C54]/55">
                            {activeOutput.provider}
                          </span>
                        )}
                        {activeOutput && (
                          <span
                            className={`text-xs font-semibold ${
                              activeOutput.status === 'Accepted'
                                ? 'text-emerald-700'
                                : activeOutput.available
                                  ? 'text-[#741B35]'
                                  : 'text-amber-700'
                            }`}
                          >
                            {activeOutput.status}
                          </span>
                        )}
                      </div>
                    </div>

                    {!activeOutput ? (
                      <div className="p-3 rounded border border-dashed border-[#102C54]/20 text-xs text-[#102C54]/55">
                        Click <strong>Run Code</strong> to test against stdin or <strong>Submit Code</strong> to save
                        your C program and evaluate against test cases.
                      </div>
                    ) : (
                      <div className="space-y-2 text-xs font-mono">
                        {activeOutput.message && (
                          <div className="p-2.5 rounded bg-amber-50 border border-amber-200 text-amber-900 font-sans">
                            {activeOutput.message}
                          </div>
                        )}
                        {activeOutput.compileOutput && (
                          <pre className="p-2.5 rounded bg-[#741B35]/10 text-[#741B35] overflow-x-auto whitespace-pre-wrap">
                            {activeOutput.compileOutput}
                          </pre>
                        )}
                        {activeOutput.stderr && (
                          <pre className="p-2.5 rounded bg-[#741B35]/10 text-[#741B35] overflow-x-auto whitespace-pre-wrap">
                            {activeOutput.stderr}
                          </pre>
                        )}
                        {activeOutput.stdout && (
                          <pre className="p-2.5 rounded bg-[#0B1F3D] text-[#FFFDF5] overflow-x-auto whitespace-pre-wrap">
                            {activeOutput.stdout}
                          </pre>
                        )}
                        {activeOutput.testResults && activeOutput.testResults.length > 0 && (
                          <div className="space-y-1.5 pt-1 font-sans">
                            <div className="font-semibold text-[#102C54]">
                              Passed {activeOutput.passedCount}/{activeOutput.totalCount} test cases · Marks awarded:{' '}
                              {activeOutput.marksAwarded?.toFixed(2)} / {currentQuestion.marks}
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {activeOutput.testResults.map((tc) => (
                                <div
                                  key={tc.index}
                                  className={`px-2.5 py-1 rounded border text-[11px] inline-flex items-center gap-1 ${
                                    tc.passed
                                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                      : 'bg-[#741B35]/8 border-[#741B35]/20 text-[#741B35]'
                                  }`}
                                >
                                  {tc.passed ? (
                                    <CheckCircle2 className="w-3 h-3" />
                                  ) : (
                                    <XCircle className="w-3 h-3" />
                                  )}
                                  Case {tc.index} ({tc.isHidden ? 'Hidden' : 'Sample'}): {tc.status}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Footer Action Bar */}
            <div className="px-6 py-4 bg-[#FFFDF5] border-t border-[#102C54]/10 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => navigateTo(currentIndex - 1)}
                  disabled={currentIndex === 0}
                  className="px-3.5 py-2 text-xs font-semibold border border-[#102C54]/20 rounded-md text-[#102C54] disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" /> Previous
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo(currentIndex + 1)}
                  disabled={currentIndex === questions.length - 1}
                  className="px-3.5 py-2 text-xs font-semibold bg-[#102C54] text-[#FFFDF5] rounded-md disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                >
                  Next <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const nextMarked = !currentEntry.markedForReview;
                    updateAnswer(currentQuestion.id, currentEntry.answerText, nextMarked);
                    saveImmediate(currentQuestion.id, currentEntry.answerText, nextMarked);
                  }}
                  className={`px-3.5 py-2 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 border cursor-pointer ${
                    currentEntry.markedForReview
                      ? currentAnswered
                        ? 'bg-purple-600 border-purple-700 text-white'
                        : 'bg-orange-500 border-orange-600 text-white'
                      : 'bg-white border-orange-400 text-orange-700 hover:bg-orange-50'
                  }`}
                >
                  <BookmarkCheck className="w-3.5 h-3.5" />
                  {currentEntry.markedForReview ? 'Unmark Review' : 'Mark for Review'}
                </button>
              </div>
            </div>
          </div>
        </main>

        {/* Right Question Navigation Palette */}
        <aside className="w-full lg:w-76 shrink-0 bg-white border-t lg:border-t-0 lg:border-l border-[#102C54]/12 p-5 flex flex-col gap-5">
          <div>
            <h3 className="font-serif text-base font-bold text-[#102C54]">Question Palette</h3>
            <p className="text-[11px] font-mono text-[#102C54]/70 mt-1 tabular-nums">
              Answered: {stats.answered}/{questions.length} · Saved: {stats.saved}/{questions.length}
            </p>
            <div className="grid grid-cols-2 gap-2 mt-3 text-center">
              <div className="p-2 rounded bg-emerald-50/70 border border-emerald-200">
                <div className="font-mono text-sm font-bold text-emerald-700 tabular-nums">{stats.answeredOnly}</div>
                <div className="text-[10px] text-[#102C54]/70">Answered</div>
              </div>
              <div
                className={`p-2 rounded border ${
                  highlightUnanswered && stats.unanswered > 0
                    ? 'bg-red-50 border-red-400'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div
                  className={`font-mono text-sm font-bold tabular-nums ${
                    highlightUnanswered && stats.unanswered > 0 ? 'text-red-700' : 'text-slate-700'
                  }`}
                >
                  {stats.unanswered}
                </div>
                <div className="text-[10px] text-[#102C54]/70">Not Answered</div>
              </div>
              <div className="p-2 rounded bg-orange-50 border border-orange-200">
                <div className="font-mono text-sm font-bold text-orange-600 tabular-nums">{stats.markedOnly}</div>
                <div className="text-[10px] text-[#102C54]/70">Marked for Review</div>
              </div>
              <div className="p-2 rounded bg-purple-50 border border-purple-200">
                <div className="font-mono text-sm font-bold text-purple-700 tabular-nums">{stats.answeredAndMarked}</div>
                <div className="text-[10px] text-[#102C54]/70">Answered &amp; Review</div>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            {/* Section Filter Tabs (preserves each student's sequential shuffled order) */}
            <div className="grid grid-cols-4 gap-1 p-1 bg-[#F5F1E3] rounded-md text-[10px] font-semibold">
              {(['ALL', 'A', 'B', 'C'] as const).map((sec) => {
                const count =
                  sec === 'ALL'
                    ? questions.length
                    : groupedBySection.find((g) => g.section === sec)?.items.length || 0;
                const active = paletteSectionFilter === sec;
                return (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setPaletteSectionFilter(sec)}
                    className={`py-1 rounded transition-colors cursor-pointer ${
                      active ? 'bg-white text-[#102C54] shadow-sm' : 'text-[#102C54]/65 hover:text-[#102C54]'
                    }`}
                  >
                    {sec === 'ALL' ? `All (${count})` : `${sec} (${count})`}
                  </button>
                );
              })}
            </div>

            <div className="text-[11px] font-semibold text-[#741B35]">
              {paletteSectionFilter === 'ALL'
                ? 'Exam Sequence (Randomized)'
                : groupedBySection.find((g) => g.section === paletteSectionFilter)?.label || ''}
            </div>

            <div className="overflow-y-auto max-h-[52vh] pr-1">
              <div className="grid grid-cols-5 gap-1.5">
                {questions.map((q, idx) => {
                  if (paletteSectionFilter !== 'ALL' && q.section !== paletteSectionFilter) {
                    return null;
                  }
                  const displayNum = idx + 1;
                  const isCurrent = idx === currentIndex;
                  const isMarked = Boolean(answers[q.id]?.markedForReview);
                  const isAns = isAnswerTextValid(q, answers[q.id]?.answerText);
                  const isErrorUnanswered = highlightUnanswered && !isAns;

                  let cls = 'bg-slate-200 text-slate-700 border-slate-300';
                  let stateLabel = 'Not Answered';
                  if (isAns && isMarked) {
                    cls = 'bg-purple-600 text-white border-purple-700';
                    stateLabel = 'Answered and Marked for Review';
                  } else if (isMarked) {
                    cls = 'bg-orange-500 text-white border-orange-600';
                    stateLabel = 'Marked for Review';
                  } else if (isAns) {
                    cls = 'bg-emerald-600 text-white border-emerald-700';
                    stateLabel = 'Answered';
                  }
                  if (isErrorUnanswered) {
                    cls = 'bg-red-600 text-white border-red-700';
                    stateLabel = 'Not Answered (Required)';
                  }
                  if (isCurrent) {
                    cls += ' ring-2 ring-blue-500 ring-offset-1';
                  }
                  const typeLabel =
                    q.type === 'mcq' ? 'MCQ' : q.type === 'programming' ? 'Coding' : 'Output';

                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => navigateTo(idx)}
                      title={`Q${displayNum} · Section ${q.section} (${typeLabel}): ${stateLabel}`}
                      className={`relative h-8 rounded border text-xs font-mono font-semibold tabular-nums transition-opacity hover:opacity-90 cursor-pointer ${cls}`}
                    >
                      {displayNum}
                      <span
                        className={`sr-only`}
                      >
                        Section {q.section}
                      </span>
                      {isAns && isMarked && (
                        <span
                          className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border border-white"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="border-t border-[#102C54]/10 pt-4 space-y-2 text-[11px] text-[#102C54]/75">
            <div className="grid grid-cols-1 gap-y-1.5">
              <span className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-sm bg-emerald-600 inline-block shrink-0" /> Answered
              </span>
              <span className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-sm bg-slate-300 inline-block shrink-0" /> Not Answered
              </span>
              <span className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-sm bg-orange-500 inline-block shrink-0" /> Marked for Review
              </span>
              <span className="flex items-center gap-2">
                <span className="relative w-3 h-3 rounded-sm bg-purple-600 inline-block shrink-0">
                  <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-emerald-400 border border-white" />
                </span>
                Answered and Marked for Review
              </span>
              <span className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-sm border-2 border-blue-500 bg-white inline-block shrink-0" /> Current Question
              </span>
              {highlightUnanswered && (
                <span className="flex items-center gap-2 text-red-700 font-semibold">
                  <span className="w-3 h-3 rounded-sm bg-red-600 inline-block shrink-0" /> Unanswered (Required)
                </span>
              )}
            </div>
          </div>
        </aside>
      </div>

      {/* Review Confirmation Warning Modal (when all compulsory questions answered and >= 1 marked for review) */}
      {showReviewWarningModal && (
        <div className="fixed inset-0 z-50 bg-[#0B1F3D]/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 border border-orange-300 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <BookmarkCheck className="w-6 h-6 text-orange-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="font-serif text-xl font-bold text-[#102C54]">Questions Marked for Review</h3>
                <p className="text-sm text-[#102C54]/80 leading-relaxed">
                  You have marked questions for review. Please review them before final submission.
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-orange-50 border border-orange-200 text-xs space-y-1.5">
              <div className="font-semibold text-orange-900">
                Total marked for review: <span className="font-mono">{stats.marked}</span>
              </div>
              <div className="text-orange-900/90 font-mono leading-relaxed">
                {stats.markedQuestions.map((q) => `Q${questions.findIndex((item) => item.id === q.id) + 1}`).join(', ')}
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  const firstMarked = stats.markedQuestions[0];
                  setShowReviewWarningModal(false);
                  if (firstMarked) {
                    const idx = questions.findIndex((q) => q.id === firstMarked.id);
                    if (idx >= 0) navigateTo(idx);
                  }
                }}
                className="px-4 py-2 text-xs font-semibold border border-[#102C54]/25 bg-white text-[#102C54] hover:bg-[#FFFDF5] rounded-md cursor-pointer"
              >
                Review Now
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowReviewWarningModal(false);
                  setShowSubmitModal(true);
                }}
                className="px-5 py-2 text-xs font-semibold bg-[#741B35] hover:bg-[#561226] text-[#FFFDF5] rounded-md cursor-pointer"
              >
                Submit Anyway
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Final Submission Confirmation Modal (Only reachable when all compulsory questions answered) */}
      {showSubmitModal && (
        <div className="fixed inset-0 z-50 bg-[#0B1F3D]/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 border border-[#102C54]/20 shadow-xl space-y-4">
            <h3 className="font-serif text-2xl font-bold text-[#102C54]">Confirm Final Submission</h3>
            <p className="text-sm text-[#102C54]/75 leading-relaxed">
              All <strong>{questions.length}</strong> compulsory questions have been answered. Once submitted, your
              examination will be locked, evaluated immediately, and your Certificate of Participation will be generated.
            </p>
            <div className="grid grid-cols-3 gap-2 py-2 text-center">
              <div className="p-2.5 rounded bg-emerald-50 border border-emerald-200">
                <div className="font-mono font-bold text-emerald-700 tabular-nums">
                  {stats.answered}/{questions.length}
                </div>
                <div className="text-[11px] text-[#102C54]/65">Answered</div>
              </div>
              <div className="p-2.5 rounded bg-[#FFFDF5] border border-[#102C54]/10">
                <div className="font-mono font-bold text-[#102C54] tabular-nums">{stats.saved}/{questions.length}</div>
                <div className="text-[11px] text-[#102C54]/65">Saved</div>
              </div>
              <div className="p-2.5 rounded bg-[#FFFDF5] border border-[#102C54]/10">
                <div className="font-mono font-bold text-orange-600 tabular-nums">{stats.marked}</div>
                <div className="text-[11px] text-[#102C54]/65">Review</div>
              </div>
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowSubmitModal(false)}
                disabled={submittingExam}
                className="px-4 py-2 text-xs font-semibold border border-[#102C54]/20 rounded-md text-[#102C54] cursor-pointer"
              >
                Continue Examination
              </button>
              <button
                type="button"
                onClick={() => handleFinalSubmit(false)}
                disabled={submittingExam}
                className="px-5 py-2 text-xs font-semibold bg-[#741B35] hover:bg-[#561226] disabled:opacity-60 text-[#FFFDF5] rounded-md cursor-pointer"
              >
                {submittingExam ? 'Evaluating & Submitting...' : 'Confirm & Submit'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Inline Session Recovery Modal — keeps student answers and attempt intact across deployments */}
      {reauthRequired && (
        <div className="fixed inset-0 z-[60] bg-[#0B1F3D]/80 flex items-center justify-center p-4">
          <form
            onSubmit={handleInlineReauth}
            className="bg-white rounded-xl max-w-md w-full p-6 border-2 border-[#D5A642] shadow-2xl space-y-4"
          >
            <div className="space-y-1">
              <h3 className="font-serif text-xl font-bold text-[#102C54]">Sign In to Protect &amp; Submit Your Answers</h3>
              <p className="text-xs text-[#102C54]/75 leading-relaxed">
                {reauthError || 'Your session expired. Your editor content and answers are safely kept on this device.'}
              </p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#102C54] mb-1">Register Number</label>
              <input
                type="text"
                readOnly
                value={student.registerNumber}
                className="w-full px-3 py-2 text-sm font-mono bg-[#F5F1E3]/60 border border-[#102C54]/20 rounded-md text-[#102C54]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#102C54] mb-1">Password</label>
              <input
                type="password"
                required
                autoFocus
                value={reauthPassword}
                onChange={(ev) => setReauthPassword(ev.target.value)}
                placeholder="Re-enter your password"
                className="w-full px-3 py-2 text-sm border border-[#102C54]/25 rounded-md focus:border-[#102C54] focus:outline-none"
              />
            </div>
            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-[11px] text-[#102C54]/60">
                {pendingCount > 0 ? `${pendingCount} pending item(s) queued safely` : 'All current edits retained'}
              </span>
              <button
                type="submit"
                disabled={reauthBusy}
                className="px-4 py-2 bg-[#102C54] hover:bg-[#1B3F72] disabled:opacity-60 text-[#FFFDF5] text-xs font-semibold rounded-md cursor-pointer"
              >
                {reauthBusy ? 'Restoring...' : 'Restore Session & Sync'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
