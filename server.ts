import 'dotenv/config';
import crypto from 'crypto';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  AdminQuestion,
  CertificateEligibilityRow,
  CertificateRecord,
  CertificateType,
  PublicSiteConfig,
  ViolationRecord,
  ViolationType,
} from './src/types.ts';
import {
  buildAnalytics,
  buildAttemptQuestionsAndAnswers,
  buildCertificatePdfRef,
  buildLeaderboard,
  computeRawTotal,
  createAttemptRandomization,
  createBackupSnapshot,
  generateCertificateCode,
  generateStudentCode,
  getDatabaseHealth,
  isAnswerValid,
  mapDisplayOptionToCanonical,
  mutateDb,
  OFFICIAL_CERTIFICATE_DATE_RANGE,
  OFFICIAL_COURSE_NAME,
  OFFICIAL_DEPARTMENT,
  OFFICIAL_EVENT_SHORT_TITLE,
  readDb,
  recordAuditLog,
  toPublicAttempt,
  toPublicStudent,
} from './server/db.ts';
import {
  buildCertificateDownloadFilename,
  buildContentDispositionHeader,
  CertificateAssetError,
  CertificateValidationError,
  generateCertificatePdfBuffer,
} from './server/certificateGenerator.ts';
import {
  AlreadySubmittedError,
  DisqualifiedError,
  finalizeAndEvaluateAttempt,
  IncompleteSubmissionError,
  reevaluateAttempt,
} from './server/evaluator.ts';
import { evaluateTestCases, executeCWithJudge0, isJudge0Configured } from './server/judge0.ts';
import {
  checkRateLimit,
  clearRateLimit,
  hashPasswordAsync,
  revokeToken,
  safeImageDataUrl,
  signToken,
  timingSafeCompare,
  TokenPayload,
  verifyPasswordAsync,
  verifyToken,
} from './server/security.ts';

interface AuthRequest extends Request {
  auth?: TokenPayload;
}

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Express 4 does not catch rejected promises from async handlers automatically.
// Wrapping async routes ensures errors return JSON instead of hanging requests.
function asyncHandler(
  fn: (req: AuthRequest, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function logServerEvent(level: 'info' | 'warn' | 'error', event: string, meta?: Record<string, unknown>): void {
  const payload = {
    ts: new Date().toISOString(),
    level,
    event,
    ...(meta || {}),
  };
  if (level === 'error') console.error(JSON.stringify(payload));
  else if (level === 'warn') console.warn(JSON.stringify(payload));
  else console.log(JSON.stringify(payload));
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string') return fwd.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

function requireAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Authentication required. Please sign in again.' });
    return;
  }
  req.auth = payload;
  next();
}

function requireStudent(req: AuthRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (req.auth?.role !== 'student') {
      res.status(403).json({ error: 'Student access required.' });
      return;
    }
    const db = readDb();
    const student = db.students.find((s) => s.id === req.auth?.sub);
    if (!student || student.accountStatus !== 'active') {
      res.status(403).json({ error: 'Your student account is inactive or archived. Contact an administrator.' });
      return;
    }
    next();
  });
}

function requireAdmin(req: AuthRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (req.auth?.role !== 'admin') {
      res.status(403).json({ error: 'Administrator privileges required.' });
      return;
    }
    next();
  });
}

function hasEnvAdmin(): boolean {
  return Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim().length > 0);
}

function recordCompilerError(
  attemptId: string,
  student: { id: string; fullName: string; registerNumber: string },
  provider: string,
  status: string,
  message: string
): void {
  const safeMsg = String(message || 'Compiler service unavailable').slice(0, 500);
  mutateDb((db) => {
    db.compilerLogs.unshift({
      id: crypto.randomUUID(),
      attemptId,
      studentId: student.id,
      studentName: student.fullName,
      registerNumber: student.registerNumber,
      provider: String(provider || 'Remote GCC').slice(0, 80),
      status: String(status || 'Error').slice(0, 80),
      message: safeMsg,
      createdAt: new Date().toISOString(),
    });
    if (db.compilerLogs.length > 1000) db.compilerLogs.length = 1000;
  });
}

const DISQUALIFICATION_MESSAGE =
  'Your examination has been disqualified because a tab switch or examination-window departure was detected.';

const VALID_VIOLATION_TYPES: ViolationType[] = [
  'tab_switch',
  'visibility_hidden',
  'window_blur',
  'fullscreen_exit',
  'page_leave',
];

function formatViolationLabel(type: ViolationType): string {
  switch (type) {
    case 'tab_switch':
      return 'Tab Switch Detected';
    case 'visibility_hidden':
      return 'Browser Window Hidden / Minimized';
    case 'window_blur':
      return 'Examination Window Lost Focus';
    case 'fullscreen_exit':
      return 'Exited Fullscreen Mode';
    case 'page_leave':
      return 'Left Examination Page';
    default:
      return 'Tab Switch / Window Departure';
  }
}

function recordDisqualification(params: {
  attemptId: string;
  studentId: string;
  violationType: ViolationType;
  eventTimestamp?: string;
  eventKey?: string;
  metadata?: string;
}): {
  disqualified: boolean;
  alreadyDisqualified: boolean;
  violation: ViolationRecord | null;
  reason?: string;
} {
  const { attemptId, studentId, violationType, metadata = '' } = params;
  const safeMeta = String(metadata || '').slice(0, 240);
  const rawTs = params.eventTimestamp ? new Date(params.eventTimestamp) : new Date();
  const eventTimestamp = Number.isNaN(rawTs.getTime()) ? new Date().toISOString() : rawTs.toISOString();
  const now = new Date().toISOString();
  const eventKey = String(params.eventKey || `${attemptId}:${violationType}:${eventTimestamp.slice(0, 19)}`).slice(0, 120);

  return mutateDb((db) => {
    const attempt = db.attempts.find((a) => a.id === attemptId && a.studentId === studentId);
    if (!attempt) {
      return { disqualified: false, alreadyDisqualified: false, violation: null, reason: 'Attempt not found.' };
    }
    const student = db.students.find((s) => s.id === studentId);
    if (!student) {
      return { disqualified: false, alreadyDisqualified: false, violation: null, reason: 'Student not found.' };
    }

    // Do not overwrite already finalized/submitted attempts
    if (
      attempt.status === 'submitted' ||
      attempt.status === 'auto_submitted' ||
      attempt.status === 'incomplete_expired'
    ) {
      return {
        disqualified: false,
        alreadyDisqualified: false,
        violation: null,
        reason: 'Attempt already finalized.',
      };
    }

    // Deduplicate identical eventKey or return existing active disqualification record
    const existingByKey = db.violations.find((v) => v.eventKey === eventKey && v.attemptId === attemptId);
    if (existingByKey) {
      return {
        disqualified: attempt.status === 'disqualified',
        alreadyDisqualified: true,
        violation: existingByKey,
      };
    }

    if (attempt.status === 'disqualified') {
      const latestViolation = db.violations.find((v) => v.attemptId === attemptId) || null;
      return {
        disqualified: true,
        alreadyDisqualified: true,
        violation: latestViolation,
      };
    }

    // Calculate valid answered count at time of violation for faculty review
    const publishedQuestions = db.questions.filter((q) => q.published);
    const ansMap = new Map<string, string>();
    for (const ans of db.answers) {
      if (ans.attemptId === attemptId) ansMap.set(ans.questionId, ans.answerText || '');
    }
    const answeredCountAtViolation = publishedQuestions.filter((q) => isAnswerValid(q, ansMap.get(q.id))).length;

    // Immediately and permanently lock the attempt on the server
    attempt.status = 'disqualified';
    attempt.disqualifiedAt = now;
    attempt.disqualificationType = violationType;
    attempt.disqualificationReason = DISQUALIFICATION_MESSAGE;
    if (violationType === 'fullscreen_exit') {
      attempt.fullscreenExitCount += 1;
    } else {
      attempt.tabSwitchCount += 1;
    }
    student.retestAuthorized = false;

    const violation: ViolationRecord = {
      id: crypto.randomUUID(),
      studentId: student.id,
      studentName: student.fullName,
      registerNumber: student.registerNumber,
      department: student.department,
      attemptId,
      violationType,
      eventKey,
      eventTimestamp,
      recordedAt: now,
      metadata: safeMeta || formatViolationLabel(violationType),
      violationStatus: 'confirmed_disqualified',
      examStatus: 'disqualified',
      answeredCountAtViolation,
    };
    db.violations.unshift(violation);
    if (db.violations.length > 5000) db.violations.length = 5000;

    db.activityLogs.unshift({
      id: crypto.randomUUID(),
      attemptId,
      studentId: student.id,
      studentName: student.fullName,
      registerNumber: student.registerNumber,
      eventType: violationType,
      metadata: `DISQUALIFIED: ${safeMeta || formatViolationLabel(violationType)}`,
      createdAt: now,
    });
    if (db.activityLogs.length > 5000) db.activityLogs.length = 5000;

    return {
      disqualified: true,
      alreadyDisqualified: false,
      violation,
    };
  });
}

