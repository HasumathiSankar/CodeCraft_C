import { TestCase, TestCaseRunResult } from '../src/types.ts';
import { normalizeOutputForCompare } from './security.ts';

interface Judge0SubmissionResponse {
  stdout?: string | null;
  stderr?: string | null;
  compile_output?: string | null;
  message?: string | null;
  time?: string | null;
  memory?: number | null;
  status?: { id: number; description: string };
}

interface WandboxResponse {
  status?: string;
  signal?: string;
  compiler_output?: string;
  compiler_error?: string;
  compiler_message?: string;
  program_output?: string;
  program_error?: string;
  program_message?: string;
}

export interface CompilerExecResult {
  available: boolean;
  provider: string;
  statusId: number;
  status: string;
  stdout: string;
  stderr: string;
  compileOutput: string;
  time: string | null;
  memory: number | null;
  message?: string;
}

function getJudge0BaseUrl(): string | null {
  const raw = (process.env.JUDGE0_API_URL || 'https://ce.judge0.com').trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function isJudge0Configured(): boolean {
  return true; // Remote Judge0 CE + isolated Wandbox GCC C11 fallback available
}

const MAX_CONCURRENT_COMPILES = Math.max(2, Number(process.env.COMPILER_MAX_CONCURRENCY || '12') || 12);
let activeCompiles = 0;
const compileWaitQueue: Array<() => void> = [];

async function withCompileSlot<T>(task: () => Promise<T>): Promise<T> {
  if (activeCompiles >= MAX_CONCURRENT_COMPILES) {
    await new Promise<void>((resolve) => compileWaitQueue.push(resolve));
  }
  activeCompiles += 1;
  try {
    return await task();
  } finally {
    activeCompiles = Math.max(0, activeCompiles - 1);
    const next = compileWaitQueue.shift();
    if (next) next();
  }
}

async function executeViaJudge0(
  sourceCode: string,
  stdin: string,
  expectedOutput?: string
): Promise<CompilerExecResult> {
  const baseUrl = getJudge0BaseUrl();
  if (!baseUrl) {
    return {
      available: false,
      provider: 'Judge0',
      statusId: 0,
      status: 'Compiler Not Configured',
      stdout: '',
      stderr: '',
      compileOutput: '',
      time: null,
      memory: null,
      message: 'Judge0 API URL is not configured.',
    };
  }

  const languageId = Number(process.env.JUDGE0_C_LANGUAGE_ID || '50') || 50;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  if (process.env.JUDGE0_API_KEY) {
    if (process.env.JUDGE0_API_HOST) {
      headers['X-RapidAPI-Key'] = process.env.JUDGE0_API_KEY;
      headers['X-RapidAPI-Host'] = process.env.JUDGE0_API_HOST;
    } else {
      headers['X-Auth-Token'] = process.env.JUDGE0_API_KEY;
    }
  }

  const body: Record<string, unknown> = {
    source_code: Buffer.from(sourceCode, 'utf8').toString('base64'),
    language_id: languageId,
    stdin: Buffer.from(stdin || '', 'utf8').toString('base64'),
    cpu_time_limit: 2.0,
    wall_time_limit: 5.0,
    memory_limit: 128000,
    max_processes_and_or_threads: 16,
    enable_network: false,
  };

  if (typeof expectedOutput === 'string') {
    body.expected_output = Buffer.from(expectedOutput, 'utf8').toString('base64');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(`${baseUrl}/submissions?base64_encoded=true&wait=true`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (res.status === 401 || res.status === 403) {
      return {
        available: false,
        provider: 'Judge0',
        statusId: 0,
        status: 'Invalid Compiler API Key',
        stdout: '',
        stderr: '',
        compileOutput: '',
        time: null,
        memory: null,
        message: 'Judge0 rejected the configured API credentials.',
      };
    }

    if (!res.ok) {
      return {
        available: false,
        provider: 'Judge0',
        statusId: 0,
        status: `Judge0 HTTP ${res.status}`,
        stdout: '',
        stderr: '',
        compileOutput: '',
        time: null,
        memory: null,
        message: `Judge0 returned HTTP ${res.status}.`,
      };
    }

    const data = (await res.json()) as Judge0SubmissionResponse;
    if (!data || typeof data !== 'object' || !data.status) {
      return {
        available: false,
        provider: 'Judge0',
        statusId: 0,
        status: 'Invalid Compiler Response',
        stdout: '',
        stderr: '',
        compileOutput: '',
        time: null,
        memory: null,
        message: 'Judge0 returned an invalid response payload.',
      };
    }

    const decode = (val?: string | null) =>
      val ? Buffer.from(val, 'base64').toString('utf8') : '';

    return {
      available: true,
      provider: 'Judge0 (GCC C11)',
      statusId: data.status.id,
      status: data.status.description,
      stdout: decode(data.stdout),
      stderr: decode(data.stderr),
      compileOutput: decode(data.compile_output),
      time: data.time ?? null,
      memory: data.memory ?? null,
      message: data.message || undefined,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      available: false,
      provider: 'Judge0',
      statusId: 0,
      status: isAbort ? 'Judge0 Timeout' : 'Judge0 Unreachable',
      stdout: '',
      stderr: '',
      compileOutput: '',
      time: null,
      memory: null,
      message: isAbort
        ? 'Judge0 compiler timed out.'
        : 'Unable to reach Judge0 API.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Isolated remote GCC C11 sandbox fallback (Wandbox public API).
 * Untrusted student C code is NEVER executed locally on this Express server.
 */
async function executeViaWandbox(sourceCode: string, stdin: string): Promise<CompilerExecResult> {
  const compilerName = (process.env.WANDBOX_C_COMPILER || 'gcc-13.2.0-c').trim();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 14000);
  const startMs = Date.now();

  try {
    const res = await fetch('https://wandbox.org/api/compile.json', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        compiler: compilerName,
        code: sourceCode,
        options: 'c11',
        stdin: stdin || '',
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      return {
        available: false,
        provider: 'Wandbox GCC C11',
        statusId: 0,
        status: `Compiler HTTP ${res.status}`,
        stdout: '',
        stderr: '',
        compileOutput: '',
        time: null,
        memory: null,
        message: `Remote GCC sandbox returned HTTP ${res.status}.`,
      };
    }

    const data = (await res.json()) as WandboxResponse;
    const elapsedSec = ((Date.now() - startMs) / 1000).toFixed(2);
    const compileErrors = (data.compiler_error || data.compiler_message || '').trim();
    const signal = (data.signal || '').trim();
    const exitStatus = String(data.status ?? '').trim();
    const stdout = data.program_output ?? '';
    const stderr = data.program_error ?? '';

    // Compilation failure: compiler_error present with no program execution
    if (compileErrors && exitStatus !== '0' && !stdout && !signal) {
      return {
        available: true,
        provider: `Remote GCC C11 (${compilerName})`,
        statusId: 6,
        status: 'Compilation Error',
        stdout: '',
        stderr: '',
        compileOutput: compileErrors,
        time: elapsedSec,
        memory: null,
      };
    }

    // Check real error in compiler_error even if gcc printed warnings before error
    if (/\berror:/i.test(compileErrors)) {
      return {
        available: true,
        provider: `Remote GCC C11 (${compilerName})`,
        statusId: 6,
        status: 'Compilation Error',
        stdout: '',
        stderr: '',
        compileOutput: compileErrors,
        time: elapsedSec,
        memory: null,
      };
    }

    // Timeout / killed (e.g. infinite loop)
    if (signal === 'SIGKILL' || signal === 'SIGXCPU' || signal === 'Killed') {
      return {
        available: true,
        provider: `Remote GCC C11 (${compilerName})`,
        statusId: 5,
        status: 'Time Limit Exceeded',
        stdout,
        stderr: stderr || `Program terminated due to execution limit (${signal}). Check for infinite loops.`,
        compileOutput: compileErrors,
        time: elapsedSec,
        memory: null,
      };
    }

    // Runtime error (segfault, floating point exception, abort, etc.)
    if (signal || (exitStatus && exitStatus !== '0')) {
      return {
        available: true,
        provider: `Remote GCC C11 (${compilerName})`,
        statusId: 11,
        status: 'Runtime Error',
        stdout,
        stderr: stderr || (signal ? `Terminated by signal: ${signal}` : `Program exited with non-zero status ${exitStatus}.`),
        compileOutput: compileErrors,
        time: elapsedSec,
        memory: null,
      };
    }

    return {
      available: true,
      provider: `Remote GCC C11 (${compilerName})`,
      statusId: 3,
      status: 'Accepted',
      stdout,
      stderr,
      compileOutput: compileErrors,
      time: elapsedSec,
      memory: null,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      available: false,
      provider: 'Wandbox GCC C11',
      statusId: 0,
      status: isAbort ? 'Time Limit Exceeded' : 'Compiler Unreachable',
      stdout: '',
      stderr: '',
      compileOutput: '',
      time: null,
      memory: null,
      message: isAbort
        ? 'The remote C compiler timed out. Please check for infinite loops or retry.'
        : 'Unable to reach any isolated remote C11 compiler service. Your code is still saved safely.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function executeCWithJudge0(
  sourceCode: string,
  stdin: string,
  expectedOutput?: string
): Promise<CompilerExecResult> {
  if (!sourceCode || !sourceCode.trim()) {
    return {
      available: true,
      provider: 'Validation',
      statusId: 0,
      status: 'Empty Source Code',
      stdout: '',
      stderr: 'Please write a C program before clicking Run Code.',
      compileOutput: '',
      time: null,
      memory: null,
    };
  }

  return withCompileSlot(async () => {
    // Primary: Judge0 API (explicitly configured or default CE endpoint)
    const judge0Res = await executeViaJudge0(sourceCode, stdin, expectedOutput);
    if (judge0Res.available) {
      return judge0Res;
    }

    // If user explicitly configured a dedicated Judge0 API key and it failed auth, report clearly first
    const hasCustomJudge0 = Boolean(process.env.JUDGE0_API_KEY);
    if (hasCustomJudge0 && judge0Res.status === 'Invalid Compiler API Key') {
      return judge0Res;
    }

    // Fallback: Isolated remote GCC 13.2.0 C11 compiler (Wandbox)
    const fallbackRes = await executeViaWandbox(sourceCode, stdin);
    if (fallbackRes.available) {
      return fallbackRes;
    }

    return {
      available: false,
      provider: 'Unavailable',
      statusId: 0,
      status: 'Compiler Service Unavailable',
      stdout: '',
      stderr: '',
      compileOutput: '',
      time: null,
      memory: null,
      message: `${judge0Res.message || 'Judge0 unavailable.'} Fallback compiler status: ${fallbackRes.message || 'Unavailable.'}`,
    };
  });
}

export async function evaluateTestCases(
  sourceCode: string,
  testCases: TestCase[]
): Promise<{
  available: boolean;
  provider: string;
  status: string;
  compileOutput: string;
  stderr: string;
  message?: string;
  testResults: TestCaseRunResult[];
  passedCount: number;
  totalCount: number;
  marksAwarded: number;
}> {
  if (!sourceCode.trim()) {
    return {
      available: true,
      provider: 'Validation',
      status: 'No Code Submitted',
      compileOutput: '',
      stderr: '',
      testResults: [],
      passedCount: 0,
      totalCount: testCases.length,
      marksAwarded: 0,
    };
  }

  const results: TestCaseRunResult[] = [];
  let compileOutput = '';
  let stderr = '';
  let overallStatus = 'Accepted';
  let provider = 'Judge0 (GCC C11)';
  let marksAwarded = 0;
  let passedCount = 0;

  for (let i = 0; i < testCases.length; i++) {
    const tc = testCases[i];
    const run = await executeCWithJudge0(sourceCode, tc.input);
    provider = run.provider;

    if (!run.available) {
      return {
        available: false,
        provider: run.provider,
        status: run.status,
        compileOutput: '',
        stderr: '',
        message: run.message,
        testResults: results,
        passedCount,
        totalCount: testCases.length,
        marksAwarded: 0,
      };
    }

    if (run.statusId === 6) {
      compileOutput = run.compileOutput;
      overallStatus = 'Compilation Error';
      for (let j = i; j < testCases.length; j++) {
        results.push({
          index: j + 1,
          passed: false,
          status: 'Compilation Error',
          marksAwarded: 0,
          maxMarks: testCases[j].marksWeight,
          isHidden: testCases[j].isHidden,
          time: run.time,
          memory: run.memory,
        });
      }
      return {
        available: true,
        provider,
        status: overallStatus,
        compileOutput,
        stderr: run.stderr,
        testResults: results,
        passedCount: 0,
        totalCount: testCases.length,
        marksAwarded: 0,
      };
    }

    const actual = normalizeOutputForCompare(run.stdout);
    const expected = normalizeOutputForCompare(tc.expectedOutput);
    const isAccepted = run.statusId === 3 && actual === expected;

    if (isAccepted) {
      passedCount += 1;
      marksAwarded += tc.marksWeight;
    } else if (overallStatus === 'Accepted') {
      overallStatus = run.statusId === 3 ? 'Wrong Answer' : run.status;
      if (run.stderr) stderr = run.stderr;
    }

    results.push({
      index: i + 1,
      passed: isAccepted,
      status: run.statusId === 3 ? (isAccepted ? 'Passed' : 'Wrong Answer') : run.status,
      marksAwarded: isAccepted ? tc.marksWeight : 0,
      maxMarks: tc.marksWeight,
      isHidden: tc.isHidden,
      time: run.time,
      memory: run.memory,
    });
  }

  return {
    available: true,
    provider,
    status: overallStatus,
    compileOutput,
    stderr,
    testResults: results,
    passedCount,
    totalCount: testCases.length,
    marksAwarded: Number(marksAwarded.toFixed(2)),
  };
}
