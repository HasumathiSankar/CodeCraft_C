import { ChangeEvent, FormEvent, useMemo, useRef, useState } from 'react';
import { Download, Edit3, Eye, Plus, Trash2, Upload, X } from 'lucide-react';
import { apiFetch } from '../../services/api.ts';
import { AdminQuestion, ExaminationSettings, QuestionSection, QuestionType, TestCase } from '../../types.ts';
import {
  exportRowsToCsv,
  exportRowsToExcel,
  formatQuestionsForExport,
  parseQuestionsSpreadsheet,
} from '../../utils/exportUtils.ts';

interface AdminQuestionsTabProps {
  questions: AdminQuestion[];
  settings?: ExaminationSettings;
  onRefresh: () => void;
}

const emptyQuestion = (): Partial<AdminQuestion> => ({
  section: 'A',
  type: 'mcq',
  title: '',
  prompt: '',
  codeSnippet: '',
  marks: 2,
  options: [
    { key: 'A', text: '' },
    { key: 'B', text: '' },
    { key: 'C', text: '' },
    { key: 'D', text: '' },
  ],
  correctAnswer: 'A',
  acceptableAnswers: [],
  caseSensitive: false,
  sampleInput: '',
  sampleOutput: '',
  testCases: [],
  published: true,
});

