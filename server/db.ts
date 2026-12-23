import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  AdminAuditLog,
  AdminQuestion,
  AnalyticsSummary,
  CertificateRecord,
  CertificateType,
  CodeSubmissionRecord,
  CompilerLogRecord,
  ExamActivityLog,
  ExaminationAttempt,
  ExaminationSettings,
  LeaderboardEntry,
  PublicQuestion,
  ResultRecord,
  SavedAnswer,
  StudentRecord,
  UnansweredQuestionInfo,
  ViolationRecord,
} from '../src/types.ts';
import { createAdditionalSectionCQuestions, createSeedQuestions } from './seedQuestions.ts';
import { cryptoShuffle } from './security.ts';

interface StoredStudent extends StudentRecord {
  passwordHash: string;
}

interface StoredAdmin {
  id: string;
  username: string;
  fullName: string;
  email: string;
  passwordHash: string;
  role: 'admin';
  createdAt: string;
  updatedAt: string;
}

interface DatabaseSchema {
  version: number;
  studentCounter: number;
  students: StoredStudent[];
  admins: StoredAdmin[];
  questions: AdminQuestion[];
  settings: ExaminationSettings;
  attempts: ExaminationAttempt[];
  answers: Array<SavedAnswer & { attemptId: string }>;
  codeSubmissions: CodeSubmissionRecord[];
  results: ResultRecord[];
  certificates: CertificateRecord[];
  auditLogs: AdminAuditLog[];
  activityLogs: ExamActivityLog[];
  compilerLogs: CompilerLogRecord[];
  violations: ViolationRecord[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const DB_FILE = path.join(DATA_DIR, 'codecraft_db.json');
const MAX_BACKUPS = 20;
const AUTO_BACKUP_MIN_INTERVAL_MS = 5 * 60 * 1000;
const AUTO_BACKUP_MUTATION_THRESHOLD = 100;

let lastWriteAt: string | null = null;
let lastWriteError: string | null = null;
let lastBackupAtMs = 0;
let mutationsSinceBackup = 0;
let dbLoadError: string | null = null;
let restoredFromBackup: string | null = null;

function defaultSettings(): ExaminationSettings {
  const now = new Date().toISOString();
  return {
    eventTitle: 'CodeCraft C – From Syntax to Solutions',
    eventSubtitle: 'Final-Day Industry Readiness C Programming Competition',
    organizerLine:
      'Department of Artificial Intelligence and Data Science & Iterators Club · Jansons Institute of Technology (Autonomous), Coimbatore',
    examDate: new Date().toISOString().slice(0, 10),
    startTime: '09:30',
    durationMinutes: 90,
    registrationOpen: true,
    examActive: true,
    paperPublished: true,
    leaderboardPublished: false,
    enforceFullscreen: false,
    passingPercentage: 50,
    rawTotalMarks: 100,
    finalTotalMarks: 100,
    approvedQuestionCount: 50,
    approvedTotalMarks: 100,
    markDistributionApprovedAt: null,
    markDistributionApprovedBy: null,
    instructions: [
      '1. This examination contains 50 compulsory questions divided across three sections (A, B, and C) totaling 100 marks.',
      '2. Duration is 90 minutes controlled by the server countdown timer. The examination submits automatically when time expires.',
      '3. Section A (Q1–Q25): 25 MCQs (2 marks each = 50 marks) · Section B (Q26–Q35): 10 Coding Challenges (2 marks each = 20 marks) · Section C (Q36–Q50): 15 Output Prediction MCQs (2 marks each = 30 marks).',
      '4. There is no negative marking. Passing requires a score of at least 50 / 100 (50.00%).',
      '5. Your answers, C source code, and review marks are saved automatically as you work. In case of an accidental browser refresh, log back in to continue where you left off.',
      '6. You may mark any question for review using the Mark for Review button before final submission.',
      '7. Zero-tolerance proctoring is active: switching browser tabs or leaving the examination window will immediately disqualify your attempt.',
      '8. A Certificate of Participation is issued upon completing and submitting all 50 questions; scoring 50% or higher also earns a Certificate of Achievement.',
    ].join('\n'),
    jitLogoDataUrl: '',
    clubLogoDataUrl: '',
    partnerLogoDataUrl: '',
    hodName: 'HoD, AI & DS',
    coordinatorName: 'Event Coordinator',
    eventCoordinatorSigUrl: '',
    facultyCoordinatorsSigUrl: '',
    hodSigUrl: '',
    updatedAt: now,
  };
}

function createInitialDb(): DatabaseSchema {
  return {
    version: 4,
    studentCounter: 0,
    students: [],
    admins: [],
    questions: createSeedQuestions(),
    settings: defaultSettings(),
    attempts: [],
    answers: [],
    codeSubmissions: [],
    results: [],
    certificates: [],
    auditLogs: [],
    activityLogs: [],
    compilerLogs: [],
    violations: [],
  };
}

let dbCache: DatabaseSchema | null = null;

function isValidDbShape(parsed: unknown): parsed is Partial<DatabaseSchema> {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
  const obj = parsed as Record<string, unknown>;
  return (
    Array.isArray(obj.students) &&
    Array.isArray(obj.admins) &&
    Array.isArray(obj.questions) &&
    Array.isArray(obj.attempts) &&
    Array.isArray(obj.answers)
  );
}

function listBackupFiles(): string[] {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => f.startsWith('codecraft_db.') && f.endsWith('.json'))
    .sort()
    .reverse();
}

function pruneOldBackups(): void {
  const files = listBackupFiles();
  for (let i = MAX_BACKUPS; i < files.length; i++) {
    try {
      fs.unlinkSync(path.join(BACKUP_DIR, files[i]));
    } catch {
      // Ignore cleanup failure
    }
  }
}

export function createBackupSnapshot(reason = 'auto'): string | null {
  try {
    if (!fs.existsSync(DB_FILE)) return null;
    if (!fs.existsSync(BACKUP_DIR)) {
      fs.mkdirSync(BACKUP_DIR, { recursive: true });
    }
    const safeReason = reason.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24) || 'auto';
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    const backupName = `codecraft_db.${safeReason}.${stamp}.${crypto.randomBytes(2).toString('hex')}.json`;
    const backupPath = path.join(BACKUP_DIR, backupName);
    const tmpPath = `${backupPath}.tmp`;
    const content = fs.readFileSync(DB_FILE);
    // Verify the source bytes parse as a valid database before saving snapshot
    const parsed = JSON.parse(content.toString('utf8'));
    if (!isValidDbShape(parsed)) {
      console.error('[DB Backup] Refusing to snapshot invalid database payload.');
      return null;
    }
    const fd = fs.openSync(tmpPath, 'w');
    try {
      fs.writeFileSync(fd, content);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmpPath, backupPath);
    lastBackupAtMs = Date.now();
    mutationsSinceBackup = 0;
    pruneOldBackups();
    return backupPath;
  } catch (err) {
    console.error('[DB Backup] Failed to create backup snapshot:', err instanceof Error ? err.message : err);
    return null;
  }
}

