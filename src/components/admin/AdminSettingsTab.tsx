import { ChangeEvent, FormEvent, useState } from 'react';
import { Save, Upload } from 'lucide-react';
import { apiFetch } from '../../services/api.ts';
import { AdminAuditLog, ExamActivityLog, ExaminationSettings } from '../../types.ts';

interface AdminSettingsTabProps {
  settings: ExaminationSettings;
  questionCount: number;
  auditLogs: AdminAuditLog[];
  activityLogs: ExamActivityLog[];
  onRefresh: () => void;
}

export function AdminSettingsTab({
  settings,
  questionCount,
  auditLogs,
  activityLogs,
  onRefresh,
}: AdminSettingsTabProps) {
  const [form, setForm] = useState<ExaminationSettings>({ ...settings });
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback('');
    setError('');
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      setFeedback('Examination configuration and official branding saved.');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setBusy(false);
    }
  }

  function handleLogoUpload(
    field:
      | 'jitLogoDataUrl'
      | 'clubLogoDataUrl'
      | 'partnerLogoDataUrl'
      | 'eventCoordinatorSigUrl'
      | 'facultyCoordinatorsSigUrl'
      | 'hodSigUrl'
  ) {
    return (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (!/^image\/(png|jpeg|jpg|webp)$/.test(file.type)) {
        setError('Please upload a PNG, JPG, or WebP image file.');
        return;
      }
      if (file.size > 1_500_000) {
        setError('Image must be smaller than 1.5 MB.');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setForm((prev) => ({ ...prev, [field]: reader.result as string }));
          setError('');
        }
      };
      reader.readAsDataURL(file);
    };
  }

  return (
    <div className="space-y-6">
      {feedback && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
          {feedback}
        </div>
      )}
      {error && (
        <div className="p-3 rounded-lg bg-[#741B35]/10 border border-[#741B35]/25 text-xs text-[#741B35]">
          {error}
        </div>
      )}

      <form onSubmit={handleSave} className="bg-white border border-[#102C54]/12 rounded-lg p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#102C54]/10 pb-4">
          <div>
            <h3 className="font-serif text-xl font-bold text-[#102C54]">Examination Controls &amp; Branding</h3>
            <p className="text-xs text-[#102C54]/60">
              Schedule, access switches, certificate signatories, and official logo assets
            </p>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 bg-[#102C54] hover:bg-[#1B3F72] text-white text-xs font-semibold rounded-md inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" /> {busy ? 'Saving...' : 'Save Configuration'}
          </button>
        </div>

        {/* Operational Switches */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <label className="p-3.5 rounded-lg border border-[#102C54]/15 bg-[#FFFDF5] flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={form.registrationOpen}
              onChange={(e) => setForm({ ...form, registrationOpen: e.target.checked })}
              className="accent-[#102C54]"
            />
            <div>
              <div className="text-xs font-semibold text-[#102C54]">Registration Open</div>
              <div className="text-[11px] text-[#102C54]/60">Allow new student signups</div>
            </div>
          </label>

          <label className="p-3.5 rounded-lg border border-[#102C54]/15 bg-[#FFFDF5] flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={form.examActive}
              onChange={(e) => setForm({ ...form, examActive: e.target.checked })}
              className="accent-[#102C54]"
            />
            <div>
              <div className="text-xs font-semibold text-[#102C54]">Examination Active</div>
              <div className="text-[11px] text-[#102C54]/60">Allow students to start/resume</div>
            </div>
          </label>

          <label className="p-3.5 rounded-lg border border-[#102C54]/15 bg-[#FFFDF5] flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={form.paperPublished}
              onChange={(e) => setForm({ ...form, paperPublished: e.target.checked })}
              className="accent-[#102C54]"
            />
            <div>
              <div className="text-xs font-semibold text-[#102C54]">Paper Published</div>
              <div className="text-[11px] text-[#102C54]/60">{questionCount} questions in bank</div>
            </div>
          </label>

          <label className="p-3.5 rounded-lg border border-[#102C54]/15 bg-[#FFFDF5] flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={form.leaderboardPublished}
              onChange={(e) => setForm({ ...form, leaderboardPublished: e.target.checked })}
              className="accent-[#741B35]"
            />
            <div>
              <div className="text-xs font-semibold text-[#102C54]">Leaderboard Public</div>
              <div className="text-[11px] text-[#102C54]/60">Show finalized rankings</div>
            </div>
          </label>

          <label className="p-3.5 rounded-lg border border-red-300 bg-red-50/50 flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(form.enforceFullscreen)}
              onChange={(e) => setForm({ ...form, enforceFullscreen: e.target.checked })}
              className="accent-red-700"
            />
            <div>
              <div className="text-xs font-semibold text-red-800">Enforce Fullscreen</div>
              <div className="text-[11px] text-red-900/70">Disqualify on fullscreen exit</div>
            </div>
          </label>
        </div>

        {/* Schedule */}
        <div className="grid sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold mb-1">Competition Date</label>
            <input
              type="date"
              value={form.examDate}
              onChange={(e) => setForm({ ...form, examDate: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-[#102C54]/20 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Start Time</label>
            <input
              type="time"
              value={form.startTime}
              onChange={(e) => setForm({ ...form, startTime: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-[#102C54]/20 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Duration (Minutes)</label>
            <input
              type="number"
              min={5}
              max={300}
              value={form.durationMinutes}
              onChange={(e) => setForm({ ...form, durationMinutes: Number(e.target.value) })}
              className="w-full px-3 py-2 text-xs font-mono border border-[#102C54]/20 rounded-md"
            />
          </div>
        </div>

        {/* Official Logo Upload Slots */}
        <div className="border-t border-[#102C54]/10 pt-5 space-y-3">
          <div>
            <h4 className="text-sm font-semibold text-[#102C54]">Official Institutional &amp; Club Logos</h4>
            <p className="text-xs text-[#102C54]/65">
              Official logos extracted from the approved reference certificate are active by default. Optionally upload
              higher-resolution replacements here.
            </p>
          </div>
          <div className="grid sm:grid-cols-3 gap-4">
            {[
              { label: 'Jansons Institute of Technology Logo', field: 'jitLogoDataUrl' as const, defaultSrc: '/assets/cert/logo_jit.png' },
              { label: 'Iterators Club Logo', field: 'clubLogoDataUrl' as const, defaultSrc: '/assets/cert/logo_iterators.png' },
              { label: 'IIC Official Logo', field: 'partnerLogoDataUrl' as const, defaultSrc: '/assets/cert/logo_iic.png' },
            ].map((slot) => (
              <div key={slot.field} className="p-4 border border-[#102C54]/15 rounded-lg bg-[#FFFDF5] space-y-2.5">
                <div className="text-xs font-semibold text-[#102C54]">{slot.label}</div>
                <img
                  src={form[slot.field] || slot.defaultSrc}
                  alt={slot.label}
                  className="h-12 w-auto object-contain bg-white p-1 border border-[#102C54]/10 rounded"
                />
                <div className="flex items-center gap-2">
                  <label className="px-2.5 py-1.5 text-[11px] font-semibold bg-white border border-[#102C54]/20 rounded inline-flex items-center gap-1 cursor-pointer">
                    <Upload className="w-3 h-3" /> Replace PNG/JPG
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleLogoUpload(slot.field)}
                      className="hidden"
                    />
                  </label>
                  {form[slot.field] && (
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, [slot.field]: '' })}
                      className="text-[11px] text-[#741B35] hover:underline cursor-pointer"
                    >
                      Use Default
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Optional Authorized Certificate Signatures */}
        <div className="border-t border-[#102C54]/10 pt-5 space-y-3">
          <div>
            <h4 className="text-sm font-semibold text-[#102C54]">Authorized Certificate Signatures (Optional)</h4>
            <p className="text-xs text-[#102C54]/65">
              Leave empty for clean blank signature spaces on the printed certificate, or upload transparent PNG scans of
              authorized signatures.
            </p>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            {[
              { label: 'Faculty Coordinators Signature', field: 'facultyCoordinatorsSigUrl' as const },
              { label: 'HoD, AI & DS Signature', field: 'hodSigUrl' as const },
            ].map((slot) => (
              <div key={slot.field} className="p-4 border border-[#102C54]/15 rounded-lg bg-[#FFFDF5] space-y-2.5">
                <div className="text-xs font-semibold text-[#102C54]">{slot.label}</div>
                {form[slot.field] ? (
                  <img
                    src={form[slot.field]}
                    alt={slot.label}
                    className="h-12 w-auto object-contain bg-white p-1 border border-[#102C54]/10 rounded"
                  />
                ) : (
                  <div className="h-12 flex items-center justify-center text-[11px] text-[#102C54]/45 border border-dashed border-[#102C54]/20 rounded bg-white">
                    Blank signature space
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <label className="px-2.5 py-1.5 text-[11px] font-semibold bg-white border border-[#102C54]/20 rounded inline-flex items-center gap-1 cursor-pointer">
                    <Upload className="w-3 h-3" /> Upload Signature
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleLogoUpload(slot.field)}
                      className="hidden"
                    />
                  </label>
                  {form[slot.field] && (
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, [slot.field]: '' })}
                      className="text-[11px] text-[#741B35] hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Signatories & Instructions */}
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold mb-1">Certificate Signatory 1 (Iterators Club)</label>
            <input
              value={form.coordinatorName}
              onChange={(e) => setForm({ ...form, coordinatorName: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-[#102C54]/20 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Certificate Signatory 2 (HoD / JIT)</label>
            <input
              value={form.hodName}
              onChange={(e) => setForm({ ...form, hodName: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-[#102C54]/20 rounded-md"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1">Examination Instructions</label>
          <textarea
            rows={5}
            value={form.instructions}
            onChange={(e) => setForm({ ...form, instructions: e.target.value })}
            className="w-full px-3 py-2 text-xs border border-[#102C54]/20 rounded-md leading-relaxed"
          />
        </div>
      </form>

      {/* Audit & Activity Logs */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white border border-[#102C54]/12 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#102C54]/10">
            <h4 className="font-serif text-base font-bold text-[#102C54]">Administrator Audit Log</h4>
          </div>
          <div className="max-h-72 overflow-y-auto divide-y divide-[#102C54]/8 text-xs">
            {auditLogs.length === 0 ? (
              <div className="p-6 text-center text-[#102C54]/55">No audit entries recorded yet.</div>
            ) : (
              auditLogs.map((log) => (
                <div key={log.id} className="px-5 py-3 space-y-0.5">
                  <div className="flex justify-between gap-2">
                    <span className="font-mono font-semibold text-[#741B35]">{log.action}</span>
                    <span className="text-[11px] text-[#102C54]/55 tabular-nums">
                      {new Date(log.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <div className="text-[#102C54]/80">{log.details}</div>
                  <div className="text-[10px] text-[#102C54]/50">By: {log.adminUsername}</div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white border border-[#102C54]/12 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#102C54]/10">
            <h4 className="font-serif text-base font-bold text-[#102C54]">Examination Activity Log</h4>
          </div>
          <div className="max-h-72 overflow-y-auto divide-y divide-[#102C54]/8 text-xs">
            {activityLogs.length === 0 ? (
              <div className="p-6 text-center text-[#102C54]/55">No activity events recorded yet.</div>
            ) : (
              activityLogs.map((log) => (
                <div key={log.id} className="px-5 py-3 space-y-0.5">
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-[#102C54]">
                      {log.studentName} ({log.registerNumber})
                    </span>
                    <span className="text-[11px] text-[#102C54]/55 tabular-nums">
                      {new Date(log.createdAt).toLocaleTimeString()}
                    </span>
                  </div>
                  <div className="text-[#741B35] font-mono text-[11px]">{log.eventType}</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
