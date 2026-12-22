-- CodeCraft C – From Syntax to Solutions
-- Production PostgreSQL Schema Reference (All 13 Required Tables)
-- Jansons Institute of Technology (Autonomous), Coimbatore
-- Department of Artificial Intelligence and Data Science & Iterators Club

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS students (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_code VARCHAR(32) UNIQUE NOT NULL,
  full_name VARCHAR(150) NOT NULL,
  register_number VARCHAR(50) UNIQUE NOT NULL,
  department VARCHAR(120) NOT NULL,
  year_of_study VARCHAR(20) NOT NULL,
  section VARCHAR(20) NOT NULL,
  email VARCHAR(160),
  password_hash TEXT NOT NULL,
  account_status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'deactivated', 'archived')),
  retest_authorized BOOLEAN NOT NULL DEFAULT FALSE,
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username VARCHAR(120) UNIQUE NOT NULL,
  full_name VARCHAR(150) NOT NULL,
  email VARCHAR(160),
  password_hash TEXT NOT NULL,
  role VARCHAR(32) NOT NULL DEFAULT 'admin',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_number INTEGER UNIQUE NOT NULL,
  section CHAR(1) NOT NULL CHECK (section IN ('A', 'B', 'C')),
  question_type VARCHAR(24) NOT NULL CHECK (question_type IN ('mcq', 'predict_output', 'programming')),
  title VARCHAR(200) NOT NULL,
  prompt TEXT NOT NULL,
  code_snippet TEXT,
  marks NUMERIC(5,2) NOT NULL,
  correct_answer TEXT,
  acceptable_answers JSONB DEFAULT '[]'::jsonb,
  case_sensitive BOOLEAN NOT NULL DEFAULT FALSE,
  sample_input TEXT,
  sample_output TEXT,
  starter_code TEXT,
  published BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS question_options (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id UUID NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  option_key CHAR(1) NOT NULL CHECK (option_key IN ('A', 'B', 'C', 'D')),
  option_text TEXT NOT NULL,
  is_correct BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (question_id, option_key)
);

CREATE TABLE IF NOT EXISTS programming_test_cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id UUID NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  input_data TEXT NOT NULL,
  expected_output TEXT NOT NULL,
  marks_weight NUMERIC(5,2) NOT NULL,
  is_hidden BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS examination_settings (
  id INTEGER PRIMARY KEY DEFAULT 1,
  event_title VARCHAR(200) NOT NULL,
  exam_date DATE,
  start_time VARCHAR(16),
  duration_minutes INTEGER NOT NULL DEFAULT 90,
  registration_open BOOLEAN NOT NULL DEFAULT TRUE,
  exam_active BOOLEAN NOT NULL DEFAULT TRUE,
  paper_published BOOLEAN NOT NULL DEFAULT TRUE,
  leaderboard_published BOOLEAN NOT NULL DEFAULT FALSE,
  passing_percentage NUMERIC(5,2) NOT NULL DEFAULT 50.00,
  raw_total_marks NUMERIC(6,2) NOT NULL DEFAULT 100.00,
  final_total_marks NUMERIC(6,2) NOT NULL DEFAULT 100.00,
  instructions TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS examination_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
  attempt_number INTEGER NOT NULL DEFAULT 1,
  status VARCHAR(24) NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted', 'auto_submitted')),
  session_token_id VARCHAR(80),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  submitted_at TIMESTAMPTZ,
  tab_switch_count INTEGER NOT NULL DEFAULT 0,
  fullscreen_exit_count INTEGER NOT NULL DEFAULT 0,
  UNIQUE (student_id, attempt_number)
);

CREATE TABLE IF NOT EXISTS student_answers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id UUID NOT NULL REFERENCES examination_attempts(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  answer_text TEXT,
  marked_for_review BOOLEAN NOT NULL DEFAULT FALSE,
  saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (attempt_id, question_id)
);

CREATE TABLE IF NOT EXISTS code_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id UUID NOT NULL REFERENCES examination_attempts(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  source_code TEXT NOT NULL,
  stdin_sample TEXT,
  status VARCHAR(60) NOT NULL,
  passed_test_cases INTEGER NOT NULL DEFAULT 0,
  total_test_cases INTEGER NOT NULL DEFAULT 0,
  marks_awarded NUMERIC(5,2) NOT NULL DEFAULT 0,
  compiler_output TEXT,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id UUID UNIQUE NOT NULL REFERENCES examination_attempts(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
  section_a_marks NUMERIC(5,2) NOT NULL DEFAULT 0,
  section_b_marks NUMERIC(5,2) NOT NULL DEFAULT 0,
  section_c_marks NUMERIC(5,2) NOT NULL DEFAULT 0,
  section_d_marks NUMERIC(5,2) NOT NULL DEFAULT 0,
  raw_score NUMERIC(6,2) NOT NULL DEFAULT 0,
  raw_max NUMERIC(6,2) NOT NULL DEFAULT 100.00,
  final_score_unrounded NUMERIC(10,6) NOT NULL DEFAULT 0,
  final_score NUMERIC(6,2) NOT NULL DEFAULT 0,
  passed BOOLEAN NOT NULL DEFAULT FALSE,
  manual_adjustment NUMERIC(6,2) NOT NULL DEFAULT 0,
  adjustment_reason TEXT,
  evaluated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS certificates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  certificate_code VARCHAR(40) UNIQUE NOT NULL,
  student_id UUID NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
  attempt_id UUID NOT NULL REFERENCES examination_attempts(id) ON DELETE RESTRICT,
  student_name_snapshot VARCHAR(150) NOT NULL,
  register_number_snapshot VARCHAR(50) NOT NULL,
  department_snapshot VARCHAR(120) NOT NULL,
  year_snapshot VARCHAR(20) NOT NULL,
  event_title VARCHAR(200) NOT NULL,
  competition_date VARCHAR(40) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'valid' CHECK (status IN ('valid', 'revoked', 'reissued')),
  revoked_reason TEXT,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID REFERENCES admins(id) ON DELETE SET NULL,
  admin_username VARCHAR(120) NOT NULL,
  action VARCHAR(80) NOT NULL,
  target_type VARCHAR(60) NOT NULL,
  target_id VARCHAR(120),
  details JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS examination_activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id UUID NOT NULL REFERENCES examination_attempts(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
  event_type VARCHAR(60) NOT NULL,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_students_reg ON students(register_number);
CREATE INDEX IF NOT EXISTS idx_attempts_student ON examination_attempts(student_id);
CREATE INDEX IF NOT EXISTS idx_answers_attempt ON student_answers(attempt_id);
CREATE INDEX IF NOT EXISTS idx_results_score ON results(final_score_unrounded DESC);
CREATE INDEX IF NOT EXISTS idx_cert_code ON certificates(certificate_code);
CREATE INDEX IF NOT EXISTS idx_activity_attempt ON examination_activity_logs(attempt_id);
