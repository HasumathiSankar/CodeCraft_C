import { FormEvent, useMemo, useState } from 'react';
import { Code2, Download, RefreshCw, Search, SlidersHorizontal, X } from 'lucide-react';
import { apiFetch } from '../../services/api.ts';
import { CodeSubmissionRecord, ExaminationSettings, ResultRecord } from '../../types.ts';
import { exportRowsToCsv, exportRowsToExcel, formatResultsForExport } from '../../utils/exportUtils.ts';

interface AdminResultsTabProps {
  results: ResultRecord[];
  submissions: CodeSubmissionRecord[];
  settings: ExaminationSettings;
  onRefresh: () => void;
}

export function AdminResultsTab({ results, submissions, settings, onRefresh }: AdminResultsTabProps) {
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [adjusting, setAdjusting] = useState<ResultRecord | null>(null);
  const [adjustValue, setAdjustValue] = useState('0');
  const [adjustReason, setAdjustReason] = useState('');
  const [viewingCode, setViewingCode] = useState<ResultRecord | null>(null);
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return results;
    return results.filter(
      (r) =>
        r.studentName.toLowerCase().includes(q) ||
        r.registerNumber.toLowerCase().includes(q) ||
        r.department.toLowerCase().includes(q)
    );
  }, [results, search]);

  const passPct =
    results.length > 0
      ? ((results.filter((r) => r.passed).length / results.length) * 100).toFixed(2)
      : '0.00';

  async function handleReevaluate(r: ResultRecord) {
    setError('');
    try {
      await apiFetch(`/api/admin/results/${r.attemptId}/reevaluate`, { method: 'POST' });
      setFeedback(`Re-evaluated submission for ${r.studentName} (${r.registerNumber}).`);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Re-evaluation failed.');
    }
  }

  async function handleToggleLeaderboard() {
    setError('');
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({ leaderboardPublished: !settings.leaderboardPublished }),
      });
      setFeedback(
        !settings.leaderboardPublished
          ? 'Public leaderboard is now PUBLISHED.'
          : 'Public leaderboard is now HIDDEN.'
      );
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to toggle leaderboard.');
    }
  }

  async function handleSaveAdjustment(e: FormEvent) {
    e.preventDefault();
    if (!adjusting) return;
    setBusy(true);
    setError('');
    try {
      await apiFetch(`/api/admin/results/${adjusting.id}/adjust`, {
        method: 'PUT',
        body: JSON.stringify({
          manualAdjustment: Number(adjustValue),
          reason: adjustReason.trim(),
        }),
      });
      setFeedback(`Applied manual score adjustment for ${adjusting.studentName}. Action recorded in audit trail.`);
      setAdjusting(null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Score adjustment failed.');
    } finally {
      setBusy(false);
    }
  }

  const studentSubs = viewingCode
    ? submissions.filter((s) => s.attemptId === viewingCode.attemptId)
    : [];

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

      <div className="bg-white border border-[#102C54]/12 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <div className="relative">
            <Search className="w-4 h-4 text-[#102C54]/45 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student or register no"
              className="pl-9 pr-3 py-2 text-xs border border-[#102C54]/20 rounded-md w-64"
            />
          </div>
          <span className="text-xs text-[#102C54]/70 tabular-nums">
            Total Results: <strong className="text-[#102C54]">{results.length}</strong> · Pass Rate:{' '}
            <strong className="text-[#741B35]">{passPct}%</strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleToggleLeaderboard}
            className={`px-3 py-2 text-xs font-semibold rounded-md cursor-pointer ${
              settings.leaderboardPublished
                ? 'bg-[#741B35] text-white'
                : 'bg-[#102C54] text-white'
            }`}
          >
            {settings.leaderboardPublished ? 'Hide Leaderboard' : 'Publish Leaderboard'}
          </button>
          <button
            onClick={() => exportRowsToExcel(formatResultsForExport(filtered), 'Results', 'CodeCraftC_Results.xlsx')}
            className="px-3 py-2 text-xs font-semibold border border-[#102C54]/20 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Excel
          </button>
          <button
            onClick={() => exportRowsToCsv(formatResultsForExport(filtered), 'CodeCraftC_Results.csv')}
            className="px-3 py-2 text-xs font-semibold border border-[#102C54]/20 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
        </div>
      </div>

      <div className="bg-white border border-[#102C54]/12 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#FFFDF5] border-b border-[#102C54]/10 text-[#102C54]/65">
              <tr>
                <th className="py-3 px-4 text-left font-semibold">Student</th>
                <th className="py-3 px-4 text-left font-semibold">Register No</th>
                <th className="py-3 px-4 text-right font-semibold">Sec A</th>
                <th className="py-3 px-4 text-right font-semibold">Sec B</th>
                <th className="py-3 px-4 text-right font-semibold">Sec C</th>
                <th className="py-3 px-4 text-right font-semibold">Raw Score</th>
                <th className="py-3 px-4 text-right font-semibold">Percentage (%)</th>
                <th className="py-3 px-4 text-left font-semibold">Status</th>
                <th className="py-3 px-4 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#102C54]/8">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-[#102C54]/55">
                    No finalized examination results yet.
                  </td>
                </tr>
              ) : (
                filtered.map((r) => (
                  <tr key={r.id} className="hover:bg-[#FFFDF5]/60">
                    <td className="py-3 px-4 font-medium text-[#102C54] whitespace-nowrap">{r.studentName}</td>
                    <td className="py-3 px-4 font-mono text-[#102C54]/75 whitespace-nowrap">{r.registerNumber}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{r.sectionAMarks.toFixed(1)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{r.sectionBMarks.toFixed(1)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{r.sectionCMarks.toFixed(1)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#102C54]/80">
                      {r.rawScore.toFixed(1)}/{r.rawMax}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-[#102C54]">
                      {r.finalScore.toFixed(2)}%
                      {r.manualAdjustment !== 0 && (
                        <span className="text-[10px] text-[#741B35] ml-1">
                          ({r.manualAdjustment > 0 ? '+' : ''}
                          {r.manualAdjustment})
                        </span>
                      )}
                    </td>
                    <td className={`py-3 px-4 font-semibold whitespace-nowrap ${r.passed ? 'text-emerald-700' : 'text-[#741B35]'}`}>
                      {r.passed ? 'PASS' : 'NOT PASSED'}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          title="View C Code Submissions"
                          onClick={() => setViewingCode(r)}
                          className="p-1.5 rounded hover:bg-[#102C54]/10 text-[#102C54] cursor-pointer"
                        >
                          <Code2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          title="Re-evaluate"
                          onClick={() => handleReevaluate(r)}
                          className="p-1.5 rounded hover:bg-[#102C54]/10 text-[#102C54] cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                        <button
                          title="Manual Score Adjustment"
                          onClick={() => {
                            setAdjusting(r);
                            setAdjustValue(String(r.manualAdjustment || 0));
                            setAdjustReason(r.adjustmentReason || '');
                          }}
                          className="p-1.5 rounded hover:bg-[#741B35]/15 text-[#741B35] cursor-pointer"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Manual Adjustment Modal */}
      {adjusting && (
        <div className="fixed inset-0 z-50 bg-[#0B1F3D]/65 flex items-center justify-center p-4">
          <form onSubmit={handleSaveAdjustment} className="bg-white rounded-xl max-w-md w-full p-6 border border-[#102C54]/20 space-y-4">
            <h3 className="font-serif text-xl font-bold text-[#102C54]">Manual Score Adjustment</h3>
            <p className="text-xs text-[#102C54]/75">
              Student: <strong>{adjusting.studentName}</strong> ({adjusting.registerNumber}) · Base normalized score:{' '}
              <span className="font-mono">{((adjusting.rawScore / adjusting.rawMax) * 100).toFixed(2)}</span>
            </p>
            <div>
              <label className="block text-xs font-semibold mb-1">Adjustment Delta (marks out of 100)</label>
              <input
                type="number"
                step="0.25"
                required
                value={adjustValue}
                onChange={(e) => setAdjustValue(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-[#102C54]/20 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Documented Reason (Required for Audit Trail) *</label>
              <textarea
                rows={3}
                required
                minLength={4}
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder="Explain the authorized correction..."
                className="w-full px-3 py-2 text-xs border border-[#102C54]/20 rounded-md"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAdjusting(null)} className="px-4 py-2 text-xs border border-[#102C54]/20 rounded-md cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold bg-[#741B35] text-white rounded-md cursor-pointer">
                {busy ? 'Saving...' : 'Apply Adjustment'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Code Submissions Viewer Modal */}
      {viewingCode && (
        <div className="fixed inset-0 z-50 bg-[#0B1F3D]/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-3xl w-full max-h-[85vh] overflow-y-auto p-6 border border-[#102C54]/20 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-serif text-xl font-bold text-[#102C54]">Programming Submissions</h3>
                <p className="text-xs text-[#102C54]/65">
                  {viewingCode.studentName} · {viewingCode.registerNumber}
                </p>
              </div>
              <button onClick={() => setViewingCode(null)} className="cursor-pointer"><X className="w-4 h-4" /></button>
            </div>

            {studentSubs.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#102C54]/55">
                No evaluated C code submissions recorded for this attempt.
              </div>
            ) : (
              <div className="space-y-4">
                {studentSubs.map((sub) => (
                  <div key={sub.id} className="border border-[#102C54]/15 rounded-lg overflow-hidden">
                    <div className="px-4 py-2.5 bg-[#FFFDF5] border-b border-[#102C54]/10 flex flex-wrap justify-between text-xs">
                      <span className="font-mono font-semibold text-[#102C54]">{sub.questionId}</span>
                      <span>
                        {sub.status} · {sub.passedTestCases}/{sub.totalTestCases} cases ·{' '}
                        <strong className="font-mono">{sub.marksAwarded.toFixed(2)} marks</strong>
                      </span>
                    </div>
                    <pre className="p-4 bg-[#0B1F3D] text-[#FFFDF5] font-mono text-xs overflow-x-auto">
                      {sub.sourceCode}
                    </pre>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
