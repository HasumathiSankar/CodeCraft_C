import crypto from 'crypto';
import {
  AdminQuestion,
  CertificateRecord,
  ResultRecord,
  UnansweredQuestionInfo,
} from '../src/types.ts';
import {
  buildCertificatePdfRef,
  generateCertificateCode,
  getUnansweredQuestions,
  mutateDb,
  OFFICIAL_CERTIFICATE_DATE_RANGE,
  OFFICIAL_COURSE_NAME,
  OFFICIAL_DEPARTMENT,
  OFFICIAL_EVENT_SHORT_TITLE,
  readDb,
} from './db.ts';
import { evaluateTestCases } from './judge0.ts';
import { normalizeOutputForCompare } from './security.ts';

const finalizingAttempts = new Set<string>();

function gradeObjectiveQuestion(question: AdminQuestion, rawAnswer: string): number {
  const answer = (rawAnswer || '').trim();
  if (!answer) return 0;

  if (question.type === 'mcq') {
    const expected = (question.correctAnswer || '').trim().toUpperCase();
    return answer.toUpperCase() === expected ? question.marks : 0;
  }

  if (question.type === 'predict_output') {
    if (question.options && question.options.length > 0) {
      const expected = (question.correctAnswer || '').trim().toUpperCase();
      return answer.toUpperCase() === expected ? question.marks : 0;
    }
    const normAns = normalizeOutputForCompare(answer);
    const candidates = [
      ...(question.correctAnswer ? [question.correctAnswer] : []),
      ...(question.acceptableAnswers || []),
    ];
    const matched = candidates.some((cand) => normalizeOutputForCompare(cand) === normAns);
    return matched ? question.marks : 0;
  }

  return 0;
}

export class IncompleteSubmissionError extends Error {
  public unansweredQuestions: UnansweredQuestionInfo[];
  public expectedCount: number;
  constructor(unansweredQuestions: UnansweredQuestionInfo[], expectedCount: number) {
    super(`Cannot submit your examination. You have ${unansweredQuestions.length} unanswered question(s).`);
    this.name = 'IncompleteSubmissionError';
    this.unansweredQuestions = unansweredQuestions;
    this.expectedCount = expectedCount;
  }
}

export class AlreadySubmittedError extends Error {
  constructor() {
    super('This examination attempt has already been submitted.');
    this.name = 'AlreadySubmittedError';
  }
}

export class DisqualifiedError extends Error {
  constructor(message = 'Your examination has been disqualified and permanently locked.') {
    super(message);
    this.name = 'DisqualifiedError';
  }
}

export function validateAttemptCompleteness(attemptId: string): {
  questions: AdminQuestion[];
  answersMap: Map<string, string>;
  unanswered: UnansweredQuestionInfo[];
} {
  const snapshot = readDb();
  const questions = snapshot.questions
    .filter((q) => q.published)
    .sort((a, b) => a.questionNumber - b.questionNumber);

  const answersMap = new Map<string, string>();
  for (const ans of snapshot.answers) {
    if (ans.attemptId === attemptId) {
      answersMap.set(ans.questionId, ans.answerText || '');
    }
  }

  const unanswered = getUnansweredQuestions(questions, answersMap);
  return { questions, answersMap, unanswered };
}