export function AdminQuestionsTab({ questions, settings, onRefresh }: AdminQuestionsTabProps) {
  const [sectionFilter, setSectionFilter] = useState<'ALL' | QuestionSection>('ALL');
  const [editing, setEditing] = useState<Partial<AdminQuestion> | null>(null);
  const [previewing, setPreviewing] = useState<AdminQuestion | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminQuestion | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [acceptableText, setAcceptableText] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const publishedQuestions = questions.filter((q) => q.published);
  const publishedCount = publishedQuestions.length;
  const rawTotal = publishedQuestions.reduce((s, q) => s + q.marks, 0);
  const approvedCount = settings?.approvedQuestionCount || 50;
  const approvedTotal = settings?.approvedTotalMarks || 100;
  const fullBankTotal = questions.reduce((s, q) => s + q.marks, 0);

  const activeSecA = publishedQuestions.filter((q) => q.section === 'A').reduce((s, q) => s + q.marks, 0);
  const activeSecB = publishedQuestions.filter((q) => q.section === 'B').reduce((s, q) => s + q.marks, 0);
  const activeSecC = publishedQuestions.filter((q) => q.section === 'C').reduce((s, q) => s + q.marks, 0);
  const secACount = questions.filter((q) => q.section === 'A').length;
  const secBCount = questions.filter((q) => q.section === 'B').length;
  const secCCount = questions.filter((q) => q.section === 'C').length;

  const mismatchWarning = publishedCount !== approvedCount || rawTotal !== approvedTotal;

  const filtered = useMemo(() => {
    return sectionFilter === 'ALL' ? questions : questions.filter((q) => q.section === sectionFilter);
  }, [questions, sectionFilter]);

  function openNew() {
    setIsNew(true);
    setEditing(emptyQuestion());
    setAcceptableText('');
    setError('');
  }

  function openEdit(q: AdminQuestion) {
    setIsNew(false);
    setEditing({ ...q, options: q.options?.length ? q.options : emptyQuestion().options, testCases: q.testCases ? [...q.testCases] : [] });
    setAcceptableText((q.acceptableAnswers || []).join(' | '));
    setError('');
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    setError('');
    try {
      const payload = {
        ...editing,
        acceptableAnswers: acceptableText
          ? acceptableText.split('|').map((s) => s.trim()).filter(Boolean)
          : editing.correctAnswer
            ? [editing.correctAnswer]
            : [],
      };
      if (isNew) {
        await apiFetch('/api/admin/questions', { method: 'POST', body: JSON.stringify(payload) });
        setFeedback('Added new question to bank.');
      } else {
        await apiFetch(`/api/admin/questions/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        setFeedback(`Updated question Q${editing.questionNumber}.`);
      }
      setEditing(null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save question.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(q: AdminQuestion) {
    setDeleteTarget(q);
  }

  async function confirmDeleteQuestion() {
    if (!deleteTarget) return;
    try {
      await apiFetch(`/api/admin/questions/${deleteTarget.id}`, { method: 'DELETE' });
      setFeedback(`Deleted Q${deleteTarget.questionNumber}.`);
      setDeleteTarget(null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  }

  async function handleImport(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const rows = await parseQuestionsSpreadsheet(file);
      const res = await apiFetch<{ imported: number }>('/api/admin/questions/import', {
        method: 'POST',
        body: JSON.stringify({ questions: rows }),
      });
      setFeedback(`Imported ${res.imported} questions from ${file.name}.`);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Spreadsheet import failed.');
    } finally {
      e.target.value = '';
    }
  }

  function addTestCase() {
    if (!editing) return;
    const tc: TestCase = {
      id: `tc-${Date.now()}`,
      input: '',
      expectedOutput: '',
      marksWeight: 1,
      isHidden: true,
    };
    setEditing({ ...editing, testCases: [...(editing.testCases || []), tc] });
  }

  function updateTestCase(idx: number, patch: Partial<TestCase>) {
    if (!editing) return;
    const list = [...(editing.testCases || [])];
    list[idx] = { ...list[idx], ...patch };
    setEditing({ ...editing, testCases: list });
  }

  function removeTestCase(idx: number) {
    if (!editing) return;
    const list = [...(editing.testCases || [])];
    list.splice(idx, 1);
    setEditing({ ...editing, testCases: list });
  }

  return (
    <div className="space-y-5">
      {feedback && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex justify-between">
          <span>{feedback}</span>
          <button onClick={() => setFeedback('')} className="cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
      )}
      {error && (
        <div className="p-3 rounded-lg bg-[#741B35]/10 border border-[#741B35]/25 text-xs text-[#741B35]">{error}</div>
      )}

      {/* Paper Validation & Mark Distribution Banner */}
      <div className="bg-white border border-[#102C54]/12 rounded-lg p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="text-xs space-y-1">
            <div className="font-semibold text-[#102C54]">
              Active Examination:{' '}
              <span className={mismatchWarning ? 'text-[#741B35]' : 'text-emerald-700'}>
                {publishedCount} / {approvedCount} Published Questions
              </span>{' '}
              · Active Total Marks:{' '}
              <span className="font-mono font-bold tabular-nums">
                {rawTotal} / {approvedTotal}
              </span>
            </div>
            <p className="text-[#102C54]/65">
              Sec A (MCQ): <strong className="font-mono">{activeSecA}</strong>/50 · Sec B (Coding):{' '}
              <strong className="font-mono">{activeSecB}</strong>/20 · Sec C (Output):{' '}
              <strong className="font-mono">{activeSecC}</strong>/30 ={' '}
              <strong className="font-mono">{rawTotal}</strong>/{approvedTotal} marks
              {fullBankTotal !== rawTotal && (
                <>
                  {' '}· Full Bank ({questions.length}q): <strong className="font-mono">{fullBankTotal}</strong> marks
                </>
              )}
            </p>
            {mismatchWarning && (
              <p className="text-[#741B35] font-semibold">
                Warning: Published questions ({publishedCount}q / {rawTotal}m) do not match the configured examination paper ({approvedCount}q / {approvedTotal}m).
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input ref={fileRef} type="file" accept=".csv,.xlsx,.xls" onChange={handleImport} className="hidden" />
            <button
              onClick={() => fileRef.current?.click()}
              className="px-3 py-2 text-xs font-semibold border border-[#102C54]/20 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" /> Import CSV/Excel
            </button>
            <button
              onClick={() => exportRowsToExcel(formatQuestionsForExport(questions), 'QuestionBank', 'CodeCraftC_QuestionBank.xlsx')}
              className="px-3 py-2 text-xs font-semibold border border-[#102C54]/20 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Export Excel
            </button>
            <button
              onClick={() => exportRowsToCsv(formatQuestionsForExport(questions), 'CodeCraftC_QuestionBank.csv')}
              className="px-3 py-2 text-xs font-semibold border border-[#102C54]/20 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
            <button
              onClick={openNew}
              className="px-3.5 py-2 text-xs font-semibold bg-[#102C54] text-white rounded-md inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Question
            </button>
          </div>
        </div>

      </div>

      {/* Section Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F5F1E3] rounded-lg w-fit">
        {(['ALL', 'A', 'B', 'C'] as const).map((sec) => (
          <button
            key={sec}
            onClick={() => setSectionFilter(sec)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              sectionFilter === sec ? 'bg-white text-[#102C54] shadow-sm' : 'text-[#102C54]/65 hover:text-[#102C54]'
            }`}
          >
            {sec === 'ALL'
              ? `All (${questions.length})`
              : sec === 'A'
                ? `Section A (${secACount})`
                : sec === 'B'
                  ? `Section B (${secBCount})`
                  : `Section C (${secCCount})`}
          </button>
        ))}
      </div>

      {/* Questions Table */}
      <div className="bg-white border border-[#102C54]/12 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#FFFDF5] border-b border-[#102C54]/10 text-[#102C54]/65">
              <tr>
                <th className="py-3 px-4 text-left font-semibold">Q#</th>
                <th className="py-3 px-4 text-left font-semibold">Section</th>
                <th className="py-3 px-4 text-left font-semibold">Type</th>
                <th className="py-3 px-4 text-left font-semibold">Title</th>
                <th className="py-3 px-4 text-right font-semibold">Marks</th>
                <th className="py-3 px-4 text-left font-semibold">Key / Cases</th>
                <th className="py-3 px-4 text-left font-semibold">Status</th>
                <th className="py-3 px-4 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#102C54]/8">
              {filtered.map((q) => (
                <tr key={q.id} className="hover:bg-[#FFFDF5]/60">
                  <td className="py-2.5 px-4 font-mono font-semibold tabular-nums">{q.questionNumber}</td>
                  <td className="py-2.5 px-4 font-semibold text-[#741B35]">Sec {q.section}</td>
                  <td className="py-2.5 px-4 text-[#102C54]/75 capitalize">{q.type.replace('_', ' ')}</td>
                  <td className="py-2.5 px-4 font-medium text-[#102C54] max-w-xs truncate">{q.title}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{q.marks}</td>
                  <td className="py-2.5 px-4 font-mono text-[11px] text-[#102C54]/70 max-w-[160px] truncate">
                    {q.type === 'programming'
                      ? `${q.testCases?.length || 0} test cases`
                      : q.correctAnswer || '—'}
                  </td>
                  <td className={`py-2.5 px-4 font-semibold whitespace-nowrap ${q.published ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {q.published ? 'Published' : 'Draft'}
                  </td>
                  <td className="py-2.5 px-4 text-right whitespace-nowrap">
                    <button
                      title="Preview formatted question"
                      onClick={() => setPreviewing(q)}
                      className="p-1.5 rounded hover:bg-[#102C54]/10 text-[#102C54] cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => openEdit(q)} className="p-1.5 rounded hover:bg-[#102C54]/10 text-[#102C54] cursor-pointer">
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => handleDelete(q)} className="p-1.5 rounded hover:bg-[#741B35]/15 text-[#741B35] cursor-pointer">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Question Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-[#0B1F3D]/70 flex items-center justify-center p-4 overflow-y-auto">
          <form onSubmit={handleSave} className="bg-white rounded-xl max-w-2xl w-full p-6 border border-[#102C54]/20 space-y-4 my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-xl font-bold text-[#102C54]">
                {isNew ? 'Add New Question' : `Edit Q${editing.questionNumber}`}
              </h3>
              <button type="button" onClick={() => setEditing(null)} className="cursor-pointer"><X className="w-4 h-4" /></button>
            </div>

            <div className="grid sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-semibold mb-1">Section</label>
                <select
                  value={editing.section}
                  onChange={(e) => {
                    const sec = e.target.value as QuestionSection;
                    const t: QuestionType =
                      sec === 'A' ? 'mcq' : sec === 'B' ? 'programming' : 'predict_output';
                    setEditing({ ...editing, section: sec, type: t, marks: 2 });
                  }}
                  className="w-full px-2.5 py-2 text-xs border border-[#102C54]/20 rounded bg-white"
                >
                  <option value="A">Section A (MCQ)</option>
                  <option value="B">Section B (Coding)</option>
                  <option value="C">Section C (Output)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">Type</label>
                <select
                  value={editing.type}
                  onChange={(e) => setEditing({ ...editing, type: e.target.value as QuestionType })}
                  className="w-full px-2.5 py-2 text-xs border border-[#102C54]/20 rounded bg-white"
                >
                  <option value="mcq">MCQ</option>
                  <option value="programming">Programming</option>
                  <option value="predict_output">Output Prediction</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">Marks</label>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  value={editing.marks ?? 1}
                  onChange={(e) => setEditing({ ...editing, marks: Number(e.target.value) })}
                  className="w-full px-2.5 py-2 text-xs border border-[#102C54]/20 rounded"
                />
              </div>
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={editing.published !== false}
                    onChange={(e) => setEditing({ ...editing, published: e.target.checked })}
                  />
                  Published
                </label>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold mb-1">Title *</label>
              <input
                required
                value={editing.title || ''}
                onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-[#102C54]/20 rounded"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold mb-1">Question Prompt *</label>
              <textarea
                required
                rows={3}
                value={editing.prompt || ''}
                onChange={(e) => setEditing({ ...editing, prompt: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-[#102C54]/20 rounded"
              />
            </div>

            {editing.type === 'predict_output' && (
              <div>
                <label className="block text-[11px] font-semibold mb-1">C Code Snippet</label>
                <textarea
                  rows={5}
                  value={editing.codeSnippet || ''}
                  onChange={(e) => setEditing({ ...editing, codeSnippet: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono border border-[#102C54]/20 rounded"
                />
              </div>
            )}

            {(editing.type === 'mcq' || editing.type === 'predict_output') && (
              <div className="space-y-2">
                <div className="text-[11px] font-semibold">Options (A–D)</div>
                {(['A', 'B', 'C', 'D'] as const).map((key) => {
                  const current = editing.options?.find((o) => o.key === key)?.text || '';
                  return (
                    <div key={key} className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold w-5">{key}</span>
                      <input
                        value={current}
                        onChange={(e) => {
                          const opts = (['A', 'B', 'C', 'D'] as const).map((k) => ({
                            key: k,
                            text: k === key ? e.target.value : editing.options?.find((o) => o.key === k)?.text || '',
                          }));
                          setEditing({ ...editing, options: opts });
                        }}
                        className="flex-1 px-2.5 py-1.5 text-xs border border-[#102C54]/20 rounded"
                      />
                    </div>
                  );
                })}
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Correct Option</label>
                  <select
                    value={editing.correctAnswer || 'A'}
                    onChange={(e) => setEditing({ ...editing, correctAnswer: e.target.value })}
                    className="px-3 py-1.5 text-xs border border-[#102C54]/20 rounded bg-white"
                  >
                    <option value="A">A</option><option value="B">B</option><option value="C">C</option><option value="D">D</option>
                  </select>
                </div>
              </div>
            )}

            {editing.type === 'programming' && (
              <div className="space-y-3">
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Sample Input</label>
                    <textarea
                      rows={2}
                      value={editing.sampleInput || ''}
                      onChange={(e) => setEditing({ ...editing, sampleInput: e.target.value })}
                      className="w-full px-2.5 py-1.5 text-xs font-mono border border-[#102C54]/20 rounded"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Sample Output</label>
                    <textarea
                      rows={2}
                      value={editing.sampleOutput || ''}
                      onChange={(e) => setEditing({ ...editing, sampleOutput: e.target.value })}
                      className="w-full px-2.5 py-1.5 text-xs font-mono border border-[#102C54]/20 rounded"
                    />
                  </div>
                </div>

                <div className="border-t border-[#102C54]/10 pt-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#741B35]">Hidden &amp; Sample Test Cases</span>
                    <button
                      type="button"
                      onClick={addTestCase}
                      className="px-2.5 py-1 text-[11px] font-semibold border border-[#102C54]/20 rounded cursor-pointer"
                    >
                      + Add Test Case
                    </button>
                  </div>
                  {(editing.testCases || []).map((tc, idx) => (
                    <div key={tc.id} className="grid grid-cols-12 gap-2 items-center bg-[#FFFDF5] p-2 rounded border border-[#102C54]/10">
                      <input
                        value={tc.input}
                        onChange={(e) => updateTestCase(idx, { input: e.target.value })}
                        placeholder="stdin"
                        className="col-span-4 px-2 py-1 text-[11px] font-mono border border-[#102C54]/20 rounded bg-white"
                      />
                      <input
                        value={tc.expectedOutput}
                        onChange={(e) => updateTestCase(idx, { expectedOutput: e.target.value })}
                        placeholder="expected output"
                        className="col-span-4 px-2 py-1 text-[11px] font-mono border border-[#102C54]/20 rounded bg-white"
                      />
                      <input
                        type="number"
                        step="0.5"
                        value={tc.marksWeight}
                        onChange={(e) => updateTestCase(idx, { marksWeight: Number(e.target.value) })}
                        className="col-span-2 px-2 py-1 text-[11px] font-mono border border-[#102C54]/20 rounded bg-white"
                      />
                      <label className="col-span-1 text-[10px] flex items-center justify-center" title="Hidden">
                        <input
                          type="checkbox"
                          checked={tc.isHidden}
                          onChange={(e) => updateTestCase(idx, { isHidden: e.target.checked })}
                        />
                      </label>
                      <button type="button" onClick={() => removeTestCase(idx)} className="col-span-1 text-[#741B35] flex justify-center cursor-pointer">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-[#102C54]/10">
              <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 text-xs border border-[#102C54]/20 rounded-md cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold bg-[#102C54] text-white rounded-md cursor-pointer">
                {busy ? 'Saving...' : 'Save Question'}
              </button>
            </div>
          </form>
        </div>
      )}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-[#0B1F3D]/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 border border-[#741B35]/35 shadow-xl space-y-4">
            <h3 className="font-serif text-xl font-bold text-[#741B35]">Confirm Question Deletion</h3>
            <p className="text-xs text-[#102C54]/80 leading-relaxed">
              Delete <strong>Q{deleteTarget.questionNumber}: {deleteTarget.title}</strong> from the question bank?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs border border-[#102C54]/20 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteQuestion}
                className="px-4 py-2 text-xs font-semibold bg-[#741B35] hover:bg-[#561226] text-white rounded-md cursor-pointer"
              >
                Delete Question
              </button>
            </div>
          </div>
        </div>
      )}
      {previewing && (
        <div className="fixed inset-0 z-50 bg-[#0B1F3D]/70 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl max-w-2xl w-full border border-[#102C54]/20 shadow-xl overflow-hidden my-8">
            <div className="px-6 py-4 bg-[#FFFDF5] border-b border-[#102C54]/10 flex items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="font-mono text-xs font-semibold text-[#FFFDF5] bg-[#102C54] px-2.5 py-1 rounded">
                  Q{previewing.questionNumber}
                </span>
                <span className="text-xs font-semibold text-[#741B35]">
                  Section {previewing.section} ·{' '}
                  {previewing.type === 'mcq'
                    ? 'Multiple Choice'
                    : previewing.type === 'predict_output'
                      ? 'Output Prediction'
                      : 'Write C Program (C11)'}
                </span>
                <span className="font-mono text-xs font-semibold text-[#102C54]">{previewing.marks} marks</span>
                <span
                  className={`text-[11px] font-semibold ${
                    previewing.published ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {previewing.published ? '· Published' : '· Draft'}
                </span>
              </div>
              <button type="button" onClick={() => setPreviewing(null)} className="cursor-pointer">
                <X className="w-4 h-4 text-[#102C54]" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <h3 className="font-serif text-xl font-bold text-[#102C54]">{previewing.title}</h3>
                <p className="text-sm text-[#102C54]/85 mt-2 whitespace-pre-wrap">{previewing.prompt}</p>
              </div>
              {previewing.codeSnippet && (
                <pre className="p-4 rounded-lg bg-[#0B1F3D] text-[#FFFDF5] font-mono text-xs sm:text-sm leading-relaxed overflow-x-auto border border-[#102C54]">
                  <code>{previewing.codeSnippet}</code>
                </pre>
              )}
              {previewing.options && previewing.options.length > 0 && (
                <div className="space-y-2">
                  {previewing.options.map((opt) => {
                    const isKey = previewing.correctAnswer?.toUpperCase() === opt.key;
                    return (
                      <div
                        key={opt.key}
                        className={`p-3 rounded-lg border text-sm font-mono flex items-center justify-between gap-2 ${
                          isKey
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                            : 'bg-white border-[#102C54]/15 text-[#102C54]'
                        }`}
                      >
                        <span>
                          <strong className="mr-2">{opt.key}.</strong>
                          <span className={previewing.type === 'mcq' ? 'font-sans' : 'whitespace-pre-wrap'}>
                            {opt.text}
                          </span>
                        </span>
                        {isKey && (
                          <span className="text-[11px] font-sans font-semibold text-emerald-800">Answer Key</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="flex justify-end pt-2 border-t border-[#102C54]/10">
                <button
                  type="button"
                  onClick={() => setPreviewing(null)}
                  className="px-4 py-2 text-xs font-semibold bg-[#102C54] text-white rounded-md cursor-pointer"
                >
                  Close Preview
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