function tryLoadLatestValidBackup(): { data: Partial<DatabaseSchema>; file: string } | null {
  const files = listBackupFiles();
  for (const name of files) {
    const fullPath = path.join(BACKUP_DIR, name);
    try {
      const raw = fs.readFileSync(fullPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (isValidDbShape(parsed)) {
        return { data: parsed, file: name };
      }
    } catch {
      // Try next older backup
    }
  }
  return null;
}

function hydrateDbObject(parsed: Partial<DatabaseSchema>): DatabaseSchema {
  return {
    ...createInitialDb(),
    ...parsed,
    settings: { ...defaultSettings(), ...(parsed.settings || {}) },
  };
}

function ensureLoaded(): DatabaseSchema {
  if (dbCache) return dbCache;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(DB_FILE)) {
    let parsed: Partial<DatabaseSchema> | null = null;
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const candidate = JSON.parse(raw);
      if (!isValidDbShape(candidate)) {
        throw new Error('Database JSON does not match expected schema arrays.');
      }
      parsed = candidate;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error(`[DB CRITICAL] Failed to read primary database file (${errMsg}). Attempting backup recovery — primary file will NOT be overwritten.`);
      // Preserve the unreadable file for forensic recovery before doing anything else
      try {
        const quarantine = `${DB_FILE}.corrupt.${Date.now()}.bak`;
        fs.copyFileSync(DB_FILE, quarantine);
        console.error(`[DB CRITICAL] Preserved unreadable DB copy at ${quarantine}`);
      } catch {
        // Ignore copy error
      }
      const recovered = tryLoadLatestValidBackup();
      if (!recovered) {
        dbLoadError = `Primary database unreadable and no valid backup found: ${errMsg}`;
        throw new Error(dbLoadError);
      }
      console.warn(`[DB RECOVERY] Restored in-memory state from verified backup: ${recovered.file}`);
      restoredFromBackup = recovered.file;
      parsed = recovered.data;
    }

    dbCache = hydrateDbObject(parsed);
    dbLoadError = null;

    const hasLegacyBank =
      !dbCache.questions ||
      dbCache.questions.length === 0 ||
      (parsed.version || 1) < 2 ||
      dbCache.questions.some((q) => (q as { type: string }).type === 'fill_blank' || (q as { section: string }).section === 'D');
    if (hasLegacyBank) {
      createBackupSnapshot('pre-legacy-migration');
      const freshSettings = defaultSettings();
      dbCache.questions = createSeedQuestions();
      dbCache.version = 4;
      dbCache.settings.rawTotalMarks = computeRawTotal(dbCache.questions.filter((q) => q.published));
      dbCache.settings.finalTotalMarks = 100;
      dbCache.settings.approvedQuestionCount = 50;
      dbCache.settings.approvedTotalMarks = 100;
      dbCache.settings.instructions = freshSettings.instructions;
      dbCache.settings.updatedAt = new Date().toISOString();
      saveDb(dbCache);
    } else {
      // Idempotent v4 migration:
      // - Preserve Q1–Q45 content, IDs, options, answer keys, and test cases verbatim.
      // - Append Q46–Q50 if missing (deduplicated by id & questionNumber).
      // - Ensure all 50 questions (Q1–Q50) are published and active in the student exam.
      // - Ensure all 15 Section C Output Prediction questions (Q36–Q50) carry 2 marks each (15×2=30).
      // - Total: 25×2 + 10×2 + 15×2 = 100 marks (pass ≥ 50/100).
      const now = new Date().toISOString();
      const freshSettings = defaultSettings();
      const existingIds = new Set(dbCache.questions.map((q) => q.id));
      const existingNums = new Set(dbCache.questions.map((q) => q.questionNumber));
      const additions = createAdditionalSectionCQuestions(now).filter(
        (q) => !existingIds.has(q.id) && !existingNums.has(q.questionNumber)
      );
      let changed = false;
      if (additions.length > 0) {
        dbCache.questions.push(...additions);
        dbCache.questions.sort((a, b) => a.questionNumber - b.questionNumber);
        changed = true;
      }
      const newIds = new Set(['q-c-11', 'q-c-12', 'q-c-13', 'q-c-14', 'q-c-15']);
      for (const q of dbCache.questions) {
        if (q.section === 'C' && q.questionNumber >= 36 && q.questionNumber <= 50 && q.marks !== 2) {
          q.marks = 2;
          q.updatedAt = now;
          changed = true;
        }
        if ((newIds.has(q.id) || (q.questionNumber >= 46 && q.questionNumber <= 50)) && (!q.published || q.pendingApproval)) {
          q.published = true;
          q.pendingApproval = false;
          q.updatedAt = now;
          changed = true;
        }
      }
      if ((parsed.version || 2) < 4 || dbCache.settings.approvedQuestionCount !== 50 || dbCache.settings.approvedTotalMarks !== 100 || dbCache.settings.finalTotalMarks !== 100) {
        dbCache.version = 4;
        dbCache.settings.approvedQuestionCount = 50;
        dbCache.settings.approvedTotalMarks = 100;
        dbCache.settings.finalTotalMarks = 100;
        dbCache.settings.rawTotalMarks = computeRawTotal(dbCache.questions.filter((q) => q.published));
        dbCache.settings.instructions = freshSettings.instructions;
        dbCache.settings.updatedAt = now;
        changed = true;
      }
      if (changed) {
        createBackupSnapshot('pre-v4-migration');
        dbCache.settings.rawTotalMarks = computeRawTotal(dbCache.questions.filter((q) => q.published));
        saveDb(dbCache);
      }
    }
    return dbCache;
  }

  // Only initialize a brand-new database when NO primary file exists AND NO backups exist
  const recovered = tryLoadLatestValidBackup();
  if (recovered) {
    console.warn(`[DB RECOVERY] Primary DB file missing; restored from verified backup: ${recovered.file}`);
    restoredFromBackup = recovered.file;
    dbCache = hydrateDbObject(recovered.data);
    saveDb(dbCache);
    return dbCache;
  }

  dbCache = createInitialDb();
  saveDb(dbCache);
  return dbCache;
}