export async function finalizeAndEvaluateAttempt(
  attemptId: string,
  submissionType: 'submitted' | 'auto_submitted' = 'submitted',
  options?: { allowIncompleteOnExpiry?: boolean }
): Promise<{
  status: 'submitted' | 'auto_submitted' | 'incomplete_expired';
  result: ResultRecord;
  certificate: CertificateRecord | null;
  certificates: CertificateRecord[];
  unansweredQuestions?: UnansweredQuestionInfo[];
}> {
  if (finalizingAttempts.has(attemptId)) {
    throw new AlreadySubmittedError();
  }

  const snapshot = readDb();
  const attempt = snapshot.attempts.find((a) => a.id === attemptId);
  if (!attempt) {
    throw new Error('Examination attempt not found.');
  }
  if (attempt.status === 'disqualified') {
    throw new DisqualifiedError(
      attempt.disqualificationReason ||
        'Your examination has been disqualified because a tab switch or examination-window departure was detected.'
    );
  }
  if (attempt.status !== 'in_progress') {
    throw new AlreadySubmittedError();
  }
  const student = snapshot.students.find((s) => s.id === attempt.studentId);
  if (!student) {
    throw new Error('Student record not found.');
  }

  // Independently validate ALL 50 published compulsory questions on backend
  const expectedCount = snapshot.settings.approvedQuestionCount || 50;
  const { questions, answersMap, unanswered } = validateAttemptCompleteness(attemptId);
  if (questions.length !== expectedCount) {
    throw new Error(
      `Examination paper configuration error: expected ${expectedCount} published questions, found ${questions.length}.`
    );
  }

  const isExpiredIncomplete = unanswered.length > 0 && options?.allowIncompleteOnExpiry;
  if (unanswered.length > 0 && !isExpiredIncomplete) {
    throw new IncompleteSubmissionError(unanswered, questions.length);
  }

  finalizingAttempts.add(attemptId);
  try {
    let sectionAMarks = 0;
    let sectionBMarks = 0;
    let sectionCMarks = 0;

    for (const q of questions) {
      const answerText = answersMap.get(q.id) || '';
      if (q.section === 'A') {
        sectionAMarks += gradeObjectiveQuestion(q, answerText);
      } else if (q.section === 'B') {
        const existingSubs = snapshot.codeSubmissions.filter(
          (sub) => sub.attemptId === attemptId && sub.questionId === q.id
        );
        if (existingSubs.length > 0) {
          const best = Math.max(...existingSubs.map((sub) => sub.marksAwarded || 0));
          sectionBMarks += Math.min(q.marks, best);
        } else if (answerText.trim() && q.testCases && q.testCases.length > 0) {
          // Evaluate latest saved code once during finalization if not previously evaluated
          const evalRes = await evaluateTestCases(answerText, q.testCases);
          if (evalRes.available) {
            sectionBMarks += Math.min(q.marks, evalRes.marksAwarded);
            mutateDb((db) => {
              db.codeSubmissions.unshift({
                id: crypto.randomUUID(),
                attemptId,
                questionId: q.id,
                sourceCode: answerText,
                status: evalRes.status,
                passedTestCases: evalRes.passedCount,
                totalTestCases: evalRes.totalCount,
                marksAwarded: evalRes.marksAwarded,
                compilerOutput: evalRes.compileOutput || evalRes.stderr || '',
                submittedAt: new Date().toISOString(),
              });
            });
          }
        }
      } else if (q.section === 'C') {
        sectionCMarks += gradeObjectiveQuestion(q, answerText);
      }
    }

    const sectionAMax = Number(questions.filter((q) => q.section === 'A').reduce((s, q) => s + (Number(q.marks) || 0), 0).toFixed(2));
    const sectionBMax = Number(questions.filter((q) => q.section === 'B').reduce((s, q) => s + (Number(q.marks) || 0), 0).toFixed(2));
    const sectionCMax = Number(questions.filter((q) => q.section === 'C').reduce((s, q) => s + (Number(q.marks) || 0), 0).toFixed(2));
    const rawMax = Number((sectionAMax + sectionBMax + sectionCMax).toFixed(2)) || 100;
    const rawScore = Number((sectionAMarks + sectionBMarks + sectionCMarks).toFixed(2));
    const finalScoreUnrounded = (rawScore / rawMax) * 100;
    const finalScore = Number(finalScoreUnrounded.toFixed(2));
    const passed = finalScoreUnrounded >= snapshot.settings.passingPercentage;
    const now = new Date().toISOString();
    const finalStatus: 'submitted' | 'auto_submitted' | 'incomplete_expired' = isExpiredIncomplete
      ? 'incomplete_expired'
      : submissionType;

    // Atomic state update inside single mutateDb transaction
    return mutateDb((db) => {
      const targetAttempt = db.attempts.find((a) => a.id === attemptId);
      if (!targetAttempt) throw new Error('Examination attempt not found.');
      if (targetAttempt.status === 'disqualified') {
        throw new DisqualifiedError(
          targetAttempt.disqualificationReason ||
            'Your examination has been disqualified because a tab switch or examination-window departure was detected.'
        );
      }
      if (targetAttempt.status !== 'in_progress') {
        throw new AlreadySubmittedError();
      }
      const targetStudent = db.students.find((s) => s.id === targetAttempt.studentId);
      if (!targetStudent) throw new Error('Student record not found.');

      targetAttempt.status = finalStatus;
      targetAttempt.submittedAt = now;
      targetAttempt.unansweredCount = unanswered.length;
      targetAttempt.unansweredQuestionNumbers = unanswered.map((u) => u.questionNumber);
      targetStudent.retestAuthorized = false;

      const existingResult = db.results.find((r) => r.attemptId === attemptId);
      if (existingResult) {
        throw new AlreadySubmittedError();
      }

      const result: ResultRecord = {
        id: crypto.randomUUID(),
        attemptId,
        studentId: targetStudent.id,
        studentCode: targetStudent.studentCode,
        studentName: targetStudent.fullName,
        registerNumber: targetStudent.registerNumber,
        department: targetStudent.department,
        yearOfStudy: targetStudent.yearOfStudy,
        section: targetStudent.section,
        sectionAMarks: Number(sectionAMarks.toFixed(2)),
        sectionBMarks: Number(sectionBMarks.toFixed(2)),
        sectionCMarks: Number(sectionCMarks.toFixed(2)),
        sectionDMarks: 0,
        sectionAMax,
        sectionBMax,
        sectionCMax,
        rawScore,
        rawMax,
        finalScoreUnrounded,
        finalScore,
        passed,
        manualAdjustment: 0,
        submittedAt: now,
        evaluatedAt: now,
        updatedAt: now,
      };
      db.results.push(result);

      // STRICT DUAL-CERTIFICATE GATING:
      // 1. PARTICIPATION certificate: ONLY when ALL compulsory published questions are validly answered,
      //    finalStatus is 'submitted' or 'auto_submitted', and student is NOT disqualified.
      //    Strictly NO marks, percentage, rank, or PASS/FAIL label stored on PARTICIPATION records.
      // 2. ACHIEVEMENT certificate: ONLY when all participation rules pass AND verified score >= 50.00%.
      //    Stores verified marksObtained, percentage, and resultLabel='PASS'.
      const issuedCertificates: CertificateRecord[] = [];
      let participationCert: CertificateRecord | null = null;

      if (
        unanswered.length === 0 &&
        (finalStatus === 'submitted' || finalStatus === 'auto_submitted')
      ) {
        // Participation certificate (deduplicated per attemptId + certificateType)
        const existingPart = db.certificates.find(
          (c) => c.attemptId === attemptId && (c.certificateType || 'PARTICIPATION') === 'PARTICIPATION'
        );
        if (existingPart) {
          participationCert = existingPart;
        } else {
          const pCode = generateCertificateCode('PARTICIPATION');
          participationCert = {
            id: crypto.randomUUID(),
            certificateCode: pCode,
            certificateType: 'PARTICIPATION',
            studentId: targetStudent.id,
            attemptId,
            studentName: targetStudent.fullName,
            registerNumber: targetStudent.registerNumber,
            department: OFFICIAL_DEPARTMENT,
            yearOfStudy: targetStudent.yearOfStudy,
            courseName: OFFICIAL_COURSE_NAME,
            eventTitle: OFFICIAL_EVENT_SHORT_TITLE,
            competitionDate: OFFICIAL_CERTIFICATE_DATE_RANGE,
            pdfStorageRef: buildCertificatePdfRef(targetStudent.registerNumber, pCode, 'PARTICIPATION'),
            status: 'valid',
            issuedAt: now,
            updatedAt: now,
          };
          db.certificates.push(participationCert);
        }
        issuedCertificates.push(participationCert);

        // Achievement certificate (ONLY for verified finalScoreUnrounded >= 50)
        if (finalScoreUnrounded >= 50) {
          const existingAch = db.certificates.find(
            (c) => c.attemptId === attemptId && c.certificateType === 'ACHIEVEMENT'
          );
          let achCert: CertificateRecord;
          if (existingAch) {
            achCert = existingAch;
          } else {
            const aCode = generateCertificateCode('ACHIEVEMENT');
            achCert = {
              id: crypto.randomUUID(),
              certificateCode: aCode,
              certificateType: 'ACHIEVEMENT',
              studentId: targetStudent.id,
              attemptId,
              studentName: targetStudent.fullName,
              registerNumber: targetStudent.registerNumber,
              department: OFFICIAL_DEPARTMENT,
              yearOfStudy: targetStudent.yearOfStudy,
              courseName: OFFICIAL_COURSE_NAME,
              eventTitle: OFFICIAL_EVENT_SHORT_TITLE,
              competitionDate: OFFICIAL_CERTIFICATE_DATE_RANGE,
              marksObtained: finalScore,
              percentage: finalScore,
              resultLabel: 'PASS',
              pdfStorageRef: buildCertificatePdfRef(targetStudent.registerNumber, aCode, 'ACHIEVEMENT'),
              status: 'valid',
              issuedAt: now,
              updatedAt: now,
            };
            db.certificates.push(achCert);
          }
          issuedCertificates.push(achCert);
        }
      }

      return {
        status: finalStatus,
        result,
        certificate: participationCert,
        certificates: issuedCertificates,
        ...(unanswered.length > 0 ? { unansweredQuestions: unanswered } : {}),
      };
    });
  } finally {
    finalizingAttempts.delete(attemptId);
  }
}

