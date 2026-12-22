export type QuestionSection = 'A' | 'B' | 'C';
export type QuestionType = 'mcq' | 'predict_output' | 'programming';
export type QuestionDifficulty = 'very_beginner' | 'beginner' | 'easy' | 'intermediate';
export type AccountStatus = 'active' | 'deactivated' | 'archived';
export type AttemptStatus = 'in_progress' | 'submitted' | 'auto_submitted' | 'incomplete_expired' | 'disqualified';
export type CertificateStatus = 'valid' | 'revoked' | 'reissued';
export type CertificateType = 'PARTICIPATION' | 'ACHIEVEMENT';
export type ViolationType =
  | 'tab_switch'
  | 'visibility_hidden'
  | 'window_blur'
  | 'fullscreen_exit'
  | 'page_leave';
export type ViolationStatus = 'confirmed_disqualified' | 'reviewed_kept' | 'dismissed_restored' | 'retest_authorized';

export interface QuestionOption {
  key: 'A' | 'B' | 'C' | 'D';
  text: string;
}

export interface TestCase {
  id: string;
  input: string;
  expectedOutput: string;
  marksWeight: number;
  isHidden: boolean;
}

/** Student-safe question representation (answer keys and hidden test cases stripped) */
export interface PublicQuestion {
  id: string;
  questionNumber: number;
  section: QuestionSection;
  type: QuestionType;
  title: string;
  prompt: string;
  codeSnippet?: string;
  marks: number;
  options?: QuestionOption[];
  sampleInput?: string;
  sampleOutput?: string;
  starterCode?: string;
}