let writeSequence = 0;

function saveDb(db: DatabaseSchema): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  writeSequence = (writeSequence + 1) % 1_000_000;
  const tmpFile = `${DB_FILE}.${process.pid}.${Date.now()}.${writeSequence}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    // Compact serialization reduces write payload and event-loop blocking under concurrent load
    const serialized = JSON.stringify(db);
    const fd = fs.openSync(tmpFile, 'w');
    try {
      fs.writeFileSync(fd, serialized, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmpFile, DB_FILE);
    lastWriteAt = new Date().toISOString();
    lastWriteError = null;
  } catch (err) {
    lastWriteError = err instanceof Error ? err.message : String(err);
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // Ignore cleanup error
    }
    throw err;
  }
}

export function getDatabaseHealth(): {
  ok: boolean;
  readable: boolean;
  writable: boolean;
  lastWriteAt: string | null;
  lastWriteError: string | null;
  loadError: string | null;
  restoredFromBackup: string | null;
  backupCount: number;
  fileSizeBytes: number;
  counts: {
    students: number;
    questions: number;
    attempts: number;
    answers: number;
    results: number;
    certificates: number;
  } | null;
} {
  let readable = false;
  let writable = false;
  let fileSizeBytes = 0;
  let counts: {
    students: number;
    questions: number;
    attempts: number;
    answers: number;
    results: number;
    certificates: number;
  } | null = null;

  try {
    const db = ensureLoaded();
    readable = true;
    counts = {
      students: db.students.length,
      questions: db.questions.length,
      attempts: db.attempts.length,
      answers: db.answers.length,
      results: db.results.length,
      certificates: db.certificates.length,
    };
  } catch {
    readable = false;
  }

  try {
    if (fs.existsSync(DB_FILE)) {
      fileSizeBytes = fs.statSync(DB_FILE).size;
    }
    fs.accessSync(DATA_DIR, fs.constants.W_OK);
    writable = true;
  } catch {
    writable = false;
  }

  return {
    ok: readable && writable && !lastWriteError,
    readable,
    writable,
    lastWriteAt,
    lastWriteError,
    loadError: dbLoadError,
    restoredFromBackup,
    backupCount: listBackupFiles().length,
    fileSizeBytes,
    counts,
  };
}

export function mutateDb<T>(fn: (db: DatabaseSchema) => T): T {
  const db = ensureLoaded();
  const result = fn(db);
  saveDb(db);
  mutationsSinceBackup += 1;
  if (
    mutationsSinceBackup >= AUTO_BACKUP_MUTATION_THRESHOLD ||
    Date.now() - lastBackupAtMs >= AUTO_BACKUP_MIN_INTERVAL_MS
  ) {
    createBackupSnapshot('auto');
  }
  return result;
}

export function readDb(): DatabaseSchema {
  return ensureLoaded();
}

export function toPublicStudent(student: StoredStudent): StudentRecord {
  const db = ensureLoaded();
  const attempts = db.attempts
    .filter((a) => a.studentId === student.id)
    .sort((a, b) => b.attemptNumber - a.attemptNumber);
  const latest = attempts[0];
  const result = latest ? db.results.find((r) => r.attemptId === latest.id) : undefined;
  const { passwordHash: _omit, ...safe } = student;
  return {
    ...safe,
    examStatus: latest ? latest.status : 'not_started',
    finalScore: result ? result.finalScore : null,
    passed: result ? result.passed : null,
  };
}

const DISPLAY_KEYS: Array<'A' | 'B' | 'C' | 'D'> = ['A', 'B', 'C', 'D'];

export function toPublicQuestion(q: AdminQuestion, optionOrder?: Array<'A' | 'B' | 'C' | 'D'>): PublicQuestion {
  let options = q.options ? q.options.map((o) => ({ key: o.key, text: o.text })) : undefined;
  if (options && options.length > 0 && optionOrder && optionOrder.length === options.length) {
    const byKey = new Map(options.map((o) => [o.key, o]));
    const reordered = optionOrder
      .map((origKey, idx) => {
        const found = byKey.get(origKey);
        if (!found) return null;
        return { key: DISPLAY_KEYS[idx] || origKey, text: found.text };
      })
      .filter((item): item is { key: 'A' | 'B' | 'C' | 'D'; text: string } => item !== null);
    if (reordered.length === options.length) {
      options = reordered;
    }
  }
  return {
    id: q.id,
    questionNumber: q.questionNumber,
    section: q.section,
    type: q.type,
    title: q.title,
    prompt: q.prompt,
    codeSnippet: q.codeSnippet,
    marks: q.marks,
    options,
    sampleInput: q.sampleInput,
    sampleOutput: q.sampleOutput,
    starterCode: q.starterCode,
  };
}

/** Generate independent per-attempt shuffled question order and option order map (called once per attempt). */
export function createAttemptRandomization(publishedQuestions: AdminQuestion[]): {
  questionOrder: string[];
  optionOrderMap: Record<string, Array<'A' | 'B' | 'C' | 'D'>>;
  randomizedAt: string;
} {
  const shuffledQuestions = cryptoShuffle(publishedQuestions);
  const questionOrder = shuffledQuestions.map((q) => q.id);
  const optionOrderMap: Record<string, Array<'A' | 'B' | 'C' | 'D'>> = {};

  for (const q of publishedQuestions) {
    if ((q.type === 'mcq' || q.type === 'predict_output') && q.options && q.options.length > 1) {
      const originalKeys = q.options.map((o) => o.key);
      optionOrderMap[q.id] = cryptoShuffle(originalKeys);
    }
  }

  return {
    questionOrder,
    optionOrderMap,
    randomizedAt: new Date().toISOString(),
  };
}

/** Convert student-facing shuffled option letter (A–D) to canonical original option letter before storing/grading. */
export function mapDisplayOptionToCanonical(
  attempt: ExaminationAttempt,
  question: AdminQuestion,
  rawAnswer: string
): string {
  const order = attempt.optionOrderMap?.[question.id];
  if (!order || order.length === 0) return rawAnswer;
  if (question.type !== 'mcq' && question.type !== 'predict_output') return rawAnswer;
  if (!question.options || question.options.length === 0) return rawAnswer;

  const trimmed = rawAnswer.trim().toUpperCase();
  const displayIdx = DISPLAY_KEYS.indexOf(trimmed as 'A' | 'B' | 'C' | 'D');
  if (displayIdx === -1 || displayIdx >= order.length) return rawAnswer;
  return order[displayIdx];
}

/** Convert stored canonical original option letter back to the student's displayed shuffled letter (A–D). */
export function mapCanonicalOptionToDisplay(
  attempt: ExaminationAttempt,
  question: AdminQuestion,
  canonicalAnswer: string
): string {
  const order = attempt.optionOrderMap?.[question.id];
  if (!order || order.length === 0) return canonicalAnswer;
  if (question.type !== 'mcq' && question.type !== 'predict_output') return canonicalAnswer;
  if (!question.options || question.options.length === 0) return canonicalAnswer;

  const trimmed = canonicalAnswer.trim().toUpperCase();
  const displayIdx = order.indexOf(trimmed as 'A' | 'B' | 'C' | 'D');
  if (displayIdx === -1 || displayIdx >= DISPLAY_KEYS.length) return canonicalAnswer;
  return DISPLAY_KEYS[displayIdx];
}

/** Strip internal server-only randomization mapping tables before returning an attempt to the student client. */
export function toPublicAttempt(attempt: ExaminationAttempt): ExaminationAttempt {
  const { questionOrder, optionOrderMap: _omitMap, ...rest } = attempt;
  return {
    ...rest,
    isRandomized: Boolean(questionOrder && questionOrder.length > 0),
  };
}

/** Build the deterministic student-safe question list and display-mapped saved answers for a given attempt. */
export function buildAttemptQuestionsAndAnswers(
  db: DatabaseSchema,
  attempt: ExaminationAttempt
): { questions: PublicQuestion[]; savedAnswers: SavedAnswer[] } {
  const published = db.questions.filter((q) => q.published);
  const byId = new Map(published.map((q) => [q.id, q]));

  let orderedQuestions: AdminQuestion[];
  if (attempt.questionOrder && attempt.questionOrder.length > 0) {
    const seen = new Set<string>();
    orderedQuestions = [];
    for (const qId of attempt.questionOrder) {
      const q = byId.get(qId);
      if (q && !seen.has(q.id)) {
        seen.add(q.id);
        orderedQuestions.push(q);
      }
    }
    // Safety net: append any newly published question missing from legacy attempt order
    for (const q of published.sort((a, b) => a.questionNumber - b.questionNumber)) {
      if (!seen.has(q.id)) orderedQuestions.push(q);
    }
  } else {
    orderedQuestions = published.slice().sort((a, b) => a.questionNumber - b.questionNumber);
  }

  const questions = orderedQuestions.map((q) =>
    toPublicQuestion(q, attempt.optionOrderMap?.[q.id])
  );

  const savedAnswers: SavedAnswer[] = db.answers
    .filter((a) => a.attemptId === attempt.id)
    .map((a) => {
      const q = byId.get(a.questionId);
      const displayAnswer = q
        ? mapCanonicalOptionToDisplay(attempt, q, a.answerText || '')
        : a.answerText || '';
      return {
        questionId: a.questionId,
        answerText: displayAnswer,
        markedForReview: Boolean(a.markedForReview),
        savedAt: a.savedAt,
        ...(a.clientVersion !== undefined ? { clientVersion: a.clientVersion } : {}),
      };
    });

  return { questions, savedAnswers };
}

export function computeRawTotal(questions: AdminQuestion[]): number {
  return Number(questions.reduce((acc, q) => acc + (Number(q.marks) || 0), 0).toFixed(2));
}

export const DEFAULT_C_STARTER_TEMPLATE = `#include <stdio.h>

