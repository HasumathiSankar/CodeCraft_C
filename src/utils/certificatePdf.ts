import JSZip from 'jszip';
import { CertificateRecord, CertificateType } from '../types.ts';
import { getSessionToken } from '../services/api.ts';

const OFFICIAL_DATE_RANGE = '16–23 December 2026';

export type CertificateDownloadScope = 'student' | 'admin';

export function formatCompetitionDate(dateStr?: string): string {
  if (!dateStr || dateStr.includes('–') || dateStr.includes('-23')) return OFFICIAL_DATE_RANGE;
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())
    ? new Date(`${dateStr.trim()}T12:00:00`)
    : new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function formatIssueDate(isoDate?: string): string {
  const parsed = isoDate ? new Date(isoDate) : new Date();
  const safe = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  return safe.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function formatScoreValue(val: number): string {
  const rounded = Number(val.toFixed(2));
  if (Number.isInteger(rounded)) return String(rounded);
  return rounded.toFixed(2).replace(/\.?0+$/, '');
}

export function getCertificateDisplayTitle(type?: CertificateType): string {
  return type === 'ACHIEVEMENT' ? 'CERTIFICATE OF ACHIEVEMENT' : 'CERTIFICATE OF PARTICIPATION';
}

export function getCertificatePdfFilename(
  cert: Pick<CertificateRecord, 'certificateType' | 'studentName'>
): string {
  const prefix = cert.certificateType === 'ACHIEVEMENT' ? 'Achievement_Certificate' : 'Participation_Certificate';
  const cleanedName = (cert.studentName || 'Student')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9\s_-]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 60) || 'Student';
  return `${prefix}_${cleanedName}.pdf`;
}

function getCertificatePdfEndpoint(cert: CertificateRecord, scope: CertificateDownloadScope): string {
  if (cert.id.startsWith('sample-')) {
    const type = cert.certificateType === 'ACHIEVEMENT' ? 'ACHIEVEMENT' : 'PARTICIPATION';
    return `/api/admin/certificates/sample-pdf?type=${encodeURIComponent(type)}`;
  }
  const encodedId = encodeURIComponent(cert.id);
  return scope === 'admin'
    ? `/api/admin/certificates/${encodedId}/pdf`
    : `/api/student/certificates/${encodedId}/pdf`;
}

function extractFilenameFromHeader(headerValue: string | null, fallback: string): string {
  if (!headerValue) return fallback;
  const utf8Match = headerValue.match(/filename\*=UTF-8''([^;\n]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      // Fall through to plain filename
    }
  }
  const plainMatch = headerValue.match(/filename="?([^";\n]+)"?/i);
  if (plainMatch?.[1]) return plainMatch[1].trim();
  return fallback;
}

async function fetchVerifiedCertificatePdf(
  cert: CertificateRecord,
  scope: CertificateDownloadScope
): Promise<{ blob: Blob; filename: string }> {
  const token = getSessionToken();
  if (!token) {
    throw new Error('Your session has expired. Please sign in again to download your certificate.');
  }

  const endpoint = getCertificatePdfEndpoint(cert, scope);
  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/pdf',
      },
      cache: 'no-store',
    });
  } catch {
    throw new Error('Network error while connecting to the certificate server. Please check your connection and try again.');
  }

  if (!res.ok) {
    let message = `Unable to download certificate (HTTP ${res.status}).`;
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
      try {
        const errBody = (await res.json()) as { error?: string };
        if (errBody?.error) message = errBody.error;
      } catch {
        // Keep generic message
      }
    }
    throw new Error(message);
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/pdf')) {
    throw new Error('The server did not return a valid PDF document. Please try again.');
  }

  const blob = await res.blob();
  if (blob.size < 1024) {
    throw new Error('The generated PDF appears empty or incomplete. Please try again.');
  }

  // Validate PDF magic header bytes (%PDF-)
  const headerSlice = await blob.slice(0, 5).text();
  if (headerSlice !== '%PDF-') {
    throw new Error('The downloaded file failed PDF integrity validation. Please try again.');
  }

  const fallbackName = getCertificatePdfFilename(cert);
  const filename = extractFilenameFromHeader(res.headers.get('content-disposition'), fallbackName);
  return { blob, filename };
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Keep URL alive briefly so slow browsers complete the stream before revocation
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function downloadCertificatePdf(
  cert: CertificateRecord,
  scope: CertificateDownloadScope = 'student'
): Promise<string> {
  const { blob, filename } = await fetchVerifiedCertificatePdf(cert, scope);
  triggerBlobDownload(blob, filename);
  return filename;
}

export async function downloadCertificatesBulkZip(
  certs: CertificateRecord[],
  onProgress?: (current: number, total: number) => void
): Promise<void> {
  const zip = new JSZip();
  const usedNames = new Map<string, number>();

  for (let i = 0; i < certs.length; i++) {
    const cert = certs[i];
    const { blob, filename } = await fetchVerifiedCertificatePdf(cert, 'admin');
    const arrayBuf = await blob.arrayBuffer();

    // Prevent filename collisions when two students share the same name
    const count = usedNames.get(filename) || 0;
    usedNames.set(filename, count + 1);
    const zipEntryName =
      count === 0
        ? filename
        : filename.replace(/\.pdf$/i, `_${cert.registerNumber || cert.certificateCode}.pdf`);

    zip.file(zipEntryName, arrayBuf);
    if (onProgress) onProgress(i + 1, certs.length);
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  triggerBlobDownload(zipBlob, `CodeCraftC_Certificates_Bulk_${new Date().toISOString().slice(0, 10)}.zip`);
}
