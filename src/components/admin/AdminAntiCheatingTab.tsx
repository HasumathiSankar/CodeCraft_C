import { FormEvent, useMemo, useState } from 'react';
import { Eye, ShieldAlert, X } from 'lucide-react';
import { apiFetch } from '../../services/api.ts';
import { ViolationRecord } from '../../types.ts';

interface AdminAntiCheatingTabProps {
  violations: ViolationRecord[];
  onRefresh: () => void;
}

const VIOLATION_LABELS: Record<string, string> = {
  tab_switch: 'Tab Switch',
  visibility_hidden: 'Window Hidden / Minimized',
  window_blur: 'Window Focus Lost',
  fullscreen_exit: 'Fullscreen Exit',
  page_leave: 'Left Exam Page',
};

function getExamStatusBadge(v: ViolationRecord) {
  if (v.examStatus === 'disqualified') {
    return {
      text: 'DISQUALIFIED – TAB SWITCH DETECTED',
      cls: 'bg-red-700 text-white border-red-800',
    };
  }
  if (v.examStatus === 'in_progress') {
    return {
      text: 'RESTORED (IN PROGRESS)',
      cls: 'bg-emerald-50 text-emerald-800 border-emerald-300',
    };
  }
  return {
    text: v.examStatus.replace(/_/g, ' ').toUpperCase(),
    cls: 'bg-slate-100 text-slate-700 border-slate-300',
  };
}

function getReviewStatusText(v: ViolationRecord) {
  switch (v.violationStatus) {
    case 'confirmed_disqualified':
      return 'Pending Review';
    case 'reviewed_kept':
      return 'Disqualification Upheld';
    case 'retest_authorized':
      return 'Retest Authorized';
    case 'dismissed_restored':
      return 'Dismissed & Restored';
    default:
      return v.violationStatus;
  }
}