int main() {
    // Write your C program here

    return 0;
}`;

function normalizeCodeSnippet(code: string): string {
  return (code || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
}

/**
 * Authoritative answer completeness validation shared across backend submission,
 * certificate gating, and admin monitoring.
 */
export function isAnswerValid(question: AdminQuestion, rawAnswer: string | undefined): boolean {
  const answer = typeof rawAnswer === 'string' ? rawAnswer.trim() : '';
  if (!answer) return false;

  if (question.type === 'mcq') {
    return ['A', 'B', 'C', 'D'].includes(answer.toUpperCase());
  }

  if (question.type === 'predict_output') {
    if (question.options && question.options.length > 0) {
      return ['A', 'B', 'C', 'D'].includes(answer.toUpperCase());
    }
    return answer.length > 0;
  }

  if (question.type === 'programming') {
    const normAnswer = normalizeCodeSnippet(answer);
    const normStarter = normalizeCodeSnippet(question.starterCode || DEFAULT_C_STARTER_TEMPLATE);
    if (!normAnswer) return false;
    // Do not count the completely untouched default template as an answered C program
    if (normAnswer === normStarter) return false;
    return true;
  }

  return answer.length > 0;
}

export function getUnansweredQuestions(
  questions: AdminQuestion[],
  answersMap: Map<string, string>
): UnansweredQuestionInfo[] {
  const missing: UnansweredQuestionInfo[] = [];
  for (const q of questions) {
    if (!isAnswerValid(q, answersMap.get(q.id))) {
      missing.push({
        id: q.id,
        questionNumber: q.questionNumber,
        section: q.section,
        title: q.title,
        type: q.type,
      });
    }
  }
  return missing;
}

export function recordAuditLog(
  db: DatabaseSchema,
  adminUsername: string,
  action: string,
  targetType: string,
  targetId: string,
  details: string
): void {
  db.auditLogs.unshift({
    id: crypto.randomUUID(),
    adminUsername,
    action,
    targetType,
    targetId,
    details,
    createdAt: new Date().toISOString(),
  });
  if (db.auditLogs.length > 2000) {
    db.auditLogs.length = 2000;
  }
}

export function generateStudentCode(db: DatabaseSchema): string {
  db.studentCounter += 1;
  const year = new Date().getFullYear();
  return `CC-${year}-${String(db.studentCounter).padStart(4, '0')}`;
}

export const OFFICIAL_DEPARTMENT = 'Artificial Intelligence and Data Science';
export const OFFICIAL_COURSE_NAME = '5-Day Industry Readiness Course';
export const OFFICIAL_EVENT_SHORT_TITLE = 'CodeCraft C: From Syntax to Solutions';
export const OFFICIAL_CERTIFICATE_DATE_RANGE = '16–23 December 2026';

export function generateCertificateCode(type: CertificateType = 'PARTICIPATION'): string {
  const randomPart = crypto.randomBytes(4).toString('hex').toUpperCase();
  const year = String(new Date().getFullYear()).slice(-2);
  const prefix = type === 'ACHIEVEMENT' ? 'A' : 'P';
  return `JIT-CC${year}-${prefix}-${randomPart}`;
}

export function buildCertificatePdfRef(registerNumber: string, certificateCode: string, type: CertificateType): string {
  const slug = type === 'ACHIEVEMENT' ? 'Achievement' : 'Participation';
  return `generated-pdf://CodeCraftC_${slug}_${registerNumber}_${certificateCode}.pdf`;
}