/** Full question representation exclusively for authenticated administrators */
export interface AdminQuestion extends PublicQuestion {
  difficulty?: QuestionDifficulty;
  correctAnswer?: string;
  acceptableAnswers?: string[];
  caseSensitive?: boolean;
  testCases?: TestCase[];
  published: boolean;
  pendingApproval?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StudentRecord {
  id: string;
  studentCode: string;
  fullName: string;
  registerNumber: string;
  department: string;
  yearOfStudy: string;
  section: string;
  email: string;
  accountStatus: AccountStatus;
  retestAuthorized: boolean;
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  examStatus?: 'not_started' | 'in_progress' | 'submitted' | 'auto_submitted' | 'incomplete_expired' | 'disqualified';
  finalScore?: number | null;
  passed?: boolean | null;
}

export interface ExaminationSettings {
  eventTitle: string;
  eventSubtitle: string;
  organizerLine: string;
  examDate: string;
  startTime: string;
  durationMinutes: number;
  registrationOpen: boolean;
  examActive: boolean;
  paperPublished: boolean;
  leaderboardPublished: boolean;
  enforceFullscreen?: boolean;
  passingPercentage: number;
  rawTotalMarks: number;
  finalTotalMarks: number;
  approvedQuestionCount?: number;
  approvedTotalMarks?: number;
  markDistributionApprovedAt?: string | null;
  markDistributionApprovedBy?: string | null;
  instructions: string;
  jitLogoDataUrl: string;
  clubLogoDataUrl: string;
  partnerLogoDataUrl: string;
  hodName: string;
  coordinatorName: string;
  eventCoordinatorSigUrl: string;
  facultyCoordinatorsSigUrl: string;
  hodSigUrl: string;
  updatedAt: string;
}

export interface SavedAnswer {
  questionId: string;
  answerText: string;
  markedForReview: boolean;
  savedAt: string;
  clientVersion?: number;
}

export interface UnansweredQuestionInfo {
  id: string;
  questionNumber: number;
  section: QuestionSection;
  title: string;
  type: QuestionType;
}

export interface CompilerLogRecord {
  id: string;
  attemptId: string;
  studentId: string;
  studentName: string;
  registerNumber: string;
  provider: string;
  status: string;
  message: string;
  createdAt: string;
}

export interface TestCaseRunResult {
  index: number;
  passed: boolean;
  status: string;
  marksAwarded: number;
  maxMarks: number;
  isHidden: boolean;
  time?: string | null;
  memory?: number | null;
}

export interface CodeRunResponse {
  available: boolean;
  saved?: boolean;
  savedAt?: string;
  provider?: string;
  status: string;
  stdout: string;
  stderr: string;
  compileOutput: string;
  time?: string | null;
  memory?: number | null;
  message?: string;
  testResults?: TestCaseRunResult[];
  passedCount?: number;
  totalCount?: number;
  marksAwarded?: number;
}

export interface CodeSubmissionRecord {
  id: string;
  attemptId: string;
  questionId: string;
  sourceCode: string;
  status: string;
  passedTestCases: number;
  totalTestCases: number;
  marksAwarded: number;
  compilerOutput: string;
  submittedAt: string;
}

export interface ExaminationAttempt {
  id: string;
  studentId: string;
  attemptNumber: number;
  status: AttemptStatus;
  startedAt: string;
  expiresAt: string;
  submittedAt?: string | null;
  tabSwitchCount: number;
  fullscreenExitCount: number;
  unansweredCount?: number;
  unansweredQuestionNumbers?: number[];
  disqualifiedAt?: string | null;
  disqualificationReason?: string | null;
  disqualificationType?: ViolationType | null;
  /** Server-side shuffled sequence of original question IDs (omitted from student API payload). */
  questionOrder?: string[];
  /** Server-side mapping of questionId -> original option keys at displayed slots A..D (server-only). */
  optionOrderMap?: Record<string, Array<'A' | 'B' | 'C' | 'D'>>;
  /** Timestamp when the attempt's randomized order was generated (immutable once set). */
  randomizedAt?: string | null;
  /** Public boolean indicating this attempt uses per-student randomization. */
  isRandomized?: boolean;
}

export interface ViolationRecord {
  id: string;
  studentId: string;
  studentName: string;
  registerNumber: string;
  department: string;
  attemptId: string;
  violationType: ViolationType;
  eventKey: string;
  eventTimestamp: string;
  recordedAt: string;
  metadata: string;
  violationStatus: ViolationStatus;
  examStatus: AttemptStatus;
  answeredCountAtViolation: number;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewReason?: string;
}

export interface ResultRecord {
  id: string;
  attemptId: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  registerNumber: string;
  department: string;
  yearOfStudy: string;
  section: string;
  sectionAMarks: number;
  sectionBMarks: number;
  sectionCMarks: number;
  sectionDMarks?: number;
  sectionAMax?: number;
  sectionBMax?: number;
  sectionCMax?: number;
  rawScore: number;
  rawMax: number;
  finalScoreUnrounded: number;
  finalScore: number;
  passed: boolean;
  manualAdjustment: number;
  adjustmentReason?: string;
  submittedAt: string;
  evaluatedAt: string;
  updatedAt: string;
}

export interface CertificateRecord {
  id: string;
  certificateCode: string;
  certificateType: CertificateType;
  studentId: string;
  attemptId: string;
  studentName: string;
  registerNumber: string;
  department: string;
  yearOfStudy: string;
  courseName?: string;
  eventTitle: string;
  competitionDate: string;
  marksObtained?: number;
  percentage?: number;
  resultLabel?: 'PASS';
  pdfStorageRef?: string;
  status: CertificateStatus;
  revokedReason?: string;
  issuedAt: string;
  updatedAt: string;
}

export interface CertificateEligibilityRow {
  studentId: string;
  studentName: string;
  registerNumber: string;
  department: string;
  yearOfStudy: string;
  attemptId: string | null;
  examStatus: string;
  finalScore: number | null;
  eligibility:
    | 'eligible_both'
    | 'eligible_participation_only'
    | 'ineligible_disqualified'
    | 'ineligible_incomplete'
    | 'not_started';
  hasParticipationCert: boolean;
  hasAchievementCert: boolean;
  reason: string;
}

export interface AdminAuditLog {
  id: string;
  adminUsername: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt: string;
}

export interface ExamActivityLog {
  id: string;
  attemptId: string;
  studentId: string;
  studentName: string;
  registerNumber: string;
  eventType: string;
  metadata: string;
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  studentName: string;
  registerNumber: string;
  department: string;
  finalScore: number;
  submittedAt: string;
}

export interface AnalyticsSummary {
  totalRegistered: number;
  totalAttempts: number;
  activeAttempts: number;
  completedAttempts: number;
  disqualifiedAttempts?: number;
  pendingStudents: number;
  passCount: number;
  failCount: number;
  passPercentage: number;
  averageFinalScore: number;
  highestFinalScore: number;
  totalCertificates: number;
  scoreDistribution: Array<{ range: string; count: number }>;
  sectionPerformance: Array<{ section: string; average: number; maxMarks: number; percentage: number }>;
  passFailData: Array<{ name: string; value: number }>;
  departmentStats: Array<{ department: string; registered: number; submitted: number; avgScore: number }>;
}

export interface AuthSession {
  role: 'student' | 'admin';
  token: string;
  user: StudentRecord | { id: string; username: string; fullName: string; email: string };
}

export interface PublicSiteConfig {
  eventTitle: string;
  eventSubtitle: string;
  organizerLine: string;
  examDate: string;
  startTime: string;
  durationMinutes: number;
  registrationOpen: boolean;
  examActive: boolean;
  paperPublished: boolean;
  leaderboardPublished: boolean;
  enforceFullscreen?: boolean;
  totalQuestions: number;
  rawTotalMarks: number;
  finalTotalMarks: number;
  approvedQuestionCount?: number;
  approvedTotalMarks?: number;
  passingPercentage: number;
  instructions: string;
  jitLogoDataUrl: string;
  clubLogoDataUrl: string;
  partnerLogoDataUrl: string;
  hodName: string;
  coordinatorName: string;
  eventCoordinatorSigUrl: string;
  facultyCoordinatorsSigUrl: string;
  hodSigUrl: string;
  compilerConfigured: boolean;
}