export async function reevaluateAttempt(attemptId: string): Promise<ResultRecord> {
  const snapshot = readDb();
  const existing = snapshot.results.find((r) => r.attemptId === attemptId);
  if (!existing) throw new Error('Result record not found.');

  const questions = snapshot.questions.filter((q) => q.published).sort((a, b) => a.questionNumber - b.questionNumber);
  const answersMap = new Map<string, string>();
  for (const ans of snapshot.answers) {
    if (ans.attemptId === attemptId) {
      answersMap.set(ans.questionId, ans.answerText || '');
    }
  }

  let sectionAMarks = 0;
  let sectionBMarks = 0;
  let sectionCMarks = 0;

  for (const q of questions) {
    const answerText = answersMap.get(q.id) || '';
    if (q.section === 'A') sectionAMarks += gradeObjectiveQuestion(q, answerText);
    else if (q.section === 'B') {
      const subs = snapshot.codeSubmissions.filter((s) => s.attemptId === attemptId && s.questionId === q.id);
      if (subs.length > 0) {
        sectionBMarks += Math.min(q.marks, Math.max(...subs.map((s) => s.marksAwarded || 0)));
      }
    } else if (q.section === 'C') sectionCMarks += gradeObjectiveQuestion(q, answerText);
  }

  const sectionAMax = Number(questions.filter((q) => q.section === 'A').reduce((s, q) => s + (Number(q.marks) || 0), 0).toFixed(2));
  const sectionBMax = Number(questions.filter((q) => q.section === 'B').reduce((s, q) => s + (Number(q.marks) || 0), 0).toFixed(2));
  const sectionCMax = Number(questions.filter((q) => q.section === 'C').reduce((s, q) => s + (Number(q.marks) || 0), 0).toFixed(2));
  const rawMax = Number((sectionAMax + sectionBMax + sectionCMax).toFixed(2)) || 100;
  const rawScore = Number((sectionAMarks + sectionBMarks + sectionCMarks).toFixed(2));
  const baseFinal = (rawScore / rawMax) * 100;
  const finalScoreUnrounded = Math.max(0, Math.min(100, baseFinal + (existing.manualAdjustment || 0)));
  const finalScore = Number(finalScoreUnrounded.toFixed(2));
  const passed = finalScoreUnrounded >= snapshot.settings.passingPercentage;
  const now = new Date().toISOString();

  return mutateDb((db) => {
    const target = db.results.find((r) => r.attemptId === attemptId);
    if (!target) throw new Error('Result record not found.');
    target.sectionAMarks = Number(sectionAMarks.toFixed(2));
    target.sectionBMarks = Number(sectionBMarks.toFixed(2));
    target.sectionCMarks = Number(sectionCMarks.toFixed(2));
    target.sectionDMarks = 0;
    target.sectionAMax = sectionAMax;
    target.sectionBMax = sectionBMax;
    target.sectionCMax = sectionCMax;
    target.rawScore = rawScore;
    target.rawMax = rawMax;
    target.finalScoreUnrounded = finalScoreUnrounded;
    target.finalScore = finalScore;
    target.passed = passed;
    target.updatedAt = now;
    return target;
  });
}