function buildPublicConfig(): PublicSiteConfig {
  const db = readDb();
  const published = db.questions.filter((q) => q.published);
  return {
    eventTitle: db.settings.eventTitle,
    eventSubtitle: db.settings.eventSubtitle,
    organizerLine: db.settings.organizerLine,
    examDate: db.settings.examDate,
    startTime: db.settings.startTime,
    durationMinutes: db.settings.durationMinutes,
    registrationOpen: db.settings.registrationOpen,
    examActive: db.settings.examActive,
    paperPublished: db.settings.paperPublished,
    leaderboardPublished: db.settings.leaderboardPublished,
    enforceFullscreen: Boolean(db.settings.enforceFullscreen),
    totalQuestions: published.length,
    rawTotalMarks: computeRawTotal(published),
    finalTotalMarks: db.settings.finalTotalMarks,
    approvedQuestionCount: db.settings.approvedQuestionCount || 50,
    approvedTotalMarks: db.settings.approvedTotalMarks || 100,
    passingPercentage: db.settings.passingPercentage,
    instructions: db.settings.instructions,
    jitLogoDataUrl: db.settings.jitLogoDataUrl,
    clubLogoDataUrl: db.settings.clubLogoDataUrl,
    partnerLogoDataUrl: db.settings.partnerLogoDataUrl,
    hodName: db.settings.hodName,
    coordinatorName: db.settings.coordinatorName,
    eventCoordinatorSigUrl: db.settings.eventCoordinatorSigUrl || '',
    facultyCoordinatorsSigUrl: db.settings.facultyCoordinatorsSigUrl || '',
    hodSigUrl: db.settings.hodSigUrl || '',
    compilerConfigured: isJudge0Configured(),
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '6mb' }));

  // Basic security headers (avoiding X-Frame-Options because AI Studio runs inside an iframe)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // ---------------------------------------------------------------------------
  // PUBLIC ROUTES
  // ---------------------------------------------------------------------------
  app.get('/api/health', (_req, res) => {
    const dbHealth = getDatabaseHealth();
    const healthy = dbHealth.ok;
    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      database: {
        ok: dbHealth.ok,
        readable: dbHealth.readable,
        writable: dbHealth.writable,
        lastWriteAt: dbHealth.lastWriteAt,
        backupCount: dbHealth.backupCount,
        counts: dbHealth.counts,
      },
    });
  });

  app.get('/api/public/config', (_req, res) => {
    res.json(buildPublicConfig());
  });

  app.get('/api/public/leaderboard', (_req, res) => {
    const db = readDb();
    if (!db.settings.leaderboardPublished) {
      res.json({ published: false, entries: [], stats: null });
      return;
    }
    const entries = buildLeaderboard(db);
    const highest = entries.length > 0 ? entries[0].finalScore : 0;
    const average =
      entries.length > 0
        ? Number((entries.reduce((s, e) => s + e.finalScore, 0) / entries.length).toFixed(2))
        : 0;
    res.json({
      published: true,
      entries,
      stats: { totalParticipants: entries.length, highestScore: highest, averageScore: average },
    });
  });

  // ---------------------------------------------------------------------------
  // AUTH ROUTES — STUDENT
  // ---------------------------------------------------------------------------
  app.post('/api/auth/student/register', asyncHandler(async (req, res) => {
    const dbRead = readDb();
    if (!dbRead.settings.registrationOpen) {
      res.status(403).json({ error: 'Student registration is currently closed by the administrator.' });
      return;
    }

    const fullName = String(req.body?.fullName || '').trim();
    const registerNumber = String(req.body?.registerNumber || '').trim().toUpperCase();
    const department = String(req.body?.department || '').trim();
    const yearOfStudy = String(req.body?.yearOfStudy || '').trim();
    const section = String(req.body?.section || '').trim().toUpperCase();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!fullName || fullName.length < 2 || fullName.length > 150) {
      res.status(400).json({ error: 'Please enter your full name (2–150 characters).' });
      return;
    }
    if (!/^[A-Z0-9\-/]{4,40}$/.test(registerNumber)) {
      res.status(400).json({ error: 'Please enter a valid register number (letters, digits, hyphen, 4–40 characters).' });
      return;
    }
    if (!department) {
      res.status(400).json({ error: 'Please select your department.' });
      return;
    }
    if (!yearOfStudy) {
      res.status(400).json({ error: 'Please select your year of study.' });
      return;
    }
    if (!section) {
      res.status(400).json({ error: 'Please enter your section.' });
      return;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address or leave it blank.' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Password must be at least 6 characters long.' });
      return;
    }

    const ip = getClientIp(req);
    const limit = checkRateLimit(`reg:${ip}`, 120, 15 * 60 * 1000);
    if (!limit.allowed) {
      res.status(429).json({ error: `Too many registration attempts. Try again in ${limit.retryAfterSec}s.` });
      return;
    }

    const now = new Date().toISOString();
    const passwordHash = await hashPasswordAsync(password);

    const createdResult = mutateDb((db) => {
      if (!db.settings.registrationOpen) {
        return { error: 'Student registration is currently closed by the administrator.', status: 403 as const };
      }
      const duplicate = db.students.find(
        (s) => s.registerNumber.toUpperCase() === registerNumber && s.accountStatus !== 'archived'
      );
      if (duplicate) {
        return { error: `Register number ${registerNumber} is already registered.`, status: 409 as const };
      }
      const studentCode = generateStudentCode(db);
      const record = {
        id: crypto.randomUUID(),
        studentCode,
        fullName,
        registerNumber,
        department,
        yearOfStudy,
        section,
        email,
        passwordHash,
        accountStatus: 'active' as const,
        retestAuthorized: false,
        archivedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      db.students.push(record);
      return { record };
    });

    if (createdResult.error !== undefined || !createdResult.record) {
      res.status(createdResult.status || 400).json({ error: createdResult.error || 'Registration failed.' });
      return;
    }

    const created = createdResult.record;
    const token = signToken({
      sub: created.id,
      role: 'student',
      name: created.fullName,
      identifier: created.registerNumber,
    });

    res.status(201).json({
      role: 'student',
      token,
      user: toPublicStudent(created),
    });
  }));

  app.post('/api/auth/student/login', asyncHandler(async (req, res) => {
    const registerNumber = String(req.body?.registerNumber || '').trim().toUpperCase();
    const password = String(req.body?.password || '');

    if (!registerNumber || !password) {
      res.status(400).json({ error: 'Register number and password are required.' });
      return;
    }

    const key = `slogin:${getClientIp(req)}:${registerNumber}`;
    const limit = checkRateLimit(key, 10, 15 * 60 * 1000);
    if (!limit.allowed) {
      res.status(429).json({ error: `Too many failed login attempts. Try again in ${limit.retryAfterSec}s.` });
      return;
    }

    const db = readDb();
    const student = db.students.find((s) => s.registerNumber.toUpperCase() === registerNumber);
    if (!student || !(await verifyPasswordAsync(password, student.passwordHash))) {
      res.status(401).json({ error: 'Invalid register number or password.' });
      return;
    }
    if (student.accountStatus !== 'active') {
      res.status(403).json({ error: 'This student account has been deactivated or archived. Please contact the organizer.' });
      return;
    }

    clearRateLimit(key);
    const token = signToken({
      sub: student.id,
      role: 'student',
      name: student.fullName,
      identifier: student.registerNumber,
    });

    res.json({
      role: 'student',
      token,
      user: toPublicStudent(student),
    });
  }));

  app.post('/api/auth/student/forgot-password', (req, res) => {
    const registerNumber = String(req.body?.registerNumber || '').trim().toUpperCase();
    if (!registerNumber) {
      res.status(400).json({ error: 'Please provide your register number.' });
      return;
    }
    res.json({
      message:
        'Automated email reset is not configured for this local instance. Please contact the CodeCraft C Faculty Coordinator or Administrator with your register number to reset your password.',
    });
  });

  // ---------------------------------------------------------------------------
  // AUTH ROUTES — ADMIN (First-run claim + ENV override)
  // ---------------------------------------------------------------------------
  app.get('/api/auth/admin/status', (_req, res) => {
    const db = readDb();
    const envConfigured = hasEnvAdmin();
    res.json({
      setupRequired: !envConfigured && db.admins.length === 0,
      envConfigured,
    });
  });

  app.post('/api/auth/admin/setup', asyncHandler(async (req, res) => {
    if (hasEnvAdmin()) {
      res.status(403).json({ error: 'Administrator credentials are already configured via server environment.' });
      return;
    }
    const current = readDb();
    if (current.admins.length > 0) {
      res.status(403).json({ error: 'Initial administrator setup has already been completed.' });
      return;
    }

    const username = String(req.body?.username || '').trim().toLowerCase();
    const fullName = String(req.body?.fullName || 'Competition Administrator').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!username || username.length < 3 || username.length > 80) {
      res.status(400).json({ error: 'Username must be between 3 and 80 characters.' });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Administrator password must be at least 8 characters long.' });
      return;
    }

    const now = new Date().toISOString();
    const passwordHash = await hashPasswordAsync(password);
    const adminResult = mutateDb((db) => {
      if (db.admins.length > 0) {
        return { error: 'ALREADY_CLAIMED' as const };
      }
      const created = {
        id: crypto.randomUUID(),
        username,
        fullName,
        email,
        passwordHash,
        role: 'admin' as const,
        createdAt: now,
        updatedAt: now,
      };
      db.admins.push(created);
      recordAuditLog(db, created.username, 'ADMIN_SETUP', 'admin', created.id, 'Initial administrator account configured.');
      return { created };
    });
    if ('error' in adminResult) {
      res.status(403).json({ error: 'Initial administrator setup has already been completed.' });
      return;
    }
    const admin = adminResult.created;

    const token = signToken({
      sub: admin.id,
      role: 'admin',
      name: admin.fullName,
      identifier: admin.username,
    });

    res.status(201).json({
      role: 'admin',
      token,
      user: { id: admin.id, username: admin.username, fullName: admin.fullName, email: admin.email },
    });
  }));

  app.post('/api/auth/admin/login', asyncHandler(async (req, res) => {
    const username = String(req.body?.username || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!username || !password) {
      res.status(400).json({ error: 'Username and password are required.' });
      return;
    }

    const key = `alogin:${getClientIp(req)}:${username}`;
    const limit = checkRateLimit(key, 6, 15 * 60 * 1000);
    if (!limit.allowed) {
      res.status(429).json({ error: `Too many failed administrator login attempts. Try again in ${limit.retryAfterSec}s.` });
      return;
    }

    // ENV override takes precedence if configured
    if (hasEnvAdmin()) {
      const envUser = String(process.env.ADMIN_USERNAME || 'admin').trim().toLowerCase();
      const envPass = String(process.env.ADMIN_PASSWORD || '');
      if (timingSafeCompare(username, envUser) && timingSafeCompare(password, envPass)) {
        clearRateLimit(key);
        const token = signToken({
          sub: 'env-admin',
          role: 'admin',
          name: 'Competition Administrator',
          identifier: envUser,
        });
        res.json({
          role: 'admin',
          token,
          user: { id: 'env-admin', username: envUser, fullName: 'Competition Administrator', email: envUser },
        });
        return;
      }
      res.status(401).json({ error: 'Invalid administrator credentials.' });
      return;
    }

    const db = readDb();
    const admin = db.admins.find((a) => a.username === username || (a.email && a.email === username));
    if (!admin || !(await verifyPasswordAsync(password, admin.passwordHash))) {
      res.status(401).json({ error: 'Invalid administrator credentials.' });
      return;
    }

    clearRateLimit(key);
    const token = signToken({
      sub: admin.id,
      role: 'admin',
      name: admin.fullName,
      identifier: admin.username,
    });

    res.json({
      role: 'admin',
      token,
      user: { id: admin.id, username: admin.username, fullName: admin.fullName, email: admin.email },
    });
  }));

  app.post('/api/auth/logout', requireAuth, (req: AuthRequest, res) => {
    if (req.auth) {
      revokeToken(req.auth.jti, req.auth.exp);
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthRequest, res) => {
    const db = readDb();
    if (req.auth?.role === 'admin') {
      const admin = db.admins.find((a) => a.id === req.auth?.sub);
      res.json({
        role: 'admin',
        user: admin
          ? { id: admin.id, username: admin.username, fullName: admin.fullName, email: admin.email }
          : { id: 'env-admin', username: req.auth.identifier, fullName: req.auth.name, email: req.auth.identifier },
      });
      return;
    }
    const student = db.students.find((s) => s.id === req.auth?.sub);
    if (!student) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }
    res.json({ role: 'student', user: toPublicStudent(student) });
  });

  // ---------------------------------------------------------------------------
  // STUDENT DASHBOARD & EXAM ROUTES
  // ---------------------------------------------------------------------------
  app.get('/api/student/dashboard', requireStudent, (req: AuthRequest, res) => {
    const db = readDb();
    const studentId = req.auth!.sub;
    const student = db.students.find((s) => s.id === studentId)!;
    const attempts = db.attempts
      .filter((a) => a.studentId === studentId)
      .sort((a, b) => b.attemptNumber - a.attemptNumber);
    const latestAttempt = attempts[0] || null;
    const result = latestAttempt ? db.results.find((r) => r.attemptId === latestAttempt.id) || null : null;
    const certificates: CertificateRecord[] =
      latestAttempt &&
      latestAttempt.status !== 'disqualified' &&
      (latestAttempt.status === 'submitted' || latestAttempt.status === 'auto_submitted')
        ? db.certificates
            .filter((c) => c.attemptId === latestAttempt.id)
            .map((c) => ({
              ...c,
              certificateType: (c.certificateType || 'PARTICIPATION') as CertificateType,
              department: OFFICIAL_DEPARTMENT,
              courseName: c.courseName || OFFICIAL_COURSE_NAME,
              eventTitle: OFFICIAL_EVENT_SHORT_TITLE,
              competitionDate: OFFICIAL_CERTIFICATE_DATE_RANGE,
              studentName: student.fullName || c.studentName,
              yearOfStudy: student.yearOfStudy || c.yearOfStudy,
            }))
            .sort((a, b) => (a.certificateType === 'PARTICIPATION' ? -1 : b.certificateType === 'PARTICIPATION' ? 1 : 0))
        : [];
    const certificate =
      certificates.find((c) => c.certificateType === 'PARTICIPATION') || null;
    const violation =
      latestAttempt && latestAttempt.status === 'disqualified'
        ? db.violations.find((v) => v.attemptId === latestAttempt.id) || null
        : null;

    const canStart =
      db.settings.examActive &&
      db.settings.paperPublished &&
      (!latestAttempt || latestAttempt.status === 'in_progress' || student.retestAuthorized);

    res.json({
      student: toPublicStudent(student),
      config: buildPublicConfig(),
      latestAttempt: latestAttempt ? toPublicAttempt(latestAttempt) : null,
      result,
      certificate,
      certificates,
      violation,
      canStart,
    });
  });

  function sendCertificatePdfResponse(
    res: Response,
    cert: CertificateRecord,
    settings: ReturnType<typeof readDb>['settings']
  ): void {
    try {
      const pdfBuffer = generateCertificatePdfBuffer(cert, settings);
      const filename = buildCertificateDownloadFilename(cert);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', buildContentDispositionHeader(filename));
      res.setHeader('Content-Length', String(pdfBuffer.length));
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.end(pdfBuffer);
    } catch (err) {
      if (err instanceof CertificateAssetError) {
        console.error('[Certificate PDF Asset Error]', err.message);
        res.status(500).json({ error: err.message });
        return;
      }
      if (err instanceof CertificateValidationError) {
        console.error('[Certificate PDF Validation Error]', err.message);
        res.status(400).json({ error: err.message });
        return;
      }
      console.error('[Certificate PDF Generation Error]', err);
      res.status(500).json({ error: 'Unable to generate certificate PDF right now. Please try again.' });
    }
  }

  // Authenticated student certificate PDF download (server-authoritative eligibility & ownership check)
  app.get('/api/student/certificates/:id/pdf', requireStudent, (req: AuthRequest, res) => {
    const db = readDb();
    const certId = String(req.params.id || '').trim();
    if (!certId) {
      res.status(400).json({ error: 'Invalid certificate ID.' });
      return;
    }

    const stored = db.certificates.find((c) => c.id === certId);
    if (!stored) {
      res.status(404).json({ error: 'Certificate record not found.' });
      return;
    }
    if (stored.studentId !== req.auth!.sub) {
      res.status(403).json({ error: 'You are not authorized to download another student\'s certificate.' });
      return;
    }
    if (stored.status === 'revoked') {
      res.status(403).json({ error: 'This certificate has been revoked and cannot be downloaded.' });
      return;
    }

    const student = db.students.find((s) => s.id === stored.studentId);
    if (!student || !student.fullName?.trim()) {
      res.status(404).json({ error: 'Student registration information is missing for this certificate.' });
      return;
    }

    const attempt = db.attempts.find((a) => a.id === stored.attemptId && a.studentId === student.id);
    if (!attempt) {
      res.status(404).json({ error: 'Examination attempt record not found for this certificate.' });
      return;
    }
    if (attempt.status === 'disqualified') {
      res.status(403).json({ error: 'Certificates are not available for disqualified attempts.' });
      return;
    }
    if (attempt.status !== 'submitted' && attempt.status !== 'auto_submitted') {
      res.status(403).json({ error: 'Certificate is only available after completing and submitting the examination.' });
      return;
    }

    const certType: CertificateType = (stored.certificateType || 'PARTICIPATION') as CertificateType;
    const result = db.results.find((r) => r.attemptId === attempt.id) || null;

    if (certType === 'ACHIEVEMENT') {
      if (!result) {
        res.status(404).json({ error: 'Examination result is unavailable for this Achievement certificate.' });
        return;
      }
      if (result.finalScoreUnrounded < 50) {
        res.status(403).json({ error: 'Student is not eligible for an Achievement certificate (requires 50% or above).' });
        return;
      }
    }

    const verifiedCert: CertificateRecord = {
      ...stored,
      certificateType: certType,
      studentName: student.fullName.trim(),
      registerNumber: student.registerNumber,
      department: OFFICIAL_DEPARTMENT,
      yearOfStudy: student.yearOfStudy || stored.yearOfStudy,
      courseName: stored.courseName || OFFICIAL_COURSE_NAME,
      eventTitle: OFFICIAL_EVENT_SHORT_TITLE,
      competitionDate: OFFICIAL_CERTIFICATE_DATE_RANGE,
      ...(certType === 'ACHIEVEMENT' && result
        ? { marksObtained: result.finalScore, percentage: result.finalScore, resultLabel: 'PASS' as const }
        : { marksObtained: undefined, percentage: undefined, resultLabel: undefined }),
    };

    sendCertificatePdfResponse(res, verifiedCert, db.settings);
  });

  app.post('/api/exam/start', requireStudent, asyncHandler(async (req: AuthRequest, res) => {
    const studentId = req.auth!.sub;
    const now = new Date();

    // Atomic check-and-create inside mutateDb prevents duplicate concurrent sessions for the same student.
    // Randomization (questionOrder + optionOrderMap) is generated ONCE when a new attempt is created and
    // reused deterministically on every refresh, reconnect, or resume.
    const startOutcome = mutateDb((db) => {
      const student = db.students.find((s) => s.id === studentId);
      if (!student || student.accountStatus !== 'active') {
        return { kind: 'error' as const, status: 403, error: 'Your student account is inactive or archived.' };
      }
      if (!db.settings.examActive) {
        return { kind: 'error' as const, status: 403, error: 'The examination is currently not active.' };
      }
      if (!db.settings.paperPublished) {
        return { kind: 'error' as const, status: 403, error: 'The question paper has not been published yet.' };
      }

      const attempts = db.attempts
        .filter((a) => a.studentId === studentId)
        .sort((a, b) => b.attemptNumber - a.attemptNumber);
      const latest = attempts[0];

      if (latest && latest.status === 'in_progress') {
        if (new Date(latest.expiresAt).getTime() <= now.getTime()) {
          return { kind: 'expired' as const, attemptId: latest.id };
        }
        return { kind: 'resumed' as const, attempt: latest, ...buildAttemptQuestionsAndAnswers(db, latest) };
      }

      if (latest && latest.status === 'disqualified' && !student.retestAuthorized) {
        const violation = db.violations.find((v) => v.attemptId === latest.id) || null;
        return {
          kind: 'disqualified' as const,
          error: latest.disqualificationReason || DISQUALIFICATION_MESSAGE,
          violation,
        };
      }

      if (latest && latest.status !== 'in_progress' && !student.retestAuthorized) {
        return {
          kind: 'error' as const,
          status: 403,
          error: 'You have already completed your examination attempt. Contact an administrator for retest authorization.',
        };
      }

      const publishedQuestions = db.questions.filter((q) => q.published);
      if (publishedQuestions.length === 0) {
        return { kind: 'error' as const, status: 503, error: 'No published questions are currently available.' };
      }

      const durationMs = Math.max(5, db.settings.durationMinutes || 90) * 60 * 1000;
      const expiresAt = new Date(now.getTime() + durationMs);
      const randomization = createAttemptRandomization(publishedQuestions);

      const attempt = {
        id: crypto.randomUUID(),
        studentId,
        attemptNumber: (latest?.attemptNumber || 0) + 1,
        status: 'in_progress' as const,
        startedAt: now.toISOString(),
        expiresAt: expiresAt.toISOString(),
        submittedAt: null,
        tabSwitchCount: 0,
        fullscreenExitCount: 0,
        questionOrder: randomization.questionOrder,
        optionOrderMap: randomization.optionOrderMap,
        randomizedAt: randomization.randomizedAt,
      };
      db.attempts.push(attempt);
      student.retestAuthorized = false;

      return { kind: 'created' as const, attempt, ...buildAttemptQuestionsAndAnswers(db, attempt) };
    });

    if (startOutcome.kind === 'error') {
      res.status(startOutcome.status).json({ error: startOutcome.error });
      return;
    }

    if (startOutcome.kind === 'disqualified') {
      res.status(403).json({
        error: startOutcome.error,
        disqualified: true,
        violation: startOutcome.violation,
      });
      return;
    }

    if (startOutcome.kind === 'expired') {
      const finalized = await finalizeAndEvaluateAttempt(startOutcome.attemptId, 'auto_submitted', {
        allowIncompleteOnExpiry: true,
      });
      res.status(409).json({
        error:
          finalized.status === 'incomplete_expired'
            ? 'Your examination time expired with unanswered compulsory questions. Your attempted answers were recorded for review, and no participation certificate was issued.'
            : 'Your examination time expired and your saved answers have been automatically submitted.',
        autoSubmitted: true,
        ...finalized,
      });
      return;
    }

    res.status(startOutcome.kind === 'created' ? 201 : 200).json({
      attempt: toPublicAttempt(startOutcome.attempt),
      serverNow: now.toISOString(),
      questions: startOutcome.questions,
      savedAnswers: startOutcome.savedAnswers,
      resumed: startOutcome.kind === 'resumed',
    });
  }));

  app.post('/api/exam/save-answer', requireStudent, asyncHandler(async (req: AuthRequest, res) => {
    const attemptId = String(req.body?.attemptId || '');
    const questionId = String(req.body?.questionId || '');
    const answerText = typeof req.body?.answerText === 'string' ? req.body.answerText.slice(0, 30000) : '';
    const markedForReview = Boolean(req.body?.markedForReview);
    const rawVersion = req.body?.clientVersion;
    const clientVersion =
      typeof rawVersion === 'number' && Number.isFinite(rawVersion) && rawVersion >= 0 ? Math.floor(rawVersion) : undefined;

    const dbRead = readDb();
    const attempt = dbRead.attempts.find((a) => a.id === attemptId && a.studentId === req.auth!.sub);
    if (!attempt) {
      res.status(404).json({ error: 'Examination attempt not found.' });
      return;
    }
    if (attempt.status === 'disqualified') {
      const violation = dbRead.violations.find((v) => v.attemptId === attempt.id) || null;
      res.status(403).json({
        error: attempt.disqualificationReason || DISQUALIFICATION_MESSAGE,
        disqualified: true,
        violation,
      });
      return;
    }
    if (attempt.status !== 'in_progress') {
      res.status(409).json({ error: 'Examination has already been submitted and cannot be modified.' });
      return;
    }
    if (new Date(attempt.expiresAt).getTime() <= Date.now()) {
      const finalized = await finalizeAndEvaluateAttempt(attempt.id, 'auto_submitted', {
        allowIncompleteOnExpiry: true,
      });
      res.status(409).json({ error: 'Time expired. Examination auto-submitted.', autoSubmitted: true, ...finalized });
      return;
    }
    const question = dbRead.questions.find((q) => q.id === questionId && q.published);
    if (!question) {
      res.status(404).json({ error: 'Published question not found.' });
      return;
    }

    // Map student-facing shuffled option letter (A–D) back to canonical original option key before saving.
    let canonicalAnswer = answerText;
    if (
      answerText.trim() !== '' &&
      (question.type === 'mcq' || (question.type === 'predict_output' && question.options && question.options.length > 0))
    ) {
      const displayChoice = answerText.trim().toUpperCase();
      if (!['A', 'B', 'C', 'D'].includes(displayChoice)) {
        res.status(400).json({ error: 'Invalid option selection. Expected A, B, C, or D.' });
        return;
      }
      canonicalAnswer = mapDisplayOptionToCanonical(attempt, question, displayChoice);
    }

    const now = new Date().toISOString();
    const outcome = mutateDb((db) => {
      const existing = db.answers.find((a) => a.attemptId === attemptId && a.questionId === questionId);
      if (
        existing &&
        clientVersion !== undefined &&
        typeof existing.clientVersion === 'number' &&
        clientVersion < existing.clientVersion
      ) {
        return { ignoredStale: true, savedAt: existing.savedAt, clientVersion: existing.clientVersion };
      }
      if (existing) {
        existing.answerText = canonicalAnswer;
        existing.markedForReview = markedForReview;
        existing.savedAt = now;
        if (clientVersion !== undefined) existing.clientVersion = clientVersion;
      } else {
        db.answers.push({
          attemptId,
          questionId,
          answerText: canonicalAnswer,
          markedForReview,
          savedAt: now,
          ...(clientVersion !== undefined ? { clientVersion } : {}),
        });
      }
      return { ignoredStale: false, savedAt: now, clientVersion };
    });

    res.json({ ok: true, ...outcome });
  }));

  app.post('/api/exam/violation', requireStudent, (req: AuthRequest, res) => {
    const attemptId = String(req.body?.attemptId || '');
    const rawType = String(req.body?.violationType || 'tab_switch').trim() as ViolationType;
    const violationType: ViolationType = VALID_VIOLATION_TYPES.includes(rawType) ? rawType : 'tab_switch';
    const eventTimestamp = typeof req.body?.eventTimestamp === 'string' ? req.body.eventTimestamp : undefined;
    const eventKey = typeof req.body?.eventKey === 'string' ? req.body.eventKey : undefined;
    const metadata = String(req.body?.metadata || '').slice(0, 240);

    const dbRead = readDb();
    const attempt = dbRead.attempts.find((a) => a.id === attemptId && a.studentId === req.auth!.sub);
    if (!attempt) {
      res.status(404).json({ error: 'Examination attempt not found.' });
      return;
    }

    // If fullscreen exit is reported while fullscreen enforcement is disabled, log only without disqualifying
    if (violationType === 'fullscreen_exit' && !dbRead.settings.enforceFullscreen) {
      mutateDb((db) => {
        const target = db.attempts.find((a) => a.id === attemptId);
        if (target && target.status === 'in_progress') target.fullscreenExitCount += 1;
      });
      res.json({ disqualified: false, enforced: false, examStatus: attempt.status });
      return;
    }

    const outcome = recordDisqualification({
      attemptId,
      studentId: req.auth!.sub,
      violationType,
      eventTimestamp,
      eventKey,
      metadata,
    });

    res.json({
      disqualified: outcome.disqualified,
      alreadyDisqualified: outcome.alreadyDisqualified,
      violation: outcome.violation,
      examStatus: outcome.disqualified ? 'disqualified' : attempt.status,
      message: outcome.disqualified ? DISQUALIFICATION_MESSAGE : outcome.reason,
    });
  });

  app.post('/api/exam/activity', requireStudent, (req: AuthRequest, res) => {
    const attemptId = String(req.body?.attemptId || '');
    const eventType = String(req.body?.eventType || '').trim();
    const metadata = String(req.body?.metadata || '').slice(0, 200);

    if (!['tab_switch', 'fullscreen_exit', 'window_blur', 'reconnect'].includes(eventType)) {
      res.status(400).json({ error: 'Invalid activity event type.' });
      return;
    }

    const dbRead = readDb();
    const attempt = dbRead.attempts.find((a) => a.id === attemptId && a.studentId === req.auth!.sub);
    if (!attempt) {
      res.status(404).json({ ok: false });
      return;
    }
    if (attempt.status === 'disqualified') {
      const violation = dbRead.violations.find((v) => v.attemptId === attempt.id) || null;
      res.status(403).json({
        ok: false,
        disqualified: true,
        violation,
        error: attempt.disqualificationReason || DISQUALIFICATION_MESSAGE,
      });
      return;
    }
    if (attempt.status !== 'in_progress') {
      res.status(200).json({ ok: false });
      return;
    }

    // Enforce zero-tolerance disqualification even through the legacy activity endpoint
    if (
      eventType === 'tab_switch' ||
      (eventType === 'fullscreen_exit' && dbRead.settings.enforceFullscreen)
    ) {
      const outcome = recordDisqualification({
        attemptId,
        studentId: req.auth!.sub,
        violationType: eventType as ViolationType,
        metadata,
      });
      res.status(200).json({
        ok: true,
        disqualified: outcome.disqualified,
        violation: outcome.violation,
        tabSwitchCount: attempt.tabSwitchCount + 1,
        fullscreenExitCount: attempt.fullscreenExitCount,
      });
      return;
    }

    const student = dbRead.students.find((s) => s.id === req.auth!.sub)!;
    const updatedCounts = mutateDb((db) => {
      const target = db.attempts.find((a) => a.id === attemptId)!;
      if (eventType === 'fullscreen_exit') target.fullscreenExitCount += 1;
      db.activityLogs.unshift({
        id: crypto.randomUUID(),
        attemptId,
        studentId: student.id,
        studentName: student.fullName,
        registerNumber: student.registerNumber,
        eventType,
        metadata,
        createdAt: new Date().toISOString(),
      });
      if (db.activityLogs.length > 5000) db.activityLogs.length = 5000;
      return { tabSwitchCount: target.tabSwitchCount, fullscreenExitCount: target.fullscreenExitCount };
    });

    res.json({ ok: true, disqualified: false, ...updatedCounts });
  });

  app.post('/api/exam/run-code', requireStudent, asyncHandler(async (req: AuthRequest, res) => {
    const attemptId = String(req.body?.attemptId || '');
    const sourceCode = typeof req.body?.sourceCode === 'string' ? req.body.sourceCode : '';
    const stdin = typeof req.body?.stdin === 'string' ? req.body.stdin.slice(0, 10000) : '';

    if (!sourceCode.trim() || sourceCode.length > 30000) {
      res.status(400).json({ error: 'Source code is empty or exceeds the maximum length.' });
      return;
    }

    const db = readDb();
    const attempt = db.attempts.find((a) => a.id === attemptId && a.studentId === req.auth!.sub);
    if (!attempt) {
      res.status(403).json({ error: 'No active examination attempt found.' });
      return;
    }
    if (attempt.status === 'disqualified') {
      const violation = db.violations.find((v) => v.attemptId === attempt.id) || null;
      res.status(403).json({
        error: attempt.disqualificationReason || DISQUALIFICATION_MESSAGE,
        disqualified: true,
        violation,
      });
      return;
    }
    if (attempt.status !== 'in_progress') {
      res.status(403).json({ error: 'No active examination attempt found.' });
      return;
    }
    if (new Date(attempt.expiresAt).getTime() <= Date.now()) {
      res.status(409).json({ error: 'Your examination time has expired.' });
      return;
    }

    const result = await executeCWithJudge0(sourceCode, stdin);
    if (!result.available) {
      const student = db.students.find((s) => s.id === req.auth!.sub);
      if (student) {
        recordCompilerError(
          attemptId,
          student,
          result.provider,
          result.status,
          result.message || result.stderr || 'Compiler unavailable during Run Code'
        );
      }
    }
    res.json(result);
  }));

  app.post('/api/exam/submit-code', requireStudent, asyncHandler(async (req: AuthRequest, res) => {
    const attemptId = String(req.body?.attemptId || '');
    const questionId = String(req.body?.questionId || '');
    const sourceCode = typeof req.body?.sourceCode === 'string' ? req.body.sourceCode : '';
    const rawVersion = req.body?.clientVersion;
    const clientVersion =
      typeof rawVersion === 'number' && Number.isFinite(rawVersion) && rawVersion >= 0 ? Math.floor(rawVersion) : undefined;

    if (!sourceCode.trim() || sourceCode.length > 30000) {
      res.status(400).json({ error: 'Source code is empty or exceeds the maximum length.' });
      return;
    }

    const dbRead = readDb();
    const attempt = dbRead.attempts.find((a) => a.id === attemptId && a.studentId === req.auth!.sub);
    if (!attempt) {
      res.status(403).json({ error: 'No active examination attempt found.' });
      return;
    }
    if (attempt.status === 'disqualified') {
      const violation = dbRead.violations.find((v) => v.attemptId === attempt.id) || null;
      res.status(403).json({
        error: attempt.disqualificationReason || DISQUALIFICATION_MESSAGE,
        disqualified: true,
        violation,
      });
      return;
    }
    if (attempt.status !== 'in_progress') {
      res.status(403).json({ error: 'No active examination attempt found.' });
      return;
    }
    if (new Date(attempt.expiresAt).getTime() <= Date.now()) {
      const finalized = await finalizeAndEvaluateAttempt(attempt.id, 'auto_submitted', {
        allowIncompleteOnExpiry: true,
      });
      res.status(409).json({ error: 'Time expired. Examination auto-submitted.', autoSubmitted: true, ...finalized });
      return;
    }
    const question = dbRead.questions.find((q) => q.id === questionId && q.published && q.type === 'programming');
    if (!question) {
      res.status(404).json({ error: 'Published programming question not found.' });
      return;
    }

    // ALWAYS save non-empty C source code to DB first, regardless of compilation errors or compiler outages
    const now = new Date().toISOString();
    mutateDb((db) => {
      const existing = db.answers.find((a) => a.attemptId === attemptId && a.questionId === questionId);
      if (existing) {
        const isNewer =
          clientVersion === undefined ||
          typeof existing.clientVersion !== 'number' ||
          clientVersion >= existing.clientVersion;
        if (isNewer) {
          existing.answerText = sourceCode;
          existing.savedAt = now;
          if (clientVersion !== undefined) existing.clientVersion = clientVersion;
        }
      } else {
        db.answers.push({
          attemptId,
          questionId,
          answerText: sourceCode,
          markedForReview: false,
          savedAt: now,
          ...(clientVersion !== undefined ? { clientVersion } : {}),
        });
      }
    });

    const evalRes = await evaluateTestCases(sourceCode, question.testCases || []);
    if (evalRes.available) {
      mutateDb((db) => {
        db.codeSubmissions.unshift({
          id: crypto.randomUUID(),
          attemptId,
          questionId,
          sourceCode,
          status: evalRes.status,
          passedTestCases: evalRes.passedCount,
          totalTestCases: evalRes.totalCount,
          marksAwarded: evalRes.marksAwarded,
          compilerOutput: evalRes.compileOutput || evalRes.stderr || '',
          submittedAt: now,
        });
      });
    } else {
      const student = dbRead.students.find((s) => s.id === req.auth!.sub);
      if (student) {
        recordCompilerError(
          attemptId,
          student,
          evalRes.provider || 'Remote GCC',
          evalRes.status,
          evalRes.message || evalRes.stderr || 'Compiler unavailable during Submit Code'
        );
      }
    }

    // Return test-case statuses without revealing hidden inputs or expected outputs!
    // saved: true confirms the student's code is persisted as their answer.
    res.json({
      saved: true,
      savedAt: now,
      available: evalRes.available,
      provider: evalRes.provider,
      status: evalRes.status,
      stdout: '',
      stderr: evalRes.stderr,
      compileOutput: evalRes.compileOutput,
      message: evalRes.message,
      testResults: evalRes.testResults,
      passedCount: evalRes.passedCount,
      totalCount: evalRes.totalCount,
      marksAwarded: evalRes.marksAwarded,
    });
  }));

  function mergePendingAnswersForAttempt(
    studentId: string,
    attemptId: string,
    rawPending: unknown
  ): {
    status: number;
    error?: string;
    disqualified?: boolean;
    violation?: ViolationRecord | null;
    mergedCount?: number;
    skippedStaleCount?: number;
    skippedInvalidCount?: number;
    savedAt?: string;
    totalSavedForAttempt?: number;
    expectedCount?: number;
  } {
    if (!Array.isArray(rawPending)) {
      return { status: 400, error: 'pendingAnswers must be an array.' };
    }
    const items = rawPending.slice(0, 200);
    const dbRead = readDb();
    const attempt = dbRead.attempts.find((a) => a.id === attemptId && a.studentId === studentId);
    if (!attempt) {
      return { status: 404, error: 'Examination attempt not found.' };
    }
    if (attempt.status === 'disqualified') {
      const violation = dbRead.violations.find((v) => v.attemptId === attempt.id) || null;
      return {
        status: 403,
        error: attempt.disqualificationReason || DISQUALIFICATION_MESSAGE,
        disqualified: true,
        violation,
      };
    }
    if (attempt.status !== 'in_progress') {
      return {
        status: 409,
        error: 'This examination attempt is already finalized. Existing completed answers were preserved unchanged.',
      };
    }

    const now = new Date().toISOString();
    const outcome = mutateDb((db) => {
      const targetAttempt = db.attempts.find((a) => a.id === attemptId && a.studentId === studentId);
      if (!targetAttempt || targetAttempt.status !== 'in_progress') {
        return { error: 'ATTEMPT_NOT_OPEN' as const };
      }

      const publishedById = new Map(db.questions.filter((q) => q.published).map((q) => [q.id, q]));
      let mergedCount = 0;
      let skippedStaleCount = 0;
      let skippedInvalidCount = 0;

      for (const entry of items) {
        if (!entry || typeof entry !== 'object') {
          skippedInvalidCount += 1;
          continue;
        }
        const rec = entry as Record<string, unknown>;
        const questionId = typeof rec.questionId === 'string' ? rec.questionId.trim() : '';
        const question = publishedById.get(questionId);
        if (!question) {
          skippedInvalidCount += 1;
          continue;
        }

        const rawAnswer = typeof rec.answerText === 'string' ? rec.answerText.slice(0, 30000) : '';
        const markedForReview = Boolean(rec.markedForReview);
        const rawVersion = rec.clientVersion;
        const clientVersion =
          typeof rawVersion === 'number' && Number.isFinite(rawVersion) && rawVersion >= 0
            ? Math.floor(rawVersion)
            : undefined;

        let canonicalAnswer = rawAnswer;
        if (
          rawAnswer.trim() !== '' &&
          (question.type === 'mcq' ||
            (question.type === 'predict_output' && question.options && question.options.length > 0))
        ) {
          const displayChoice = rawAnswer.trim().toUpperCase();
          if (!['A', 'B', 'C', 'D'].includes(displayChoice)) {
            skippedInvalidCount += 1;
            continue;
          }
          canonicalAnswer = mapDisplayOptionToCanonical(targetAttempt, question, displayChoice);
        }

        const existing = db.answers.find((a) => a.attemptId === attemptId && a.questionId === questionId);
        if (
          existing &&
          clientVersion !== undefined &&
          typeof existing.clientVersion === 'number' &&
          clientVersion < existing.clientVersion
        ) {
          skippedStaleCount += 1;
          continue;
        }

        if (existing) {
          existing.answerText = canonicalAnswer;
          existing.markedForReview = markedForReview;
          existing.savedAt = now;
          if (clientVersion !== undefined) existing.clientVersion = clientVersion;
        } else {
          db.answers.push({
            attemptId,
            questionId,
            answerText: canonicalAnswer,
            markedForReview,
            savedAt: now,
            ...(clientVersion !== undefined ? { clientVersion } : {}),
          });
        }
        mergedCount += 1;
      }

      const publishedQuestions = Array.from(publishedById.values());
      const ansMap = new Map<string, string>();
      for (const ans of db.answers) {
        if (ans.attemptId === attemptId) ansMap.set(ans.questionId, ans.answerText || '');
      }
      const totalSavedForAttempt = publishedQuestions.filter((q) => isAnswerValid(q, ansMap.get(q.id))).length;
      const expectedCount = db.settings.approvedQuestionCount || publishedQuestions.length || 50;

      if (mergedCount > 0) {
        db.activityLogs.unshift({
          id: crypto.randomUUID(),
          attemptId,
          studentId,
          studentName: db.students.find((s) => s.id === studentId)?.fullName || 'Student',
          registerNumber: db.students.find((s) => s.id === studentId)?.registerNumber || '-',
          eventType: 'reconnect',
          metadata: `Recovered ${mergedCount} pending browser answer(s) safely (${totalSavedForAttempt}/${expectedCount} valid).`,
          createdAt: now,
        });
        if (db.activityLogs.length > 5000) db.activityLogs.length = 5000;
      }

      return { mergedCount, skippedStaleCount, skippedInvalidCount, savedAt: now, totalSavedForAttempt, expectedCount };
    });

    if ('error' in outcome) {
      return {
        status: 409,
        error: 'This examination attempt is already finalized. Existing completed answers were preserved unchanged.',
      };
    }

    logServerEvent('info', 'pending_answers_recovered', {
      attemptId,
      mergedCount: outcome.mergedCount,
      skippedStaleCount: outcome.skippedStaleCount,
      skippedInvalidCount: outcome.skippedInvalidCount,
      totalSavedForAttempt: outcome.totalSavedForAttempt,
    });

    return { status: 200, ...outcome };
  }

  function buildAlreadySubmittedPayload(attemptId: string) {
    const db = readDb();
    const attempt = db.attempts.find((a) => a.id === attemptId);
    if (!attempt) return null;
    const result = db.results.find((r) => r.attemptId === attemptId) || null;
    const certificates = db.certificates.filter((c) => c.attemptId === attemptId);
    const certificate = certificates.find((c) => (c.certificateType || 'PARTICIPATION') === 'PARTICIPATION') || null;
    return {
      alreadySubmitted: true,
      status: attempt.status as 'submitted' | 'auto_submitted' | 'incomplete_expired',
      result,
      certificate,
      certificates,
    };
  }

  // Safe browser-queue recovery endpoint for reauthenticated students (never overwrites finalized/disqualified attempts)
  app.post('/api/student/recover-pending-answers', requireStudent, asyncHandler(async (req: AuthRequest, res) => {
    const attemptId = String(req.body?.attemptId || '').trim();
    if (!attemptId) {
      res.status(400).json({ error: 'attemptId is required.' });
      return;
    }
    const result = mergePendingAnswersForAttempt(req.auth!.sub, attemptId, req.body?.pendingAnswers);
    if (result.status !== 200) {
      res.status(result.status).json({
        error: result.error,
        ...(result.disqualified ? { disqualified: true, violation: result.violation } : {}),
      });
      return;
    }
    res.json({
      ok: true,
      mergedCount: result.mergedCount,
      skippedStaleCount: result.skippedStaleCount,
      skippedInvalidCount: result.skippedInvalidCount,
      savedAt: result.savedAt,
      totalSavedForAttempt: result.totalSavedForAttempt,
      expectedCount: result.expectedCount,
    });
  }));

  // Ownership-verified, idempotent recovery submission endpoint (merges pending answers before finalizing original attempt)
  app.post('/api/student/attempts/:attemptId/recover-submit', requireStudent, asyncHandler(async (req: AuthRequest, res) => {
    const attemptId = String(req.params.attemptId || '').trim();
    const dbRead = readDb();
    const attempt = dbRead.attempts.find((a) => a.id === attemptId && a.studentId === req.auth!.sub);
    if (!attempt) {
      res.status(404).json({ error: 'Examination attempt not found.' });
      return;
    }
    if (attempt.status === 'disqualified') {
      const violation = dbRead.violations.find((v) => v.attemptId === attempt.id) || null;
      res.status(403).json({
        error: attempt.disqualificationReason || DISQUALIFICATION_MESSAGE,
        disqualified: true,
        violation,
      });
      return;
    }
    if (attempt.status !== 'in_progress') {
      const existing = buildAlreadySubmittedPayload(attempt.id);
      res.json(existing || { alreadySubmitted: true, status: attempt.status, result: null, certificate: null, certificates: [] });
      return;
    }

    if (Array.isArray(req.body?.pendingAnswers) && req.body.pendingAnswers.length > 0) {
      const mergeRes = mergePendingAnswersForAttempt(req.auth!.sub, attempt.id, req.body.pendingAnswers);
      if (mergeRes.status !== 200) {
        res.status(mergeRes.status).json({
          error: mergeRes.error,
          ...(mergeRes.disqualified ? { disqualified: true, violation: mergeRes.violation } : {}),
        });
        return;
      }
    }

    const isExpired = new Date(attempt.expiresAt).getTime() <= Date.now();
    try {
      const finalized = await finalizeAndEvaluateAttempt(
        attempt.id,
        isExpired ? 'auto_submitted' : 'submitted',
        { allowIncompleteOnExpiry: isExpired }
      );
      logServerEvent('info', 'attempt_recovery_submitted', { attemptId: attempt.id, status: finalized.status });
      res.json(finalized);
    } catch (err) {
      if (err instanceof DisqualifiedError) {
        res.status(403).json({ error: err.message, disqualified: true });
        return;
      }
      if (err instanceof IncompleteSubmissionError) {
        res.status(400).json({
          error: err.message,
          unansweredCount: err.unansweredQuestions.length,
          expectedCount: err.expectedCount,
          unansweredQuestions: err.unansweredQuestions,
        });
        return;
      }
      if (err instanceof AlreadySubmittedError) {
        const existing = buildAlreadySubmittedPayload(attempt.id);
        if (existing?.result) {
          res.json(existing);
          return;
        }
        res.status(409).json({ error: 'Submission is currently being finalized. Please wait a moment and refresh.' });
        return;
      }
      throw err;
    }
  }));

  app.post('/api/exam/submit', requireStudent, asyncHandler(async (req: AuthRequest, res) => {
    const attemptId = String(req.body?.attemptId || '');
    const auto = Boolean(req.body?.auto);
    const dbRead = readDb();
    const attempt = dbRead.attempts.find((a) => a.id === attemptId && a.studentId === req.auth!.sub);
    if (!attempt) {
      res.status(404).json({ error: 'Examination attempt not found.' });
      return;
    }
    if (attempt.status === 'disqualified') {
      const violation = dbRead.violations.find((v) => v.attemptId === attempt.id) || null;
      res.status(403).json({
        error: attempt.disqualificationReason || DISQUALIFICATION_MESSAGE,
        disqualified: true,
        violation,
      });
      return;
    }
    // Idempotent submission: retrying an already-submitted attempt returns the confirmed result without duplicating
    if (attempt.status !== 'in_progress') {
      const existing = buildAlreadySubmittedPayload(attempt.id);
      if (existing?.result) {
        res.json(existing);
        return;
      }
      res.status(409).json({ error: 'This examination attempt has already been submitted.' });
      return;
    }

    const isExpired = new Date(attempt.expiresAt).getTime() <= Date.now();
    try {
      const finalized = await finalizeAndEvaluateAttempt(
        attempt.id,
        auto || isExpired ? 'auto_submitted' : 'submitted',
        { allowIncompleteOnExpiry: isExpired }
      );
      res.json(finalized);
    } catch (err) {
      if (err instanceof DisqualifiedError) {
        res.status(403).json({ error: err.message, disqualified: true });
        return;
      }
      if (err instanceof IncompleteSubmissionError) {
        res.status(400).json({
          error: err.message,
          unansweredCount: err.unansweredQuestions.length,
          expectedCount: err.expectedCount,
          unansweredQuestions: err.unansweredQuestions,
        });
        return;
      }
      if (err instanceof AlreadySubmittedError) {
        const existing = buildAlreadySubmittedPayload(attempt.id);
        if (existing?.result) {
          res.json(existing);
          return;
        }
        res.status(409).json({ error: 'Submission is currently being finalized. Please wait a moment and check your dashboard.' });
        return;
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Evaluation failed.' });
    }
  }));

  // ---------------------------------------------------------------------------
  // ADMIN ROUTES — ALL PROTECTED BY requireAdmin
  // ---------------------------------------------------------------------------
  app.get('/api/admin/overview', requireAdmin, (_req, res) => {
    const db = readDb();
    const analytics = buildAnalytics(db);
    const publishedQuestions = db.questions.filter((q) => q.published).sort((a, b) => a.questionNumber - b.questionNumber);
    const totalPublished = publishedQuestions.length || db.settings.approvedQuestionCount || 50;

    const activeSessions = db.attempts
      .filter((a) => a.status === 'in_progress')
      .map((a) => {
        const s = db.students.find((st) => st.id === a.studentId);
        const answerMap = new Map<string, string>();
        for (const ans of db.answers) {
          if (ans.attemptId === a.id) answerMap.set(ans.questionId, ans.answerText || '');
        }
        const answeredCount = publishedQuestions.filter((q) => isAnswerValid(q, answerMap.get(q.id))).length;
        return {
          attemptId: a.id,
          studentName: s?.fullName || 'Unknown',
          registerNumber: s?.registerNumber || '-',
          department: s?.department || '-',
          startedAt: a.startedAt,
          expiresAt: a.expiresAt,
          tabSwitchCount: a.tabSwitchCount,
          fullscreenExitCount: a.fullscreenExitCount,
          answeredCount,
          isComplete: answeredCount === totalPublished,
          isRandomized: Boolean(a.questionOrder && a.questionOrder.length > 0),
        };
      });

    const submittedCount = db.attempts.filter(
      (a) => a.status === 'submitted' || a.status === 'auto_submitted'
    ).length;
    const incompleteExpiredCount = db.attempts.filter((a) => a.status === 'incomplete_expired').length;
    const disqualifiedCount = db.attempts.filter((a) => a.status === 'disqualified').length;
    const answeredAllCount = activeSessions.filter((s) => s.isComplete).length;
    const incompleteActiveCount = activeSessions.length - answeredAllCount;

    res.json({
      analytics,
      activeSessions,
      monitoringStats: {
        startedCount: db.attempts.length,
        activeCount: activeSessions.length,
        answeredAllCount,
        incompleteActiveCount,
        submittedCount,
        incompleteExpiredCount,
        disqualifiedCount,
        compilerErrorCount: db.compilerLogs.length,
      },
      recentViolations: db.violations.slice(0, 100),
      recentCompilerLogs: db.compilerLogs.slice(0, 50),
      recentAuditLogs: db.auditLogs.slice(0, 30),
      recentActivityLogs: db.activityLogs.slice(0, 50),
      settings: db.settings,
      questionCount: db.questions.length,
    });
  });

  // Read-only admin audit endpoint listing every attempt's persistence & recovery status
  app.get('/api/admin/recovery-status', requireAdmin, (_req, res) => {
    const db = readDb();
    const publishedQuestions = db.questions
      .filter((q) => q.published)
      .sort((a, b) => a.questionNumber - b.questionNumber);
    const expectedCount = db.settings.approvedQuestionCount || publishedQuestions.length || 50;
    const nowMs = Date.now();

    const attempts = db.attempts
      .slice()
      .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
      .map((a) => {
        const student = db.students.find((s) => s.id === a.studentId);
        const ansMap = new Map<string, string>();
        for (const ans of db.answers) {
          if (ans.attemptId === a.id) ansMap.set(ans.questionId, ans.answerText || '');
        }
        const missingQuestionNumbers = publishedQuestions
          .filter((q) => !isAnswerValid(q, ansMap.get(q.id)))
          .map((q) => q.questionNumber);
        const savedAnswersCount = publishedQuestions.length - missingQuestionNumbers.length;
        const hasResult = db.results.some((r) => r.attemptId === a.id);
        return {
          attemptId: a.id,
          studentId: a.studentId,
          studentName: student?.fullName || 'Unknown',
          registerNumber: student?.registerNumber || '-',
          department: student?.department || '-',
          status: a.status,
          startedAt: a.startedAt,
          expiresAt: a.expiresAt,
          submittedAt: a.submittedAt,
          isExpired: new Date(a.expiresAt).getTime() <= nowMs,
          savedAnswersCount,
          expectedCount,
          missingQuestionNumbers,
          hasResult,
        };
      });

    res.json({
      summary: {
        totalAttempts: attempts.length,
        submitted: attempts.filter((a) => a.status === 'submitted' || a.status === 'auto_submitted').length,
        inProgress: attempts.filter((a) => a.status === 'in_progress').length,
        incompleteExpired: attempts.filter((a) => a.status === 'incomplete_expired').length,
        disqualified: attempts.filter((a) => a.status === 'disqualified').length,
        needsRecovery: attempts.filter((a) => a.status === 'in_progress' || a.status === 'incomplete_expired').length,
      },
      attempts,
    });
  });

  // --- Anti-Cheating Violations & Disqualification Review ---
  app.get('/api/admin/violations', requireAdmin, (_req, res) => {
    const db = readDb();
    res.json({
      violations: db.violations,
      disqualifiedCount: db.attempts.filter((a) => a.status === 'disqualified').length,
    });
  });

  app.post('/api/admin/violations/:attemptId/review', requireAdmin, (req: AuthRequest, res) => {
    const attemptId = req.params.attemptId;
    const action = String(req.body?.action || '').trim();
    const reason = String(req.body?.reason || '').trim();

    if (!['keep_disqualified', 'authorize_retest', 'dismiss_restore'].includes(action)) {
      res.status(400).json({ error: 'Invalid review action.' });
      return;
    }
    if (!reason || reason.length < 4) {
      res.status(400).json({ error: 'A documented reason (at least 4 characters) is required to review or override a disqualification.' });
      return;
    }

    try {
      const outcome = mutateDb((db) => {
        const attempt = db.attempts.find((a) => a.id === attemptId);
        if (!attempt) throw new Error('ATTEMPT_NOT_FOUND');
        const student = db.students.find((s) => s.id === attempt.studentId);
        if (!student) throw new Error('STUDENT_NOT_FOUND');

        const violation = db.violations.find((v) => v.attemptId === attemptId);
        if (!violation) throw new Error('VIOLATION_NOT_FOUND');

        const prevStatus = attempt.status;
        const now = new Date().toISOString();

        if (action === 'keep_disqualified') {
          attempt.status = 'disqualified';
          student.retestAuthorized = false;
          violation.violationStatus = 'reviewed_kept';
          violation.examStatus = 'disqualified';
        } else if (action === 'authorize_retest') {
          violation.violationStatus = 'retest_authorized';
          violation.examStatus = attempt.status;
          student.retestAuthorized = true;
        } else if (action === 'dismiss_restore') {
          if (new Date(attempt.expiresAt).getTime() <= Date.now()) {
            throw new Error('ATTEMPT_EXPIRED');
          }
          attempt.status = 'in_progress';
          attempt.disqualifiedAt = null;
          attempt.disqualificationReason = null;
          attempt.disqualificationType = null;
          violation.violationStatus = 'dismissed_restored';
          violation.examStatus = 'in_progress';
        }

        violation.reviewedBy = req.auth!.identifier;
        violation.reviewedAt = now;
        violation.reviewReason = reason;

        recordAuditLog(
          db,
          req.auth!.identifier,
          `VIOLATION_REVIEW_${action.toUpperCase()}`,
          'attempt',
          attempt.id,
          `Reviewed disqualification for ${student.fullName} (${student.registerNumber}). Action=${action} (prev=${prevStatus}, new=${attempt.status}). Reason: ${reason}`
        );

        return { violation, attempt, student: { retestAuthorized: student.retestAuthorized } };
      });

      res.json(outcome);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to review violation.';
      if (msg === 'ATTEMPT_EXPIRED') {
        res.status(409).json({ error: 'Cannot restore this attempt because its examination timer has expired. Use Authorize Retest instead.' });
        return;
      }
      res.status(404).json({ error: 'Violation or examination attempt not found.' });
    }
  });

  // --- Student Management ---
  app.get('/api/admin/students', requireAdmin, (_req, res) => {
    const db = readDb();
    const students = db.students.map((s) => toPublicStudent(s));
    res.json({ students });
  });

  app.put('/api/admin/students/:id', requireAdmin, asyncHandler(async (req: AuthRequest, res) => {
    const id = req.params.id;
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : undefined;
    const department = typeof req.body?.department === 'string' ? req.body.department.trim() : undefined;
    const yearOfStudy = typeof req.body?.yearOfStudy === 'string' ? req.body.yearOfStudy.trim() : undefined;
    const section = typeof req.body?.section === 'string' ? req.body.section.trim().toUpperCase() : undefined;
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : undefined;
    const accountStatus = req.body?.accountStatus;
    const retestAuthorized = req.body?.retestAuthorized;
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const newPasswordHash = newPassword && newPassword.length >= 6 ? await hashPasswordAsync(newPassword) : null;

    try {
      const updated = mutateDb((db) => {
        const student = db.students.find((s) => s.id === id);
        if (!student) throw new Error('NOT_FOUND');

        if (fullName) student.fullName = fullName;
        if (department) student.department = department;
        if (yearOfStudy) student.yearOfStudy = yearOfStudy;
        if (section) student.section = section;
        if (email !== undefined) student.email = email;
        if (accountStatus === 'active' || accountStatus === 'deactivated' || accountStatus === 'archived') {
          student.accountStatus = accountStatus;
          student.archivedAt = accountStatus === 'archived' ? new Date().toISOString() : null;
        }
        if (typeof retestAuthorized === 'boolean') {
          student.retestAuthorized = retestAuthorized;
        }
        if (newPasswordHash) {
          student.passwordHash = newPasswordHash;
        }
        student.updatedAt = new Date().toISOString();

        recordAuditLog(
          db,
          req.auth!.identifier,
          'UPDATE_STUDENT',
          'student',
          student.registerNumber,
          `Updated student ${student.fullName} (${student.registerNumber}) · status=${student.accountStatus}`
        );
        return student;
      });

      res.json({ student: toPublicStudent(updated) });
    } catch {
      res.status(404).json({ error: 'Student not found.' });
    }
  }));

  app.delete('/api/admin/students/:id', requireAdmin, (req: AuthRequest, res) => {
    const id = req.params.id;
    const forceArchive = req.query.mode === 'archive';

    try {
      const outcome = mutateDb((db) => {
        const idx = db.students.findIndex((s) => s.id === id);
        if (idx === -1) throw new Error('NOT_FOUND');
        const student = db.students[idx];
        const hasAttempts = db.attempts.some((a) => a.studentId === id);

        if (hasAttempts || forceArchive) {
          // Soft deletion / archival preserves exam answers, results & certificate records
          student.accountStatus = 'archived';
          student.archivedAt = new Date().toISOString();
          student.updatedAt = new Date().toISOString();
          recordAuditLog(
            db,
            req.auth!.identifier,
            'ARCHIVE_STUDENT',
            'student',
            student.registerNumber,
            `Archived student ${student.fullName} (${student.registerNumber}). Examination history and certificate records preserved.`
          );
          return { mode: 'archived' as const, student: toPublicStudent(student) };
        }

        // Permanent deletion allowed only when no exam attempt exists
        db.students.splice(idx, 1);
        recordAuditLog(
          db,
          req.auth!.identifier,
          'DELETE_STUDENT_PERMANENT',
          'student',
          student.registerNumber,
          `Permanently deleted unattempted registration for ${student.fullName} (${student.registerNumber}).`
        );
        return { mode: 'deleted' as const, studentCode: student.studentCode, registerNumber: student.registerNumber };
      });

      res.json(outcome);
    } catch {
      res.status(404).json({ error: 'Student not found.' });
    }
  });

  app.post('/api/admin/students/:id/restore', requireAdmin, (req: AuthRequest, res) => {
    const id = req.params.id;
    try {
      const student = mutateDb((db) => {
        const s = db.students.find((st) => st.id === id);
        if (!s) throw new Error('NOT_FOUND');
        s.accountStatus = 'active';
        s.archivedAt = null;
        s.updatedAt = new Date().toISOString();
        recordAuditLog(
          db,
          req.auth!.identifier,
          'RESTORE_STUDENT',
          'student',
          s.registerNumber,
          `Restored student account ${s.fullName} (${s.registerNumber}).`
        );
        return s;
      });
      res.json({ student: toPublicStudent(student) });
    } catch {
      res.status(404).json({ error: 'Student not found.' });
    }
  });

  // --- Question Bank Management ---
  app.get('/api/admin/questions', requireAdmin, (_req, res) => {
    const db = readDb();
    const questions = [...db.questions].sort((a, b) => a.questionNumber - b.questionNumber);
    res.json({ questions, rawTotal: computeRawTotal(questions.filter((q) => q.published)) });
  });

  app.post('/api/admin/questions', requireAdmin, (req: AuthRequest, res) => {
    const body = req.body as Partial<AdminQuestion>;
    if (!body.title || !body.prompt || !body.section || !body.type) {
      res.status(400).json({ error: 'Title, prompt, section, and question type are required.' });
      return;
    }

    const now = new Date().toISOString();
    const question = mutateDb((db) => {
      const nextNum =
        typeof body.questionNumber === 'number' && body.questionNumber > 0
          ? body.questionNumber
          : (db.questions.reduce((m, q) => Math.max(m, q.questionNumber), 0) || 0) + 1;
      const created: AdminQuestion = {
        id: crypto.randomUUID(),
        questionNumber: nextNum,
        section: body.section!,
        type: body.type!,
        difficulty: body.difficulty,
        title: String(body.title).trim(),
        prompt: String(body.prompt).trim(),
        codeSnippet: body.codeSnippet || '',
        marks: Number(body.marks) || 2,
        options: body.options || [],
        correctAnswer: body.correctAnswer || '',
        acceptableAnswers: body.acceptableAnswers || [],
        caseSensitive: Boolean(body.caseSensitive),
        sampleInput: body.sampleInput || '',
        sampleOutput: body.sampleOutput || '',
        starterCode: body.starterCode || '#include <stdio.h>\n\nint main() {\n    // Write your C program here\n\n    return 0;\n}',
        testCases: body.testCases || [],
        published: body.published !== false,
        createdAt: now,
        updatedAt: now,
      };
      db.questions.push(created);
      db.settings.rawTotalMarks = computeRawTotal(db.questions.filter((q) => q.published));
      recordAuditLog(db, req.auth!.identifier, 'CREATE_QUESTION', 'question', created.id, `Added Q${created.questionNumber}: ${created.title}`);
      return created;
    });

    res.status(201).json({ question });
  });

  app.put('/api/admin/questions/:id', requireAdmin, (req: AuthRequest, res) => {
    const id = req.params.id;
    const body = req.body as Partial<AdminQuestion>;
    try {
      const updated = mutateDb((db) => {
        const q = db.questions.find((item) => item.id === id);
        if (!q) throw new Error('NOT_FOUND');
        if (body.title !== undefined) q.title = String(body.title).trim();
        if (body.prompt !== undefined) q.prompt = String(body.prompt).trim();
        if (body.section !== undefined) q.section = body.section;
        if (body.type !== undefined) q.type = body.type;
        if (body.marks !== undefined) q.marks = Number(body.marks) || q.marks;
        if (body.questionNumber !== undefined) q.questionNumber = Number(body.questionNumber) || q.questionNumber;
        if (body.codeSnippet !== undefined) q.codeSnippet = body.codeSnippet;
        if (body.options !== undefined) q.options = body.options;
        if (body.correctAnswer !== undefined) q.correctAnswer = body.correctAnswer;
        if (body.acceptableAnswers !== undefined) q.acceptableAnswers = body.acceptableAnswers;
        if (body.caseSensitive !== undefined) q.caseSensitive = Boolean(body.caseSensitive);
        if (body.sampleInput !== undefined) q.sampleInput = body.sampleInput;
        if (body.sampleOutput !== undefined) q.sampleOutput = body.sampleOutput;
        if (body.starterCode !== undefined) q.starterCode = body.starterCode;
        if (body.testCases !== undefined) q.testCases = body.testCases;
        if (body.published !== undefined) {
          q.published = Boolean(body.published);
          if (q.published) q.pendingApproval = false;
        }
        q.updatedAt = new Date().toISOString();
        db.settings.rawTotalMarks = computeRawTotal(db.questions.filter((item) => item.published));
        recordAuditLog(db, req.auth!.identifier, 'UPDATE_QUESTION', 'question', q.id, `Updated Q${q.questionNumber}: ${q.title}`);
        return q;
      });
      res.json({ question: updated });
    } catch {
      res.status(404).json({ error: 'Question not found.' });
    }
  });

  app.delete('/api/admin/questions/:id', requireAdmin, (req: AuthRequest, res) => {
    const id = req.params.id;
    try {
      mutateDb((db) => {
        const idx = db.questions.findIndex((item) => item.id === id);
        if (idx === -1) throw new Error('NOT_FOUND');
        const removed = db.questions.splice(idx, 1)[0];
        db.settings.rawTotalMarks = computeRawTotal(db.questions.filter((item) => item.published));
        recordAuditLog(db, req.auth!.identifier, 'DELETE_QUESTION', 'question', id, `Deleted Q${removed.questionNumber}: ${removed.title}`);
      });
      res.json({ ok: true });
    } catch {
      res.status(404).json({ error: 'Question not found.' });
    }
  });

  app.post('/api/admin/questions/import', requireAdmin, (req: AuthRequest, res) => {
    const rows = Array.isArray(req.body?.questions) ? req.body.questions : [];
    if (rows.length === 0) {
      res.status(400).json({ error: 'No valid question rows found to import.' });
      return;
    }
    const now = new Date().toISOString();
    const count = mutateDb((db) => {
      let nextNum = db.questions.reduce((m, q) => Math.max(m, q.questionNumber), 0);
      let imported = 0;
      for (const row of rows) {
        if (!row.title || !row.prompt) continue;
        nextNum += 1;
        const sec = ['A', 'B', 'C'].includes(String(row.section).toUpperCase())
          ? (String(row.section).toUpperCase() as 'A' | 'B' | 'C')
          : 'A';
        const qType = ['mcq', 'predict_output', 'programming'].includes(String(row.type))
          ? row.type
          : sec === 'A' ? 'mcq' : sec === 'B' ? 'programming' : 'predict_output';

        db.questions.push({
          id: crypto.randomUUID(),
          questionNumber: Number(row.questionNumber) || nextNum,
          section: sec,
          type: qType,
          difficulty: ['very_beginner', 'beginner', 'easy', 'intermediate'].includes(String(row.difficulty))
            ? row.difficulty
            : undefined,
          title: String(row.title).trim(),
          prompt: String(row.prompt).trim(),
          codeSnippet: row.codeSnippet ? String(row.codeSnippet) : '',
          marks: Number(row.marks) || 2,
          options: Array.isArray(row.options) ? row.options : [],
          correctAnswer: row.correctAnswer ? String(row.correctAnswer) : '',
          acceptableAnswers: Array.isArray(row.acceptableAnswers)
            ? row.acceptableAnswers
            : row.correctAnswer
              ? [String(row.correctAnswer)]
              : [],
          sampleInput: row.sampleInput ? String(row.sampleInput) : '',
          sampleOutput: row.sampleOutput ? String(row.sampleOutput) : '',
          starterCode: '#include <stdio.h>\n\nint main() {\n    // Write your C program here\n\n    return 0;\n}',
          testCases: Array.isArray(row.testCases) ? row.testCases : [],
          published: true,
          createdAt: now,
          updatedAt: now,
        });
        imported += 1;
      }
      db.settings.rawTotalMarks = computeRawTotal(db.questions.filter((q) => q.published));
      recordAuditLog(db, req.auth!.identifier, 'IMPORT_QUESTIONS', 'question_bank', 'bulk', `Imported ${imported} questions.`);
      return imported;
    });

    res.json({ imported: count });
  });

  // --- Examination Settings & Branding ---
  app.put('/api/admin/settings', requireAdmin, (req: AuthRequest, res) => {
    const body = req.body || {};
    const dbRead = readDb();
    if (body.paperPublished === true) {
      const pubCount = dbRead.questions.filter((q) => q.published).length;
      const expectedCount = dbRead.settings.approvedQuestionCount || 50;
      if (pubCount !== expectedCount) {
        res.status(400).json({
          error: `Validation failed: The question paper must contain exactly ${expectedCount} published questions matching the approved mark distribution before publishing (currently ${pubCount}).`,
        });
        return;
      }
    }

    const settings = mutateDb((db) => {
      const s = db.settings;
      if (typeof body.eventTitle === 'string' && body.eventTitle.trim()) s.eventTitle = body.eventTitle.trim();
      if (typeof body.eventSubtitle === 'string') s.eventSubtitle = body.eventSubtitle.trim();
      if (typeof body.organizerLine === 'string') s.organizerLine = body.organizerLine.trim();
      if (typeof body.examDate === 'string') s.examDate = body.examDate.trim();
      if (typeof body.startTime === 'string') s.startTime = body.startTime.trim();
      if (typeof body.durationMinutes === 'number' && body.durationMinutes >= 5 && body.durationMinutes <= 300) {
        s.durationMinutes = Math.round(body.durationMinutes);
      }
      if (typeof body.registrationOpen === 'boolean') s.registrationOpen = body.registrationOpen;
      if (typeof body.examActive === 'boolean') s.examActive = body.examActive;
      if (typeof body.paperPublished === 'boolean') s.paperPublished = body.paperPublished;
      if (typeof body.leaderboardPublished === 'boolean') s.leaderboardPublished = body.leaderboardPublished;
      if (typeof body.enforceFullscreen === 'boolean') s.enforceFullscreen = body.enforceFullscreen;
      if (typeof body.instructions === 'string') s.instructions = body.instructions;
      if (typeof body.hodName === 'string') s.hodName = body.hodName.trim();
      if (typeof body.coordinatorName === 'string') s.coordinatorName = body.coordinatorName.trim();
      if (body.jitLogoDataUrl !== undefined) s.jitLogoDataUrl = safeImageDataUrl(body.jitLogoDataUrl);
      if (body.clubLogoDataUrl !== undefined) s.clubLogoDataUrl = safeImageDataUrl(body.clubLogoDataUrl);
      if (body.partnerLogoDataUrl !== undefined) s.partnerLogoDataUrl = safeImageDataUrl(body.partnerLogoDataUrl);
      if (body.eventCoordinatorSigUrl !== undefined) s.eventCoordinatorSigUrl = safeImageDataUrl(body.eventCoordinatorSigUrl);
      if (body.facultyCoordinatorsSigUrl !== undefined) s.facultyCoordinatorsSigUrl = safeImageDataUrl(body.facultyCoordinatorsSigUrl);
      if (body.hodSigUrl !== undefined) s.hodSigUrl = safeImageDataUrl(body.hodSigUrl);
      s.updatedAt = new Date().toISOString();

      recordAuditLog(db, req.auth!.identifier, 'UPDATE_SETTINGS', 'examination_settings', 'main', 'Updated examination configuration or branding.');
      return s;
    });

    res.json({ settings });
  });

  // --- Results Management ---
  app.get('/api/admin/results', requireAdmin, (_req, res) => {
    const db = readDb();
    const results = [...db.results].sort((a, b) => b.finalScoreUnrounded - a.finalScoreUnrounded);
    const submissions = db.codeSubmissions;
    res.json({ results, submissions });
  });

  app.post('/api/admin/results/:attemptId/reevaluate', requireAdmin, asyncHandler(async (req: AuthRequest, res) => {
    try {
      const updated = await reevaluateAttempt(req.params.attemptId);
      mutateDb((db) => {
        recordAuditLog(
          db,
          req.auth!.identifier,
          'REEVALUATE_RESULT',
          'result',
          updated.id,
          `Re-evaluated submission for ${updated.studentName} (${updated.registerNumber}). New score: ${updated.rawScore}/${updated.rawMax} (${updated.finalScore}%).`
        );
      });
      res.json({ result: updated });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Unable to re-evaluate attempt.' });
    }
  }));

  app.put('/api/admin/results/:resultId/adjust', requireAdmin, (req: AuthRequest, res) => {
    const resultId = req.params.resultId;
    const adjustment = Number(req.body?.manualAdjustment);
    const reason = String(req.body?.reason || '').trim();

    if (!Number.isFinite(adjustment) || adjustment < -100 || adjustment > 100) {
      res.status(400).json({ error: 'Adjustment must be a number between -100 and 100.' });
      return;
    }
    if (!reason || reason.length < 4) {
      res.status(400).json({ error: 'A documented reason is required for any manual score adjustment.' });
      return;
    }

    try {
      const updated = mutateDb((db) => {
        const r = db.results.find((item) => item.id === resultId);
        if (!r) throw new Error('NOT_FOUND');
        const oldScore = r.finalScore;
        const baseFinal = (r.rawScore / r.rawMax) * 100;
        r.manualAdjustment = Number(adjustment.toFixed(2));
        r.adjustmentReason = reason;
        r.finalScoreUnrounded = Math.max(0, Math.min(100, baseFinal + r.manualAdjustment));
        r.finalScore = Number(r.finalScoreUnrounded.toFixed(2));
        r.passed = r.finalScoreUnrounded >= db.settings.passingPercentage;
        r.updatedAt = new Date().toISOString();

        recordAuditLog(
          db,
          req.auth!.identifier,
          'MANUAL_SCORE_ADJUSTMENT',
          'result',
          r.id,
          `Adjusted ${r.studentName} (${r.registerNumber}) from ${oldScore} to ${r.finalScore} (Δ ${r.manualAdjustment}). Reason: ${reason}`
        );
        return r;
      });
      res.json({ result: updated });
    } catch {
      res.status(404).json({ error: 'Result not found.' });
    }
  });

  // --- Certificate Management ---
  app.get('/api/admin/certificates', requireAdmin, (_req, res) => {
    const db = readDb();
    const publishedQuestions = db.questions
      .filter((q) => q.published)
      .sort((a, b) => a.questionNumber - b.questionNumber);

    const certificates = db.certificates.map((c) => ({
      ...c,
      certificateType: (c.certificateType || 'PARTICIPATION') as CertificateType,
      courseName: c.courseName || OFFICIAL_COURSE_NAME,
      department: OFFICIAL_DEPARTMENT,
    }));

    const eligibilityRows: CertificateEligibilityRow[] = db.students
      .filter((s) => s.accountStatus !== 'archived')
      .map((student) => {
        const attempts = db.attempts
          .filter((a) => a.studentId === student.id)
          .sort((a, b) => b.attemptNumber - a.attemptNumber);
        const latest = attempts[0] || null;
        if (!latest) {
          return {
            studentId: student.id,
            studentName: student.fullName,
            registerNumber: student.registerNumber,
            department: OFFICIAL_DEPARTMENT,
            yearOfStudy: student.yearOfStudy,
            attemptId: null,
            examStatus: 'not_started',
            finalScore: null,
            eligibility: 'not_started',
            hasParticipationCert: false,
            hasAchievementCert: false,
            reason: 'Has not started the examination.',
          };
        }
        const result = db.results.find((r) => r.attemptId === latest.id) || null;
        const attemptCerts = certificates.filter((c) => c.attemptId === latest.id);
        const hasParticipationCert = attemptCerts.some((c) => c.certificateType === 'PARTICIPATION');
        const hasAchievementCert = attemptCerts.some((c) => c.certificateType === 'ACHIEVEMENT');

        if (latest.status === 'disqualified') {
          return {
            studentId: student.id,
            studentName: student.fullName,
            registerNumber: student.registerNumber,
            department: OFFICIAL_DEPARTMENT,
            yearOfStudy: student.yearOfStudy,
            attemptId: latest.id,
            examStatus: latest.status,
            finalScore: result ? result.finalScore : null,
            eligibility: 'ineligible_disqualified',
            hasParticipationCert,
            hasAchievementCert,
            reason: 'Disqualified due to anti-cheating violation. Zero certificates eligible.',
          };
        }

        if (latest.status === 'submitted' || latest.status === 'auto_submitted') {
          const answersMap = new Map<string, string>();
          for (const ans of db.answers) {
            if (ans.attemptId === latest.id) answersMap.set(ans.questionId, ans.answerText || '');
          }
          const expectedCount = db.settings.approvedQuestionCount || 50;
          const allValid =
            publishedQuestions.length === expectedCount &&
            publishedQuestions.every((q) => isAnswerValid(q, answersMap.get(q.id)));

          if (!allValid) {
            return {
              studentId: student.id,
              studentName: student.fullName,
              registerNumber: student.registerNumber,
              department: OFFICIAL_DEPARTMENT,
              yearOfStudy: student.yearOfStudy,
              attemptId: latest.id,
              examStatus: latest.status,
              finalScore: result ? result.finalScore : null,
              eligibility: 'ineligible_incomplete',
              hasParticipationCert,
              hasAchievementCert,
              reason: `Missing valid answers for one or more of the ${expectedCount} compulsory questions.`,
            };
          }

          const scoreUnrounded = result ? result.finalScoreUnrounded : 0;
          if (scoreUnrounded >= 50) {
            return {
              studentId: student.id,
              studentName: student.fullName,
              registerNumber: student.registerNumber,
              department: OFFICIAL_DEPARTMENT,
              yearOfStudy: student.yearOfStudy,
              attemptId: latest.id,
              examStatus: latest.status,
              finalScore: result ? result.finalScore : null,
              eligibility: 'eligible_both',
              hasParticipationCert,
              hasAchievementCert,
              reason: `Completed ${expectedCount}/${expectedCount} questions with ${result?.finalScore.toFixed(2)}% (≥ 50%). Eligible for Participation & Achievement.`,
            };
          }

          return {
            studentId: student.id,
            studentName: student.fullName,
            registerNumber: student.registerNumber,
            department: OFFICIAL_DEPARTMENT,
            yearOfStudy: student.yearOfStudy,
            attemptId: latest.id,
            examStatus: latest.status,
            finalScore: result ? result.finalScore : null,
            eligibility: 'eligible_participation_only',
            hasParticipationCert,
            hasAchievementCert,
            reason: `Completed ${expectedCount}/${expectedCount} questions with ${(result?.finalScore ?? 0).toFixed(2)}% (< 50%). Eligible for Participation only.`,
          };
        }

        const expectedCount = db.settings.approvedQuestionCount || 50;
        return {
          studentId: student.id,
          studentName: student.fullName,
          registerNumber: student.registerNumber,
          department: OFFICIAL_DEPARTMENT,
          yearOfStudy: student.yearOfStudy,
          attemptId: latest.id,
          examStatus: latest.status,
          finalScore: result ? result.finalScore : null,
          eligibility: 'ineligible_incomplete',
          hasParticipationCert,
          hasAchievementCert,
          reason:
            latest.status === 'incomplete_expired'
              ? `Examination expired without answering all ${expectedCount} compulsory questions.`
              : 'Examination attempt is still in progress.',
        };
      });

    res.json({ certificates, eligibilityRows });
  });

  app.get('/api/admin/certificates/sample-pdf', requireAdmin, (req, res) => {
    const db = readDb();
    const rawType = String(req.query.type || 'PARTICIPATION').toUpperCase();
    const certType: CertificateType = rawType === 'ACHIEVEMENT' ? 'ACHIEVEMENT' : 'PARTICIPATION';
    const sampleCert: CertificateRecord = {
      id: `sample-${certType}`,
      certificateCode: certType === 'ACHIEVEMENT' ? 'JIT-CC26-A-SAMPLE01' : 'JIT-CC26-P-SAMPLE01',
      certificateType: certType,
      studentId: 'sample',
      attemptId: 'sample',
      studentName: 'Sample Participant Name',
      registerNumber: '711123243001',
      department: OFFICIAL_DEPARTMENT,
      yearOfStudy: 'III Year',
      courseName: OFFICIAL_COURSE_NAME,
      eventTitle: OFFICIAL_EVENT_SHORT_TITLE,
      competitionDate: OFFICIAL_CERTIFICATE_DATE_RANGE,
      ...(certType === 'ACHIEVEMENT'
        ? { marksObtained: 84.5, percentage: 84.5, resultLabel: 'PASS' as const }
        : {}),
      status: 'valid',
      issuedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    sendCertificatePdfResponse(res, sampleCert, db.settings);
  });

  app.get('/api/admin/certificates/:id/pdf', requireAdmin, (req, res) => {
    const db = readDb();
    const certId = String(req.params.id || '').trim();
    const stored = db.certificates.find((c) => c.id === certId);
    if (!stored) {
      res.status(404).json({ error: 'Certificate record not found.' });
      return;
    }
    const student = db.students.find((s) => s.id === stored.studentId);
    const result = db.results.find((r) => r.attemptId === stored.attemptId) || null;
    const certType: CertificateType = (stored.certificateType || 'PARTICIPATION') as CertificateType;

    if (certType === 'ACHIEVEMENT' && (!result || result.finalScoreUnrounded < 50)) {
      res.status(400).json({ error: 'Verified examination result does not meet Achievement certificate eligibility.' });
      return;
    }

    const verifiedCert: CertificateRecord = {
      ...stored,
      certificateType: certType,
      studentName: (student?.fullName || stored.studentName || '').trim(),
      registerNumber: student?.registerNumber || stored.registerNumber,
      department: OFFICIAL_DEPARTMENT,
      yearOfStudy: student?.yearOfStudy || stored.yearOfStudy,
      courseName: stored.courseName || OFFICIAL_COURSE_NAME,
      eventTitle: OFFICIAL_EVENT_SHORT_TITLE,
      competitionDate: OFFICIAL_CERTIFICATE_DATE_RANGE,
      ...(certType === 'ACHIEVEMENT' && result
        ? { marksObtained: result.finalScore, percentage: result.finalScore, resultLabel: 'PASS' as const }
        : { marksObtained: undefined, percentage: undefined, resultLabel: undefined }),
    };

    sendCertificatePdfResponse(res, verifiedCert, db.settings);
  });

  app.post('/api/admin/certificates/:id/reissue', requireAdmin, (req: AuthRequest, res) => {
    try {
      const cert = mutateDb((db) => {
        const target = db.certificates.find((c) => c.id === req.params.id);
        if (!target) throw new Error('NOT_FOUND');
        const certType: CertificateType = target.certificateType || 'PARTICIPATION';
        const newCode = generateCertificateCode(certType);
        target.certificateType = certType;
        target.certificateCode = newCode;
        target.pdfStorageRef = buildCertificatePdfRef(target.registerNumber, newCode, certType);
        target.department = OFFICIAL_DEPARTMENT;
        target.courseName = target.courseName || OFFICIAL_COURSE_NAME;
        target.status = 'reissued';
        target.revokedReason = undefined;
        target.updatedAt = new Date().toISOString();
        recordAuditLog(
          db,
          req.auth!.identifier,
          'REISSUE_CERTIFICATE',
          'certificate',
          target.certificateCode,
          `Reissued ${certType} certificate for ${target.studentName} (${target.registerNumber}).`
        );
        return target;
      });
      res.json({ certificate: cert });
    } catch {
      res.status(404).json({ error: 'Certificate not found.' });
    }
  });

  app.post('/api/admin/certificates/:id/revoke', requireAdmin, (req: AuthRequest, res) => {
    const reason = String(req.body?.reason || '').trim();
    if (!reason || reason.length < 4) {
      res.status(400).json({ error: 'Please provide a reason for revoking this certificate.' });
      return;
    }
    try {
      const cert = mutateDb((db) => {
        const target = db.certificates.find((c) => c.id === req.params.id);
        if (!target) throw new Error('NOT_FOUND');
        target.status = 'revoked';
        target.revokedReason = reason;
        target.updatedAt = new Date().toISOString();
        recordAuditLog(
          db,
          req.auth!.identifier,
          'REVOKE_CERTIFICATE',
          'certificate',
          target.certificateCode,
          `Revoked ${target.certificateType || 'PARTICIPATION'} certificate for ${target.studentName} (${target.registerNumber}). Reason: ${reason}`
        );
        return target;
      });
      res.json({ certificate: cert });
    } catch {
      res.status(404).json({ error: 'Certificate not found.' });
    }
  });

  // Bulk generate missing PARTICIPATION and ACHIEVEMENT certificates for eligible 50/50 non-disqualified attempts
  app.post('/api/admin/certificates/bulk-generate', requireAdmin, (req: AuthRequest, res) => {
    const counts = mutateDb((db) => {
      let createdParticipation = 0;
      let createdAchievement = 0;
      const now = new Date().toISOString();
      const expectedCount = db.settings.approvedQuestionCount || 50;
      const publishedQuestions = db.questions
        .filter((q) => q.published)
        .sort((a, b) => a.questionNumber - b.questionNumber);
      if (publishedQuestions.length !== expectedCount) {
        return { created: 0, createdParticipation: 0, createdAchievement: 0 };
      }

      for (const attempt of db.attempts) {
        if (attempt.status !== 'submitted' && attempt.status !== 'auto_submitted') continue;
        const answersMap = new Map<string, string>();
        for (const ans of db.answers) {
          if (ans.attemptId === attempt.id) answersMap.set(ans.questionId, ans.answerText || '');
        }
        const allValid = publishedQuestions.every((q) => isAnswerValid(q, answersMap.get(q.id)));
        if (!allValid) continue;
        const student = db.students.find((s) => s.id === attempt.studentId);
        if (!student) continue;

        // 1. Participation certificate (no marks/percentage/PASS label)
        const hasPart = db.certificates.some(
          (c) => c.attemptId === attempt.id && (c.certificateType || 'PARTICIPATION') === 'PARTICIPATION'
        );
        if (!hasPart) {
          const pCode = generateCertificateCode('PARTICIPATION');
          db.certificates.push({
            id: crypto.randomUUID(),
            certificateCode: pCode,
            certificateType: 'PARTICIPATION',
            studentId: student.id,
            attemptId: attempt.id,
            studentName: student.fullName,
            registerNumber: student.registerNumber,
            department: OFFICIAL_DEPARTMENT,
            yearOfStudy: student.yearOfStudy,
            courseName: OFFICIAL_COURSE_NAME,
            eventTitle: OFFICIAL_EVENT_SHORT_TITLE,
            competitionDate: OFFICIAL_CERTIFICATE_DATE_RANGE,
            pdfStorageRef: buildCertificatePdfRef(student.registerNumber, pCode, 'PARTICIPATION'),
            status: 'valid',
            issuedAt: now,
            updatedAt: now,
          });
          createdParticipation += 1;
        }

        // 2. Achievement certificate (ONLY when verified score >= 50)
        const result = db.results.find((r) => r.attemptId === attempt.id);
        if (result && result.finalScoreUnrounded >= 50) {
          const hasAch = db.certificates.some(
            (c) => c.attemptId === attempt.id && c.certificateType === 'ACHIEVEMENT'
          );
          if (!hasAch) {
            const aCode = generateCertificateCode('ACHIEVEMENT');
            db.certificates.push({
              id: crypto.randomUUID(),
              certificateCode: aCode,
              certificateType: 'ACHIEVEMENT',
              studentId: student.id,
              attemptId: attempt.id,
              studentName: student.fullName,
              registerNumber: student.registerNumber,
              department: OFFICIAL_DEPARTMENT,
              yearOfStudy: student.yearOfStudy,
              courseName: OFFICIAL_COURSE_NAME,
              eventTitle: OFFICIAL_EVENT_SHORT_TITLE,
              competitionDate: OFFICIAL_CERTIFICATE_DATE_RANGE,
              marksObtained: result.finalScore,
              percentage: result.finalScore,
              resultLabel: 'PASS',
              pdfStorageRef: buildCertificatePdfRef(student.registerNumber, aCode, 'ACHIEVEMENT'),
              status: 'valid',
              issuedAt: now,
              updatedAt: now,
            });
            createdAchievement += 1;
          }
        }
      }
      const created = createdParticipation + createdAchievement;
      recordAuditLog(
        db,
        req.auth!.identifier,
        'BULK_GENERATE_CERTIFICATES',
        'certificate',
        'bulk',
        `Generated ${created} missing certificates (${createdParticipation} Participation, ${createdAchievement} Achievement) for verified ${expectedCount}/${expectedCount} non-disqualified submissions.`
      );
      return { created, createdParticipation, createdAchievement };
    });
    res.json(counts);
  });

  // --- Leaderboard & Logs ---
  app.get('/api/admin/leaderboard', requireAdmin, (_req, res) => {
    const db = readDb();
    res.json({ published: db.settings.leaderboardPublished, entries: buildLeaderboard(db) });
  });

  // Return structured JSON 404 for unknown API endpoints instead of SPA HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // ---------------------------------------------------------------------------
  // VITE MIDDLEWARE (DEV) OR STATIC DIST (PRODUCTION)
  // ---------------------------------------------------------------------------
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  // Global error handler — ensures JSON responses instead of raw HTML error pages or crashes
  app.use((err: Error & { status?: number; statusCode?: number; type?: string }, req: Request, res: Response, _next: NextFunction) => {
    if (err.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Invalid JSON request payload.' });
      return;
    }
    if (err.type === 'entity.too.large' || err.status === 413) {
      res.status(413).json({ error: 'Request payload is too large.' });
      return;
    }
    const status = err.statusCode || err.status || 500;
    logServerEvent('error', 'http_request_error', {
      method: req.method,
      path: req.path,
      status,
      message: err.message || 'Unhandled server error',
    });
    if (res.headersSent) return;
    res.status(status >= 400 && status < 600 ? status : 500).json({
      error: status >= 500
        ? 'The server encountered a temporary error. Your saved work is protected — please retry in a moment.'
        : err.message || 'Request could not be completed.',
    });
  });

  // Verify database readiness at boot without overwriting existing data
  const bootDbHealth = getDatabaseHealth();
  if (!bootDbHealth.ok) {
    logServerEvent('error', 'startup_db_unhealthy', {
      readable: bootDbHealth.readable,
      writable: bootDbHealth.writable,
      loadError: bootDbHealth.loadError,
      lastWriteError: bootDbHealth.lastWriteError,
    });
  } else {
    createBackupSnapshot('startup');
    const sessionSecretConfigured = Boolean(process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16);
    if (!sessionSecretConfigured) {
      logServerEvent('warn', 'session_secret_missing', {
        message: 'SESSION_SECRET is not set. Using an in-memory signing key; active sessions will require re-login after deployments or restarts.',
      });
    }
    logServerEvent('info', 'startup_db_ready', {
      counts: bootDbHealth.counts,
      backupCount: bootDbHealth.backupCount,
      restoredFromBackup: bootDbHealth.restoredFromBackup,
      sessionSecretConfigured,
      adminEnvConfigured: hasEnvAdmin(),
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    logServerEvent('info', 'server_started', {
      port: PORT,
      host: '0.0.0.0',
      mode: isProduction ? 'production' : 'development',
    });
    console.log(`CodeCraft C server running on http://localhost:${PORT}`);
  });

  // Match reverse-proxy idle timeouts to avoid intermittent 502 / "Server Unavailable" races
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = 120_000;

  let shuttingDown = false;
  const gracefulShutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logServerEvent('info', 'shutdown_initiated', { signal });
    createBackupSnapshot('shutdown');
    server.close(() => {
      logServerEvent('info', 'shutdown_complete', { signal });
      process.exit(0);
    });
    setTimeout(() => {
      logServerEvent('warn', 'shutdown_forced_exit', { signal });
      process.exit(0);
    }, 8000).unref();
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    logServerEvent('error', 'unhandled_rejection', {
      message: reason instanceof Error ? reason.message : String(reason),
    });
  });
  process.on('uncaughtException', (err) => {
    logServerEvent('error', 'uncaught_exception', {
      message: err.message,
      name: err.name,
    });
    createBackupSnapshot('crash');
    process.exit(1);
  });
}

startServer().catch((err) => {
  logServerEvent('error', 'server_start_failed', {
    message: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
