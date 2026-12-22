import * as XLSX from 'xlsx';
import { AdminQuestion, ResultRecord, StudentRecord } from '../types.ts';

function neutralizeFormula(val: unknown): string {
  const str = String(val ?? '');
  return /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportRowsToExcel(rows: Record<string, unknown>[], sheetName: string, filename: string): void {
  const safeRows = rows.map((row) => {
    const out: Record<string, string | number | boolean> = {};
    for (const [k, v] of Object.entries(row)) {
      if (typeof v === 'number' || typeof v === 'boolean') {
        out[k] = v;
      } else {
        out[k] = neutralizeFormula(v);
      }
    }
    return out;
  });
  const ws = XLSX.utils.json_to_sheet(safeRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  const outBuf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  downloadBlob(
    new Blob([outBuf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`
  );
}

export function exportRowsToCsv(rows: Record<string, unknown>[], filename: string): void {
  if (rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    const s = neutralizeFormula(v).replace(/"/g, '""');
    return `"${s}"`;
  };
  const lines = [headers.map(esc).join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => esc(row[h])).join(','));
  }
  downloadBlob(
    new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' }),
    filename.endsWith('.csv') ? filename : `${filename}.csv`
  );
}

export function formatStudentsForExport(students: StudentRecord[]): Record<string, unknown>[] {
  return students.map((s) => ({
    'Student ID': s.studentCode,
    'Full Name': s.fullName,
    'Register Number': s.registerNumber,
    Department: s.department,
    Year: s.yearOfStudy,
    Section: s.section,
    Email: s.email || '',
    'Account Status': s.accountStatus,
    'Exam Status': s.examStatus || 'not_started',
    'Final Score': s.finalScore ?? '',
    'Registered At': new Date(s.createdAt).toLocaleString(),
  }));
}

export function formatResultsForExport(results: ResultRecord[]): Record<string, unknown>[] {
  return results.map((r, idx) => ({
    Rank: idx + 1,
    'Student ID': r.studentCode,
    'Full Name': r.studentName,
    'Register Number': r.registerNumber,
    Department: r.department,
    Year: r.yearOfStudy,
    Section: r.section,
    'Section A (MCQ)': r.sectionAMarks,
    'Section B (Coding)': r.sectionBMarks,
    'Section C (Output)': r.sectionCMarks,
    'Raw Score': r.rawScore,
    'Raw Max': r.rawMax,
    'Manual Adjustment': r.manualAdjustment,
    'Percentage (%)': r.finalScore.toFixed(2),
    Status: r.passed ? 'PASS' : 'NOT PASSED',
    'Submitted At': new Date(r.submittedAt).toLocaleString(),
  }));
}

export function formatQuestionsForExport(questions: AdminQuestion[]): Record<string, unknown>[] {
  return questions.map((q) => ({
    'Question Number': q.questionNumber,
    Section: q.section,
    Type: q.type,
    Title: q.title,
    Prompt: q.prompt,
    'Code Snippet': q.codeSnippet || '',
    Marks: q.marks,
    'Option A': q.options?.find((o) => o.key === 'A')?.text || '',
    'Option B': q.options?.find((o) => o.key === 'B')?.text || '',
    'Option C': q.options?.find((o) => o.key === 'C')?.text || '',
    'Option D': q.options?.find((o) => o.key === 'D')?.text || '',
    'Correct Answer': q.correctAnswer || '',
    'Acceptable Answers': (q.acceptableAnswers || []).join(' | '),
    'Sample Input': q.sampleInput || '',
    'Sample Output': q.sampleOutput || '',
    Published: q.published ? 'YES' : 'NO',
  }));
}

export async function parseQuestionsSpreadsheet(file: File): Promise<Partial<AdminQuestion>[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);

  return rows.map((row) => {
    const rawSec = String(row.Section || row.section || 'A').trim().toUpperCase();
    const sec = (['A', 'B', 'C'].includes(rawSec) ? rawSec : 'A') as 'A' | 'B' | 'C';
    const rawType = String(row.Type || row.type || '').trim().toLowerCase();
    const type = (['mcq', 'programming', 'predict_output'].includes(rawType)
      ? rawType
      : sec === 'A'
        ? 'mcq'
        : sec === 'B'
          ? 'programming'
          : 'predict_output') as AdminQuestion['type'];

    const options =
      type === 'mcq' || type === 'predict_output'
        ? [
            { key: 'A' as const, text: String(row['Option A'] || row.optionA || '') },
            { key: 'B' as const, text: String(row['Option B'] || row.optionB || '') },
            { key: 'C' as const, text: String(row['Option C'] || row.optionC || '') },
            { key: 'D' as const, text: String(row['Option D'] || row.optionD || '') },
          ].filter((o) => o.text)
        : [];

    const acceptableRaw = String(row['Acceptable Answers'] || row.acceptableAnswers || '');
    const acceptableAnswers = acceptableRaw
      ? acceptableRaw.split('|').map((s) => s.trim()).filter(Boolean)
      : row['Correct Answer']
        ? [String(row['Correct Answer']).trim()]
        : [];

    return {
      questionNumber: Number(row['Question Number'] || row.questionNumber) || undefined,
      section: sec,
      type,
      title: String(row.Title || row.title || '').trim(),
      prompt: String(row.Prompt || row.prompt || '').trim(),
      codeSnippet: String(row['Code Snippet'] || row.codeSnippet || ''),
      marks: Number(row.Marks || row.marks) || 2,
      options,
      correctAnswer: String(row['Correct Answer'] || row.correctAnswer || '').trim(),
      acceptableAnswers,
      sampleInput: String(row['Sample Input'] || row.sampleInput || ''),
      sampleOutput: String(row['Sample Output'] || row.sampleOutput || ''),
    };
  });
}
