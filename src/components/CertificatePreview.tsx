import { useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { CertificateRecord, PublicSiteConfig } from '../types.ts';
import {
  formatIssueDate,
  formatScoreValue,
  getCertificateDisplayTitle,
} from '../utils/certificatePdf.ts';

interface CertificatePreviewProps {
  certificate: CertificateRecord;
  config: PublicSiteConfig;
}

const OFFICIAL_DEPARTMENT = 'Artificial Intelligence and Data Science';
const PARTICIPATION_MASTER_PATH = '/assets/cert/participation_template.png';
const ACHIEVEMENT_MASTER_PATH = '/assets/cert/achievement_template.png';
const DEFAULT_FAC_SIG_PATH = '/assets/cert/sig_faculty_coordinators.png';
const DEFAULT_HOD_SIG_PATH = '/assets/cert/sig_hod.png';

export function CertificatePreview({ certificate, config }: CertificatePreviewProps) {
  const [imageError, setImageError] = useState<string>('');

  const isAchievement = certificate.certificateType === 'ACHIEVEMENT';
  const masterPath = isAchievement ? ACHIEVEMENT_MASTER_PATH : PARTICIPATION_MASTER_PATH;
  const displayTitle = getCertificateDisplayTitle(certificate.certificateType);

  const nameText = (certificate.studentName || '').trim();
  const nameLen = nameText.length;
  const nameSizeClamp =
    nameLen > 32
      ? 'clamp(14px, 2.25cqw, 28px)'
      : nameLen > 24
        ? 'clamp(16px, 2.85cqw, 36px)'
        : 'clamp(18px, 3.6cqw, 46px)';

  const marksValue =
    typeof certificate.marksObtained === 'number'
      ? `${formatScoreValue(certificate.marksObtained)} / 100`
      : '—';
  const pctValue =
    typeof certificate.percentage === 'number'
      ? `${formatScoreValue(certificate.percentage)}%`
      : '—';

  const issuedDateText = formatIssueDate(certificate.issuedAt);
  const facSigSrc = config.facultyCoordinatorsSigUrl || DEFAULT_FAC_SIG_PATH;
  const hodSigSrc = config.hodSigUrl || DEFAULT_HOD_SIG_PATH;

  if (imageError) {
    return (
      <div className="w-full p-6 rounded-lg border border-[#741B35]/30 bg-[#741B35]/5 text-sm text-[#741B35] flex items-center gap-3">
        <AlertCircle className="w-5 h-5 shrink-0" />
        <span>{imageError}</span>
      </div>
    );
  }

  return (
    <div className="w-full overflow-x-auto">
      <div
        className="relative w-full min-w-[680px] aspect-[3/2] select-none shadow-md overflow-hidden bg-[#FCF8EE] border-y-[5px] border-[#102C54]"
        style={{ containerType: 'inline-size' } as React.CSSProperties}
      >
        {/* Official Approved Master Certificate Artwork */}
        <img
          src={masterPath}
          alt={displayTitle}
          onError={() =>
            setImageError(
              `Unable to load the approved ${isAchievement ? 'Achievement' : 'Participation'} certificate template artwork.`
            )
          }
          className="absolute inset-0 w-full h-full object-fill pointer-events-none"
        />

        {/* Dynamic Student Name */}
        <div
          className="absolute left-[24%] right-[24%] flex items-end justify-center text-center"
          style={{
            top: isAchievement ? '47.5%' : '56.8%',
            height: '6.2%',
          }}
        >
          <span
            className="font-serif italic font-bold text-[#0E274E] leading-none whitespace-nowrap"
            style={{ fontSize: nameSizeClamp }}
          >
            {nameText}
          </span>
        </div>

        {/* Dynamic Year & Department */}
        <div
          className="absolute left-[20%] right-[20%] flex items-center justify-center text-center"
          style={{
            top: isAchievement ? '55.4%' : '65.3%',
            height: '3.6%',
          }}
        >
          <span
            className="font-serif italic font-semibold text-[#0E274E] leading-none whitespace-nowrap"
            style={{ fontSize: 'clamp(9px, 1.65cqw, 20px)' }}
          >
            of {certificate.yearOfStudy} – {OFFICIAL_DEPARTMENT}
          </span>
        </div>

        {/* Achievement Metrics (ONLY on ACHIEVEMENT certificates) */}
        {isAchievement && (
          <>
            <div
              className="absolute flex items-center justify-center text-center"
              style={{ left: '23.5%', width: '18.2%', top: '74.3%', height: '3.9%' }}
            >
              <span
                className="font-sans font-bold text-[#0E274E] leading-none whitespace-nowrap tabular-nums"
                style={{ fontSize: 'clamp(10px, 1.95cqw, 24px)' }}
              >
                {marksValue}
              </span>
            </div>
            <div
              className="absolute flex items-center justify-center text-center"
              style={{ left: '45.0%', width: '19.5%', top: '74.3%', height: '3.9%' }}
            >
              <span
                className="font-sans font-bold text-[#0E274E] leading-none whitespace-nowrap tabular-nums"
                style={{ fontSize: 'clamp(10px, 1.95cqw, 24px)' }}
              >
                {pctValue}
              </span>
            </div>
          </>
        )}

        {/* Official Approved Signatures on BOTH Participation & Achievement certificates */}
        <img
          src={facSigSrc}
          alt="Faculty Coordinators Signature"
          onError={() => setImageError('Unable to load the Faculty Coordinators signature asset.')}
          className="absolute object-contain pointer-events-none"
          style={{
            left: isAchievement ? '37.8%' : '35.9%',
            top: isAchievement ? '85.1%' : '84.8%',
            width: '8.6%',
            height: '4.8%',
          }}
        />
        <img
          src={hodSigSrc}
          alt="HoD, AI & DS Signature"
          onError={() => setImageError('Unable to load the HoD, AI & DS signature asset.')}
          className="absolute object-contain pointer-events-none"
          style={{
            left: isAchievement ? '63.6%' : '59.3%',
            top: isAchievement ? '85.4%' : '85.1%',
            width: '10.8%',
            height: '4.5%',
          }}
        />

        {/* Bottom-Left: Certificate ID & Actual Issue Date (NO QR, NO Verify Link) */}
        <div
          className="absolute flex flex-col justify-center"
          style={{
            left: '5.6%',
            top: '86.4%',
            width: isAchievement ? '22.5%' : '20.5%',
            height: '6.8%',
          }}
        >
          <div
            className="font-sans font-bold text-[#0E274E] leading-tight whitespace-nowrap truncate"
            style={{ fontSize: 'clamp(6px, 1.0cqw, 12.5px)' }}
          >
            Certificate ID : {certificate.certificateCode}
          </div>
          <div
            className="font-sans font-normal text-[#2C4262] leading-tight whitespace-nowrap truncate mt-[0.25cqw]"
            style={{ fontSize: 'clamp(5.5px, 0.92cqw, 11.5px)' }}
          >
            Issued Date : {issuedDateText}
          </div>
        </div>
      </div>
    </div>
  );
}
