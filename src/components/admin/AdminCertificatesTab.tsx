import { FormEvent, useMemo, useState } from 'react';
import { Award, Ban, Download, Eye, Info, RefreshCw, Search, X } from 'lucide-react';
import { CertificatePreview } from '../CertificatePreview.tsx';
import { apiFetch } from '../../services/api.ts';
import {
  CertificateEligibilityRow,
  CertificateRecord,
  PublicSiteConfig,
} from '../../types.ts';
import {
  downloadCertificatePdf,
  downloadCertificatesBulkZip,
} from '../../utils/certificatePdf.ts';

interface AdminCertificatesTabProps {
  certificates: CertificateRecord[];
  eligibilityRows: CertificateEligibilityRow[];
  config: PublicSiteConfig;
  onRefresh: () => void;
}

type CertViewTab = 'all' | 'PARTICIPATION' | 'ACHIEVEMENT' | 'eligibility';

export function AdminCertificatesTab({
  certificates,
  eligibilityRows,
  config,
  onRefresh,
}: AdminCertificatesTabProps) {
  const [viewTab, setViewTab] = useState<CertViewTab>('all');
  const [search, setSearch] = useState('');
  const [preview, setPreview] = useState<CertificateRecord | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<CertificateRecord | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [bulkProgress, setBulkProgress] = useState<string>('');

  const participationCount = useMemo(
    () => certificates.filter((c) => (c.certificateType || 'PARTICIPATION') === 'PARTICIPATION').length,
    [certificates]
  );
  const achievementCount = useMemo(
    () => certificates.filter((c) => c.certificateType === 'ACHIEVEMENT').length,
    [certificates]
  );

  const filteredCerts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return certificates.filter((c) => {
      const type = c.certificateType || 'PARTICIPATION';
      if (viewTab === 'PARTICIPATION' && type !== 'PARTICIPATION') return false;
      if (viewTab === 'ACHIEVEMENT' && type !== 'ACHIEVEMENT') return false;
      if (!q) return true;
      return (
        c.studentName.toLowerCase().includes(q) ||
        c.certificateCode.toLowerCase().includes(q) ||
        c.registerNumber.toLowerCase().includes(q)
      );
    });
  }, [certificates, search, viewTab]);

  const filteredEligibility = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return eligibilityRows;
    return eligibilityRows.filter(
      (r) =>
        r.studentName.toLowerCase().includes(q) ||
        r.registerNumber.toLowerCase().includes(q) ||
        r.eligibility.toLowerCase().includes(q)
    );
  }, [eligibilityRows, search]);

  async function handleBulkGenerate() {
    setError('');
    try {
      const res = await apiFetch<{
        created: number;
        createdParticipation?: number;
        createdAchievement?: number;
      }>('/api/admin/certificates/bulk-generate', { method: 'POST' });
      const pCount = res.createdParticipation ?? 0;
      const aCount = res.createdAchievement ?? 0;
      setFeedback(
        `Generated ${res.created} missing certificate(s) (${pCount} Participation, ${aCount} Achievement).`
      );
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk generation failed.');
    }
  }

  async function handleDownloadPdf(cert: CertificateRecord) {
    setError('');
    setDownloadingId(cert.id);
    try {
      await downloadCertificatePdf(cert, 'admin');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download certificate PDF.');
    } finally {
      setDownloadingId(null);
    }
  }

  async function handleBulkDownloadZip() {
    if (filteredCerts.length === 0) return;
    setError('');
    setBulkProgress(`Preparing 0/${filteredCerts.length}...`);
    try {
      await downloadCertificatesBulkZip(filteredCerts, (cur, total) => {
        setBulkProgress(`Packing ${cur}/${total} PDFs...`);
      });
      setFeedback(`Downloaded ZIP archive containing ${filteredCerts.length} certificate(s).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate bulk certificate archive.');
    } finally {
      setBulkProgress('');
    }
  }

  async function handleReissue(c: CertificateRecord) {
    setError('');
    try {
      await apiFetch(`/api/admin/certificates/${c.id}/reissue`, { method: 'POST' });
      setFeedback(
        `Reissued ${c.certificateType === 'ACHIEVEMENT' ? 'Achievement' : 'Participation'} certificate for ${c.studentName} with a new unique Certificate ID.`
      );
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reissue failed.');
    }
  }

  async function handleRevoke(e: FormEvent) {
    e.preventDefault();
    if (!revokeTarget) return;
    setError('');
    try {
      await apiFetch(`/api/admin/certificates/${revokeTarget.id}/revoke`, {
        method: 'POST',
        body: JSON.stringify({ reason: revokeReason.trim() }),
      });
      setFeedback(`Revoked certificate ${revokeTarget.certificateCode}.`);
      setRevokeTarget(null);
      setRevokeReason('');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Revocation failed.');
    }
  }

  function openSamplePreview(type: 'PARTICIPATION' | 'ACHIEVEMENT') {
    setPreview({
      id: `sample-${type}`,
      certificateCode: type === 'ACHIEVEMENT' ? 'JIT-CC26-A-SAMPLE01' : 'JIT-CC26-P-SAMPLE01',
      certificateType: type,
      studentId: 'sample',
      attemptId: 'sample',
      studentName: 'Sample Participant Name',
      registerNumber: '711123243001',
      department: 'Artificial Intelligence and Data Science',
      yearOfStudy: 'III Year',
      courseName: '5-Day Industry Readiness Course',
      eventTitle: 'CodeCraft C: From Syntax to Solutions',
      competitionDate: '16–23 December 2026',
      ...(type === 'ACHIEVEMENT'
        ? { marksObtained: 84.5, percentage: 84.5, resultLabel: 'PASS' as const }
        : {}),
      status: 'valid',
      issuedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  }

  function eligibilityLabel(row: CertificateEligibilityRow): { text: string; tone: string } {
    switch (row.eligibility) {
      case 'eligible_both':
        return { text: 'Eligible: Both', tone: 'text-emerald-700' };
      case 'eligible_participation_only':
        return { text: 'Participation Only', tone: 'text-[#102C54]' };
      case 'ineligible_disqualified':
        return { text: 'Ineligible (Disqualified)', tone: 'text-[#741B35]' };
      case 'ineligible_incomplete':
        return { text: 'Ineligible (Incomplete)', tone: 'text-amber-700' };
      default:
        return { text: 'Not Started', tone: 'text-[#102C54]/55' };
    }
  }

  return (
    <div className="space-y-5">
      {feedback && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex justify-between">
          <span>{feedback}</span>
          <button onClick={() => setFeedback('')} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {error && (
        <div className="p-3 rounded-lg bg-[#741B35]/10 border border-[#741B35]/25 text-xs text-[#741B35]">
          {error}
        </div>
      )}

      {/* Dual-certificate branding note */}
      <div className="p-3.5 rounded-lg bg-[#FFFDF5] border border-[#D5A642]/45 flex items-start gap-2.5 text-xs text-[#102C54]/85">
        <Info className="w-4 h-4 text-[#B88920] shrink-0 mt-0.5" />
        <div className="leading-relaxed">
          Official approved <strong>Participation</strong> and <strong>Achievement</strong> certificate templates with
          embedded fonts and authorized <strong>Faculty Coordinators</strong> &amp; <strong>HoD, AI &amp; DS</strong>{' '}
          signatures are active. All PDF downloads are generated server-side in A4 landscape with backend-verified
          eligibility and marks (Achievement requires score ≥ 50%). Optional custom signature overrides can be uploaded
          under <strong>Exam &amp; Branding</strong>.
        </div>
      </div>

      {/* Filter Tabs + Actions */}
      <div className="bg-white border border-[#102C54]/12 rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 border-b border-[#102C54]/10 pb-1">
            {(
              [
                { id: 'all', label: `All (${certificates.length})` },
                { id: 'PARTICIPATION', label: `Participation (${participationCount})` },
                { id: 'ACHIEVEMENT', label: `Achievement (${achievementCount})` },
                { id: 'eligibility', label: `Eligibility (${eligibilityRows.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                onClick={() => setViewTab(t.id)}
                className={`px-3 py-1.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  viewTab === t.id
                    ? 'border-[#741B35] text-[#741B35]'
                    : 'border-transparent text-[#102C54]/65 hover:text-[#102C54]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => openSamplePreview('PARTICIPATION')}
              className="px-3 py-1.5 text-xs font-semibold border border-[#102C54]/20 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5 text-[#102C54]" /> Sample Participation
            </button>
            <button
              onClick={() => openSamplePreview('ACHIEVEMENT')}
              className="px-3 py-1.5 text-xs font-semibold border border-[#741B35]/30 text-[#741B35] rounded-md inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" /> Sample Achievement
            </button>
            <button
              onClick={handleBulkGenerate}
              className="px-3 py-1.5 text-xs font-semibold border border-[#102C54]/20 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Award className="w-3.5 h-3.5 text-[#D5A642]" /> Bulk Generate Missing
            </button>
            {viewTab !== 'eligibility' && (
              <button
                onClick={handleBulkDownloadZip}
                disabled={Boolean(bulkProgress) || filteredCerts.length === 0}
                className="px-3 py-1.5 text-xs font-semibold bg-[#102C54] text-white rounded-md inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                {bulkProgress || `Download ZIP (${filteredCerts.length})`}
              </button>
            )}
          </div>
        </div>

        <div className="relative max-w-sm">
          <Search className="w-4 h-4 text-[#102C54]/45 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by student name, reg no, or certificate ID"
            className="pl-9 pr-3 py-2 text-xs border border-[#102C54]/20 rounded-md w-full"
          />
        </div>
      </div>

      {/* Table View */}
      {viewTab === 'eligibility' ? (
        <div className="bg-white border border-[#102C54]/12 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#FFFDF5] border-b border-[#102C54]/10 text-[#102C54]/65">
                <tr>
                  <th className="py-3 px-4 text-left font-semibold">Student</th>
                  <th className="py-3 px-4 text-left font-semibold">Register No</th>
                  <th className="py-3 px-4 text-left font-semibold">Exam Status</th>
                  <th className="py-3 px-4 text-right font-semibold">Verified Score</th>
                  <th className="py-3 px-4 text-left font-semibold">Eligibility</th>
                  <th className="py-3 px-4 text-left font-semibold">Issued</th>
                  <th className="py-3 px-4 text-left font-semibold">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#102C54]/8">
                {filteredEligibility.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-[#102C54]/55">
                      No matching students found.
                    </td>
                  </tr>
                ) : (
                  filteredEligibility.map((r) => {
                    const label = eligibilityLabel(r);
                    return (
                      <tr key={r.studentId} className="hover:bg-[#FFFDF5]/60">
                        <td className="py-3 px-4 font-medium text-[#102C54] whitespace-nowrap">{r.studentName}</td>
                        <td className="py-3 px-4 font-mono text-[#102C54]/75 whitespace-nowrap">{r.registerNumber}</td>
                        <td className="py-3 px-4 uppercase text-[11px] text-[#102C54]/75 whitespace-nowrap">
                          {r.examStatus.replace(/_/g, ' ')}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                          {typeof r.finalScore === 'number' ? `${r.finalScore.toFixed(2)}%` : '—'}
                        </td>
                        <td className={`py-3 px-4 font-semibold whitespace-nowrap ${label.tone}`}>{label.text}</td>
                        <td className="py-3 px-4 whitespace-nowrap font-mono text-[11px]">
                          {r.hasParticipationCert ? 'P' : '—'} / {r.hasAchievementCert ? 'A' : '—'}
                        </td>
                        <td className="py-3 px-4 text-[#102C54]/70 min-w-[220px]">{r.reason}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-[#102C54]/12 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#FFFDF5] border-b border-[#102C54]/10 text-[#102C54]/65">
                <tr>
                  <th className="py-3 px-4 text-left font-semibold">Certificate ID</th>
                  <th className="py-3 px-4 text-left font-semibold">Type</th>
                  <th className="py-3 px-4 text-left font-semibold">Student</th>
                  <th className="py-3 px-4 text-left font-semibold">Register No</th>
                  <th className="py-3 px-4 text-left font-semibold">Score (Ach. Only)</th>
                  <th className="py-3 px-4 text-left font-semibold">Issued Date</th>
                  <th className="py-3 px-4 text-left font-semibold">Status</th>
                  <th className="py-3 px-4 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#102C54]/8">
                {filteredCerts.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-[#102C54]/55">
                      No certificates found for this filter. Certificates are generated automatically after eligible submissions.
                    </td>
                  </tr>
                ) : (
                  filteredCerts.map((c) => {
                    const isAch = c.certificateType === 'ACHIEVEMENT';
                    return (
                      <tr key={c.id} className="hover:bg-[#FFFDF5]/60">
                        <td className="py-3 px-4 font-mono font-semibold text-[#102C54] whitespace-nowrap">
                          {c.certificateCode}
                        </td>
                        <td
                          className={`py-3 px-4 font-semibold uppercase text-[11px] whitespace-nowrap ${
                            isAch ? 'text-[#741B35]' : 'text-[#102C54]'
                          }`}
                        >
                          {isAch ? 'Achievement' : 'Participation'}
                        </td>
                        <td className="py-3 px-4 font-medium text-[#102C54] whitespace-nowrap">{c.studentName}</td>
                        <td className="py-3 px-4 font-mono text-[#102C54]/75 whitespace-nowrap">{c.registerNumber}</td>
                        <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap text-[#102C54]/80">
                          {isAch && typeof c.marksObtained === 'number'
                            ? `${c.marksObtained.toFixed(2)}% (PASS)`
                            : '—'}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                          {c.issuedAt.slice(0, 10)}
                        </td>
                        <td
                          className={`py-3 px-4 font-semibold uppercase text-[11px] whitespace-nowrap ${
                            c.status === 'revoked' ? 'text-[#741B35]' : 'text-emerald-700'
                          }`}
                        >
                          {c.status}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              title="Preview Certificate"
                              onClick={() => setPreview(c)}
                              className="p-1.5 rounded hover:bg-[#102C54]/10 text-[#102C54] cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              title="Download PDF"
                              disabled={downloadingId === c.id}
                              onClick={() => handleDownloadPdf(c)}
                              className="p-1.5 rounded hover:bg-[#102C54]/10 text-[#102C54] disabled:opacity-40 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            <button
                              title="Reissue Certificate"
                              onClick={() => handleReissue(c)}
                              className="p-1.5 rounded hover:bg-[#102C54]/10 text-[#102C54] cursor-pointer"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                            </button>
                            {c.status !== 'revoked' && (
                              <button
                                title="Revoke Certificate"
                                onClick={() => {
                                  setRevokeTarget(c);
                                  setRevokeReason('');
                                }}
                                className="p-1.5 rounded hover:bg-[#741B35]/15 text-[#741B35] cursor-pointer"
                              >
                                <Ban className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Preview Modal */}
      {preview && (
        <div className="fixed inset-0 z-50 bg-[#0B1F3D]/75 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl max-w-4xl w-full p-6 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <h3 className="font-serif text-xl font-bold text-[#102C54]">
                {preview.certificateType === 'ACHIEVEMENT'
                  ? 'Achievement Certificate'
                  : 'Participation Certificate'}{' '}
                — {preview.certificateCode}
              </h3>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => handleDownloadPdf(preview)}
                  disabled={downloadingId === preview.id}
                  className="px-3.5 py-2 text-xs font-semibold bg-[#741B35] text-white rounded-md disabled:opacity-60 cursor-pointer"
                >
                  {downloadingId === preview.id ? 'Generating PDF...' : 'Download PDF'}
                </button>
                <button onClick={() => setPreview(null)} className="p-1.5 text-[#102C54] cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <CertificatePreview certificate={preview} config={config} />
          </div>
        </div>
      )}

      {/* Revoke Modal */}
      {revokeTarget && (
        <div className="fixed inset-0 z-50 bg-[#0B1F3D]/65 flex items-center justify-center p-4">
          <form
            onSubmit={handleRevoke}
            className="bg-white rounded-xl max-w-md w-full p-6 border border-[#741B35]/30 space-y-4"
          >
            <h3 className="font-serif text-xl font-bold text-[#741B35]">Revoke Certificate</h3>
            <p className="text-xs text-[#102C54]/75">
              Revoking <strong>{revokeTarget.certificateCode}</strong> ({revokeTarget.certificateType || 'PARTICIPATION'}) for{' '}
              {revokeTarget.studentName} will mark the certificate status as REVOKED in official records.
            </p>
            <textarea
              required
              minLength={4}
              rows={3}
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              placeholder="Record reason for revocation..."
              className="w-full px-3 py-2 text-xs border border-[#102C54]/20 rounded-md"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRevokeTarget(null)}
                className="px-4 py-2 text-xs border border-[#102C54]/20 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold bg-[#741B35] text-white rounded-md cursor-pointer"
              >
                Confirm Revocation
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