export function AdminAntiCheatingTab({ violations, onRefresh }: AdminAntiCheatingTabProps) {
  const [filter, setFilter] = useState<'ALL' | 'DISQUALIFIED' | 'REVIEWED'>('ALL');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<ViolationRecord | null>(null);
  const [action, setAction] = useState<'keep_disqualified' | 'authorize_retest' | 'dismiss_restore'>(
    'keep_disqualified'
  );
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return violations.filter((v) => {
      if (filter === 'DISQUALIFIED' && v.examStatus !== 'disqualified') return false;
      if (filter === 'REVIEWED' && v.violationStatus === 'confirmed_disqualified') return false;
      if (q) {
        return (
          v.studentName.toLowerCase().includes(q) ||
          v.registerNumber.toLowerCase().includes(q) ||
          v.violationType.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [violations, filter, search]);

  const disqualifiedCount = violations.filter((v) => v.examStatus === 'disqualified').length;
  const retestCount = violations.filter((v) => v.violationStatus === 'retest_authorized').length;
  const restoredCount = violations.filter((v) => v.violationStatus === 'dismissed_restored').length;

  function openReview(v: ViolationRecord) {
    setSelected(v);
    setAction('keep_disqualified');
    setReason('');
    setError('');
  }

  async function handleSubmitReview(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    if (reason.trim().length < 4) {
      setError('Please enter a documented reason (at least 4 characters).');
      return;
    }

    setBusy(true);
    setError('');
    setFeedback('');
    try {
      await apiFetch(`/api/admin/violations/${selected.attemptId}/review`, {
        method: 'POST',
        body: JSON.stringify({ action, reason: reason.trim() }),
      });
      setFeedback(
        `Recorded admin review for ${selected.studentName} (${selected.registerNumber}). Decision logged in the audit trail.`
      );
      setSelected(null);
      setReason('');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save review decision.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {feedback && (
        <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
          {feedback}
        </div>
      )}

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#102C54]/12 rounded-lg p-5">
          <div className="text-xs text-[#102C54]/60">Total Violations</div>
          <div className="font-serif text-3xl font-bold text-[#102C54] tabular-nums mt-1">{violations.length}</div>
        </div>
        <div className="bg-red-50 border border-red-300 rounded-lg p-5">
          <div className="text-xs text-red-800 font-medium">Currently Disqualified</div>
          <div className="font-serif text-3xl font-bold text-red-700 tabular-nums mt-1">{disqualifiedCount}</div>
        </div>
        <div className="bg-white border border-[#102C54]/12 rounded-lg p-5">
          <div className="text-xs text-[#102C54]/60">Retests Authorized</div>
          <div className="font-serif text-3xl font-bold text-[#741B35] tabular-nums mt-1">{retestCount}</div>
        </div>
        <div className="bg-white border border-[#102C54]/12 rounded-lg p-5">
          <div className="text-xs text-[#102C54]/60">Dismissed &amp; Restored</div>
          <div className="font-serif text-3xl font-bold text-emerald-700 tabular-nums mt-1">{restoredCount}</div>
        </div>
      </div>

      {/* Monitoring Table */}
      <div className="bg-white border border-[#102C54]/12 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-[#102C54]/10 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-5 h-5 text-red-700" />
            <div>
              <h2 className="font-serif text-lg font-bold text-[#102C54]">Anti-Cheating Monitoring</h2>
              <p className="text-xs text-[#102C54]/60">
                Zero-tolerance tab-switch, focus-loss, page-leave, and fullscreen-exit violations
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student or register no..."
              className="px-3 py-1.5 text-xs border border-[#102C54]/20 rounded-md focus:border-[#102C54] focus:outline-none"
            />
            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value as 'ALL' | 'DISQUALIFIED' | 'REVIEWED')}
              className="px-3 py-1.5 text-xs border border-[#102C54]/20 rounded-md bg-white"
            >
              <option value="ALL">All Violations</option>
              <option value="DISQUALIFIED">Disqualified Only</option>
              <option value="REVIEWED">Reviewed Only</option>
            </select>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-[#102C54]/55">
            No anti-cheating violations match the current filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#FFFDF5] border-b border-[#102C54]/10 text-[#102C54]/65">
                <tr>
                  <th className="py-2.5 px-5 text-left font-semibold">Student</th>
                  <th className="py-2.5 px-5 text-left font-semibold">Register No</th>
                  <th className="py-2.5 px-5 text-left font-semibold">Violation Type</th>
                  <th className="py-2.5 px-5 text-left font-semibold">Violation Timestamp</th>
                  <th className="py-2.5 px-5 text-left font-semibold">Examination Status</th>
                  <th className="py-2.5 px-5 text-left font-semibold">Review</th>
                  <th className="py-2.5 px-5 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#102C54]/8">
                {filtered.map((v) => {
                  const badge = getExamStatusBadge(v);
                  return (
                    <tr key={v.id} className={v.examStatus === 'disqualified' ? 'bg-red-50/40' : ''}>
                      <td className="py-3 px-5 font-semibold text-[#102C54]">{v.studentName}</td>
                      <td className="py-3 px-5 font-mono text-[#102C54]/80">{v.registerNumber}</td>
                      <td className="py-3 px-5 font-medium text-[#741B35]">
                        {VIOLATION_LABELS[v.violationType] || v.violationType}
                      </td>
                      <td className="py-3 px-5 font-mono tabular-nums whitespace-nowrap">
                        {new Date(v.eventTimestamp).toLocaleString()}
                      </td>
                      <td className="py-3 px-5">
                        <span
                          className={`inline-block px-2.5 py-1 rounded border text-[10px] font-bold tracking-wide whitespace-nowrap ${badge.cls}`}
                        >
                          {badge.text}
                        </span>
                      </td>
                      <td className="py-3 px-5 text-[#102C54]/75">{getReviewStatusText(v)}</td>
                      <td className="py-3 px-5 text-right">
                        <button
                          type="button"
                          onClick={() => openReview(v)}
                          className="px-2.5 py-1.5 border border-[#102C54]/20 rounded text-[11px] font-semibold text-[#102C54] hover:bg-[#FFFDF5] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" /> Inspect / Review
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Detection Limitation Disclosure for Faculty */}
      <div className="bg-amber-50/70 border border-amber-200 rounded-lg p-4 text-xs text-amber-950 leading-relaxed">
        <strong>Detection Scope Note:</strong> Browser events (<code>visibilitychange</code>, <code>blur</code>/
        <code>focus</code>, <code>pagehide</code>, and <code>fullscreenchange</code>) reliably detect tab switches,
        window minimization, and focus departures, but cannot distinguish deliberate switching from OS notifications,
        permission dialogs, or accidental focus changes. Test on actual competition devices before the event, and use
        the documented review workflow above to handle verified false positives.
      </div>

      {/* Inspect & Override Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 bg-[#0B1F3D]/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-lg w-full border border-[#102C54]/20 shadow-xl overflow-hidden">
            <div className="px-6 py-4 bg-red-700 text-white flex items-center justify-between">
              <div>
                <h3 className="font-serif text-lg font-bold">Violation Inspection &amp; Override</h3>
                <p className="text-[11px] text-white/85">
                  {selected.studentName} · {selected.registerNumber}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="text-white/80 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitReview} className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 p-3.5 rounded-lg bg-[#FFFDF5] border border-[#102C54]/10 font-mono">
                <div>
                  <div className="text-[10px] text-[#102C54]/60 font-sans">Violation Type</div>
                  <div className="font-semibold text-[#741B35]">
                    {VIOLATION_LABELS[selected.violationType] || selected.violationType}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[#102C54]/60 font-sans">Answered at Violation</div>
                  <div className="font-semibold text-[#102C54]">{selected.answeredCountAtViolation} / 50</div>
                </div>
                <div>
                  <div className="text-[10px] text-[#102C54]/60 font-sans">Event Timestamp</div>
                  <div>{new Date(selected.eventTimestamp).toLocaleString()}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[#102C54]/60 font-sans">Server Recorded</div>
                  <div>{new Date(selected.recordedAt).toLocaleString()}</div>
                </div>
                <div className="col-span-2">
                  <div className="text-[10px] text-[#102C54]/60 font-sans">Signal Metadata</div>
                  <div className="truncate">{selected.metadata}</div>
                </div>
              </div>

              {selected.reviewedAt && (
                <div className="p-3 rounded bg-slate-50 border border-slate-200 text-[11px] space-y-0.5">
                  <div>
                    <strong>Last reviewed by:</strong> {selected.reviewedBy} on{' '}
                    {new Date(selected.reviewedAt).toLocaleString()}
                  </div>
                  <div>
                    <strong>Previous reason:</strong> {selected.reviewReason}
                  </div>
                </div>
              )}

              {error && (
                <div className="p-3 rounded bg-red-50 border border-red-200 text-red-800 font-medium">{error}</div>
              )}

              <div>
                <label className="block font-semibold text-[#102C54] mb-1.5">Administrative Decision</label>
                <select
                  value={action}
                  onChange={(e) =>
                    setAction(e.target.value as 'keep_disqualified' | 'authorize_retest' | 'dismiss_restore')
                  }
                  className="w-full px-3 py-2 border border-[#102C54]/20 rounded-md bg-white"
                >
                  <option value="keep_disqualified">Keep Disqualified (Record Note)</option>
                  <option value="authorize_retest">Authorize New Retest Attempt</option>
                  <option value="dismiss_restore">Dismiss Violation &amp; Restore Current Attempt (if unexpired)</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-[#102C54] mb-1.5">
                  Mandatory Reason (Logged in Audit Trail)
                </label>
                <textarea
                  rows={3}
                  required
                  minLength={4}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Document why this disqualification is upheld, dismissed, or granted a retest..."
                  className="w-full px-3 py-2 border border-[#102C54]/20 rounded-md focus:border-[#102C54] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  disabled={busy}
                  className="px-4 py-2 border border-[#102C54]/20 rounded-md font-semibold text-[#102C54] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 bg-[#741B35] hover:bg-[#561226] disabled:opacity-60 text-white rounded-md font-semibold cursor-pointer"
                >
                  {busy ? 'Saving Decision...' : 'Confirm & Log Decision'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