export function buildLeaderboard(db: DatabaseSchema): LeaderboardEntry[] {
  const sorted = [...db.results].sort((a, b) => {
    if (b.finalScoreUnrounded !== a.finalScoreUnrounded) {
      return b.finalScoreUnrounded - a.finalScoreUnrounded;
    }
    return new Date(a.submittedAt).getTime() - new Date(b.submittedAt).getTime();
  });
  return sorted.map((r, idx) => ({
    rank: idx + 1,
    studentName: r.studentName,
    registerNumber: r.registerNumber,
    department: r.department,
    finalScore: r.finalScore,
    submittedAt: r.submittedAt,
  }));
}

export function buildAnalytics(db: DatabaseSchema): AnalyticsSummary {
  const activeStudents = db.students.filter((s) => s.accountStatus !== 'archived');
  const totalRegistered = activeStudents.length;
  const submittedAttempts = db.attempts.filter((a) => a.status === 'submitted' || a.status === 'auto_submitted');
  const activeAttempts = db.attempts.filter((a) => a.status === 'in_progress').length;
  const disqualifiedAttempts = db.attempts.filter((a) => a.status === 'disqualified').length;
  const completedStudentIds = new Set(submittedAttempts.map((a) => a.studentId));
  const startedStudentIds = new Set(db.attempts.map((a) => a.studentId));

  const results = db.results;
  const passCount = results.filter((r) => r.passed).length;
  const failCount = results.length - passCount;
  const passPercentage = results.length > 0 ? Number(((passCount / results.length) * 100).toFixed(2)) : 0;
  const averageFinalScore =
    results.length > 0
      ? Number((results.reduce((s, r) => s + r.finalScoreUnrounded, 0) / results.length).toFixed(2))
      : 0;
  const highestFinalScore =
    results.length > 0 ? Number(Math.max(...results.map((r) => r.finalScoreUnrounded)).toFixed(2)) : 0;

  const buckets = [
    { range: '0–19', min: 0, max: 20 },
    { range: '20–39', min: 20, max: 40 },
    { range: '40–49', min: 40, max: 50 },
    { range: '50–69', min: 50, max: 70 },
    { range: '70–84', min: 70, max: 85 },
    { range: '85–100', min: 85, max: 101 },
  ];
  const scoreDistribution = buckets.map((b) => ({
    range: b.range,
    count: results.filter((r) => r.finalScoreUnrounded >= b.min && r.finalScoreUnrounded < b.max).length,
  }));

  const maxSec = (sec: 'A' | 'B' | 'C') =>
    db.questions.filter((q) => q.section === sec && q.published).reduce((s, q) => s + q.marks, 0) || 1;
  const avgSec = (fn: (r: ResultRecord) => number) =>
    results.length > 0 ? Number((results.reduce((s, r) => s + fn(r), 0) / results.length).toFixed(2)) : 0;

  const maxA = maxSec('A');
  const maxB = maxSec('B');
  const maxC = maxSec('C');
  const avgA = avgSec((r) => r.sectionAMarks);
  const avgB = avgSec((r) => r.sectionBMarks);
  const avgC = avgSec((r) => r.sectionCMarks);

  const sectionPerformance = [
    { section: 'Sec A (MCQ)', average: avgA, maxMarks: maxA, percentage: Number(((avgA / maxA) * 100).toFixed(1)) },
    { section: 'Sec B (Coding)', average: avgB, maxMarks: maxB, percentage: Number(((avgB / maxB) * 100).toFixed(1)) },
    { section: 'Sec C (Output)', average: avgC, maxMarks: maxC, percentage: Number(((avgC / maxC) * 100).toFixed(1)) },
  ];

  const deptMap = new Map<string, { registered: number; submitted: number; scores: number[] }>();
  for (const s of activeStudents) {
    const entry = deptMap.get(s.department) || { registered: 0, submitted: 0, scores: [] };
    entry.registered += 1;
    if (completedStudentIds.has(s.id)) entry.submitted += 1;
    deptMap.set(s.department, entry);
  }
  for (const r of results) {
    const entry = deptMap.get(r.department) || { registered: 0, submitted: 0, scores: [] };
    entry.scores.push(r.finalScoreUnrounded);
    deptMap.set(r.department, entry);
  }
  const departmentStats = Array.from(deptMap.entries()).map(([department, d]) => ({
    department,
    registered: d.registered,
    submitted: d.submitted,
    avgScore: d.scores.length > 0 ? Number((d.scores.reduce((a, b) => a + b, 0) / d.scores.length).toFixed(2)) : 0,
  }));

  return {
    totalRegistered,
    totalAttempts: db.attempts.length,
    activeAttempts,
    completedAttempts: submittedAttempts.length,
    disqualifiedAttempts,
    pendingStudents: activeStudents.filter((s) => !startedStudentIds.has(s.id)).length,
    passCount,
    failCount,
    passPercentage,
    averageFinalScore,
    highestFinalScore,
    totalCertificates: db.certificates.length,
    scoreDistribution,
    sectionPerformance,
    passFailData: [
      { name: 'Passed', value: passCount },
      { name: 'Not Passed', value: failCount },
    ],
    departmentStats,
  };
}
