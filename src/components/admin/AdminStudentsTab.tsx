import { FormEvent, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  RotateCcw,
  Search,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { apiFetch } from '../../services/api.ts';
import { StudentRecord } from '../../types.ts';
import { exportRowsToCsv, exportRowsToExcel, formatStudentsForExport } from '../../utils/exportUtils.ts';

interface AdminStudentsTabProps {
  students: StudentRecord[];
  onRefresh: () => void;
}

export function AdminStudentsTab({ students, onRefresh }: AdminStudentsTabProps) {
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [yearFilter, setYearFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const [viewing, setViewing] = useState<StudentRecord | null>(null);
  const [editing, setEditing] = useState<StudentRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StudentRecord | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [busy, setBusy] = useState(false);

  // Edit form fields
  const [editName, setEditName] = useState('');
  const [editDept, setEditDept] = useState('');
  const [editYear, setEditYear] = useState('');
  const [editSec, setEditSec] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editRetest, setEditRetest] = useState(false);

  const departments = useMemo(
    () => Array.from(new Set(students.map((s) => s.department))).sort(),
    [students]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      if (deptFilter !== 'ALL' && s.department !== deptFilter) return false;
      if (yearFilter !== 'ALL' && s.yearOfStudy !== yearFilter) return false;
      if (statusFilter !== 'ALL' && s.accountStatus !== statusFilter) return false;
      if (q) {
        return (
          s.fullName.toLowerCase().includes(q) ||
          s.registerNumber.toLowerCase().includes(q) ||
          s.studentCode.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [students, search, deptFilter, yearFilter, statusFilter]);

  function openEdit(s: StudentRecord) {
    setEditing(s);
    setEditName(s.fullName);
    setEditDept(s.department);
    setEditYear(s.yearOfStudy);
    setEditSec(s.section);
    setEditEmail(s.email || '');
    setEditPassword('');
    setEditRetest(Boolean(s.retestAuthorized));
    setError('');
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    setError('');
    try {
      await apiFetch(`/api/admin/students/${editing.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          fullName: editName.trim(),
          department: editDept.trim(),
          yearOfStudy: editYear.trim(),
          section: editSec.trim().toUpperCase(),
          email: editEmail.trim(),
          retestAuthorized: editRetest,
          ...(editPassword.length >= 6 ? { newPassword: editPassword } : {}),
        }),
      });
      setFeedback(`Updated student ${editName} (${editing.registerNumber}).`);
      setEditing(null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setBusy(false);
    }
  }

  async function toggleStatus(s: StudentRecord) {
    setError('');
    const next = s.accountStatus === 'active' ? 'deactivated' : 'active';
    try {
      await apiFetch(`/api/admin/students/${s.id}`, {
        method: 'PUT',
        body: JSON.stringify({ accountStatus: next }),
      });
      setFeedback(`${s.fullName} (${s.registerNumber}) is now ${next}.`);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update status.');
    }
  }

  async function handleRestore(s: StudentRecord) {
    setError('');
    try {
      await apiFetch(`/api/admin/students/${s.id}/restore`, { method: 'POST' });
      setFeedback(`Restored student account for ${s.fullName} (${s.registerNumber}).`);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restore failed.');
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ mode: 'deleted' | 'archived' }>(`/api/admin/students/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      if (res.mode === 'archived') {
        setFeedback(
          `Archived ${deleteTarget.fullName} (${deleteTarget.registerNumber}). Examination history, results, and certificate records were preserved.`
        );
      } else {
        setFeedback(
          `Permanently deleted unattempted registration for ${deleteTarget.fullName} (${deleteTarget.registerNumber}).`
        );
      }
      setDeleteTarget(null);
      setDeleteConfirmText('');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete operation failed.');
    } finally {
      setBusy(false);
    }
  }

  const hasAttempt = (s: StudentRecord) => s.examStatus && s.examStatus !== 'not_started';

  return (
    <div className="space-y-5">
      {feedback && (
        <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" /> {feedback}
          </span>
          <button onClick={() => setFeedback('')} className="text-emerald-700 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {error && (
        <div className="p-3.5 rounded-lg bg-[#741B35]/10 border border-[#741B35]/25 text-xs text-[#741B35]">
          {error}
        </div>
      )}

      {/* Toolbar */}
      <div className="bg-white border border-[#102C54]/12 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-4 h-4 text-[#102C54]/45 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, register no, or ID"
              className="w-full pl-9 pr-3 py-2 text-xs border border-[#102C54]/20 rounded-md focus:border-[#102C54] focus:outline-none"
            />
          </div>

          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-[#102C54]/20 rounded-md bg-white"
          >
            <option value="ALL">All Departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-[#102C54]/20 rounded-md bg-white"
          >
            <option value="ALL">All Years</option>
            <option>I Year</option>
            <option>II Year</option>
            <option>III Year</option>
            <option>IV Year</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-[#102C54]/20 rounded-md bg-white"
          >
            <option value="ALL">All Accounts</option>
            <option value="active">Active</option>
            <option value="deactivated">Deactivated</option>
            <option value="archived">Archived</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => exportRowsToExcel(formatStudentsForExport(filtered), 'Students', 'CodeCraftC_Students.xlsx')}
            className="px-3 py-2 text-xs font-semibold border border-[#102C54]/20 rounded-md text-[#102C54] hover:bg-[#FFFDF5] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export Excel
          </button>
          <button
            onClick={() => exportRowsToCsv(formatStudentsForExport(filtered), 'CodeCraftC_Students.csv')}
            className="px-3 py-2 text-xs font-semibold border border-[#102C54]/20 rounded-md text-[#102C54] hover:bg-[#FFFDF5] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
        </div>
      </div>

      {/* Students Table */}
      <div className="bg-white border border-[#102C54]/12 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#FFFDF5] border-b border-[#102C54]/10 text-[#102C54]/65">
              <tr>
                <th className="py-3 px-4 text-left font-semibold">Student ID</th>
                <th className="py-3 px-4 text-left font-semibold">Name</th>
                <th className="py-3 px-4 text-left font-semibold">Register No</th>
                <th className="py-3 px-4 text-left font-semibold">Department</th>
                <th className="py-3 px-4 text-left font-semibold">Year / Sec</th>
                <th className="py-3 px-4 text-left font-semibold">Registered</th>
                <th className="py-3 px-4 text-left font-semibold">Exam Status</th>
                <th className="py-3 px-4 text-left font-semibold">Account</th>
                <th className="py-3 px-4 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#102C54]/8">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-[#102C54]/55">
                    No matching student registrations found.
                  </td>
                </tr>
              ) : (
                filtered.map((s) => (
                  <tr key={s.id} className="hover:bg-[#FFFDF5]/60">
                    <td className="py-3 px-4 font-mono text-[#102C54] whitespace-nowrap">{s.studentCode}</td>
                    <td className="py-3 px-4 font-medium text-[#102C54] whitespace-nowrap">{s.fullName}</td>
                    <td className="py-3 px-4 font-mono text-[#102C54]/80 whitespace-nowrap">{s.registerNumber}</td>
                    <td className="py-3 px-4 text-[#102C54]/75 max-w-[180px] truncate">{s.department}</td>
                    <td className="py-3 px-4 text-[#102C54]/75 whitespace-nowrap">
                      {s.yearOfStudy} · {s.section}
                    </td>
                    <td className="py-3 px-4 text-[#102C54]/65 whitespace-nowrap tabular-nums">
                      {s.createdAt.slice(0, 10)}
                    </td>
                    <td
                      className={`py-3 px-4 whitespace-nowrap ${
                        s.examStatus === 'disqualified'
                          ? 'text-red-700 font-bold uppercase'
                          : 'capitalize text-[#102C54]'
                      }`}
                    >
                      {s.examStatus === 'disqualified'
                        ? 'DISQUALIFIED'
                        : (s.examStatus || 'not_started').replace('_', ' ')}
                    </td>
                    <td
                      className={`py-3 px-4 whitespace-nowrap font-semibold capitalize ${
                        s.accountStatus === 'active'
                          ? 'text-emerald-700'
                          : s.accountStatus === 'archived'
                            ? 'text-[#741B35]'
                            : 'text-amber-700'
                      }`}
                    >
                      {s.accountStatus}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          title="View Details"
                          onClick={() => setViewing(s)}
                          className="p-1.5 rounded hover:bg-[#102C54]/10 text-[#102C54] cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          title="Edit Student"
                          onClick={() => openEdit(s)}
                          className="p-1.5 rounded hover:bg-[#102C54]/10 text-[#102C54] cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        {s.accountStatus === 'archived' ? (
                          <button
                            title="Restore Account"
                            onClick={() => handleRestore(s)}
                            className="p-1.5 rounded hover:bg-emerald-100 text-emerald-700 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <button
                            title={s.accountStatus === 'active' ? 'Deactivate Account' : 'Activate Account'}
                            onClick={() => toggleStatus(s)}
                            className="p-1.5 rounded hover:bg-amber-100 text-amber-700 cursor-pointer"
                          >
                            {s.accountStatus === 'active' ? (
                              <UserX className="w-3.5 h-3.5" />
                            ) : (
                              <UserCheck className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                        <button
                          title={hasAttempt(s) ? 'Archive Student' : 'Delete Student'}
                          onClick={() => {
                            setDeleteTarget(s);
                            setDeleteConfirmText('');
                          }}
                          className="p-1.5 rounded hover:bg-[#741B35]/15 text-[#741B35] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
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

      {/* View Student Modal */}
      {viewing && (
        <div className="fixed inset-0 z-50 bg-[#0B1F3D]/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 border border-[#102C54]/20 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-xl font-bold text-[#102C54]">Student Record</h3>
              <button onClick={() => setViewing(null)} className="text-[#102C54]/60 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <dl className="divide-y divide-[#102C54]/10 text-xs">
              <div className="py-2.5 flex justify-between"><dt className="text-[#102C54]/60">Student ID</dt><dd className="font-mono font-semibold">{viewing.studentCode}</dd></div>
              <div className="py-2.5 flex justify-between"><dt className="text-[#102C54]/60">Full Name</dt><dd className="font-semibold">{viewing.fullName}</dd></div>
              <div className="py-2.5 flex justify-between"><dt className="text-[#102C54]/60">Register No</dt><dd className="font-mono">{viewing.registerNumber}</dd></div>
              <div className="py-2.5 flex justify-between"><dt className="text-[#102C54]/60">Department</dt><dd className="text-right">{viewing.department}</dd></div>
              <div className="py-2.5 flex justify-between"><dt className="text-[#102C54]/60">Year / Section</dt><dd>{viewing.yearOfStudy} · {viewing.section}</dd></div>
              <div className="py-2.5 flex justify-between"><dt className="text-[#102C54]/60">Email</dt><dd>{viewing.email || '—'}</dd></div>
              <div className="py-2.5 flex justify-between"><dt className="text-[#102C54]/60">Exam Status</dt><dd className="capitalize">{(viewing.examStatus || 'not_started').replace('_', ' ')}</dd></div>
              <div className="py-2.5 flex justify-between"><dt className="text-[#102C54]/60">Retest Authorized</dt><dd>{viewing.retestAuthorized ? 'Yes' : 'No'}</dd></div>
              <div className="py-2.5 flex justify-between"><dt className="text-[#102C54]/60">Final Score</dt><dd className="font-mono">{viewing.finalScore !== null && viewing.finalScore !== undefined ? `${viewing.finalScore.toFixed(2)} / 100` : '—'}</dd></div>
            </dl>
          </div>
        </div>
      )}

      {/* Edit Student Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-[#0B1F3D]/60 flex items-center justify-center p-4">
          <form onSubmit={handleSaveEdit} className="bg-white rounded-xl max-w-md w-full p-6 border border-[#102C54]/20 space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-xl font-bold text-[#102C54]">Edit Student</h3>
              <button type="button" onClick={() => setEditing(null)} className="text-[#102C54]/60 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs font-mono text-[#741B35]">{editing.registerNumber}</p>
            <input value={editName} onChange={(e) => setEditName(e.target.value)} required placeholder="Full Name" className="w-full px-3 py-2 text-xs border border-[#102C54]/20 rounded-md" />
            <input value={editDept} onChange={(e) => setEditDept(e.target.value)} required placeholder="Department" className="w-full px-3 py-2 text-xs border border-[#102C54]/20 rounded-md" />
            <div className="grid grid-cols-2 gap-3">
              <select value={editYear} onChange={(e) => setEditYear(e.target.value)} className="px-3 py-2 text-xs border border-[#102C54]/20 rounded-md bg-white">
                <option>I Year</option><option>II Year</option><option>III Year</option><option>IV Year</option>
              </select>
              <input value={editSec} onChange={(e) => setEditSec(e.target.value)} required placeholder="Section" className="px-3 py-2 text-xs border border-[#102C54]/20 rounded-md uppercase" />
            </div>
            <input value={editEmail} onChange={(e) => setEditEmail(e.target.value)} type="email" placeholder="Email (optional)" className="w-full px-3 py-2 text-xs border border-[#102C54]/20 rounded-md" />
            <input value={editPassword} onChange={(e) => setEditPassword(e.target.value)} type="password" placeholder="Reset password (leave blank to keep)" className="w-full px-3 py-2 text-xs border border-[#102C54]/20 rounded-md" />
            <label className="flex items-center gap-2 text-xs text-[#102C54] pt-1">
              <input type="checkbox" checked={editRetest} onChange={(e) => setEditRetest(e.target.checked)} className="accent-[#741B35]" />
              Authorize an additional examination attempt (Retest)
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 text-xs border border-[#102C54]/20 rounded-md cursor-pointer">Cancel</button>
              <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold bg-[#102C54] text-white rounded-md cursor-pointer">
                {busy ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Explicit Delete / Archive Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-[#0B1F3D]/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 border border-[#741B35]/35 shadow-xl space-y-4">
            <h3 className="font-serif text-xl font-bold text-[#741B35]">
              {hasAttempt(deleteTarget) ? 'Confirm Student Archival' : 'Confirm Permanent Deletion'}
            </h3>
            <div className="p-3.5 rounded-lg bg-[#FFFDF5] border border-[#102C54]/15 text-xs space-y-1">
              <div><strong>Student Name:</strong> {deleteTarget.fullName}</div>
              <div><strong>Register Number:</strong> <span className="font-mono">{deleteTarget.registerNumber}</span></div>
              <div><strong>Student ID:</strong> <span className="font-mono">{deleteTarget.studentCode}</span></div>
            </div>
            <p className="text-xs text-[#102C54]/80 leading-relaxed">
              {hasAttempt(deleteTarget)
                ? 'This student has already started or completed an examination. For academic integrity, the account will be soft-deleted (archived) and all answers, results, and certificate records will be preserved. You can restore it later.'
                : 'This student has not attempted the examination. Confirming will permanently delete their registration record and log the action in the administrator audit trail.'}
            </p>
            <div>
              <label className="block text-xs font-semibold text-[#102C54] mb-1.5">
                Type <span className="font-mono text-[#741B35]">{deleteTarget.registerNumber}</span> to confirm
              </label>
              <input
                type="text"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder={deleteTarget.registerNumber}
                className="w-full px-3 py-2 text-xs font-mono uppercase border border-[#741B35]/30 rounded-md focus:outline-none focus:border-[#741B35]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteConfirmText('');
                }}
                className="px-4 py-2 text-xs border border-[#102C54]/20 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || deleteConfirmText.trim().toUpperCase() !== deleteTarget.registerNumber.toUpperCase()}
                onClick={handleConfirmDelete}
                className="px-4 py-2 text-xs font-semibold bg-[#741B35] hover:bg-[#561226] disabled:opacity-40 text-white rounded-md cursor-pointer"
              >
                {busy ? 'Processing...' : hasAttempt(deleteTarget) ? 'Archive Student' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
