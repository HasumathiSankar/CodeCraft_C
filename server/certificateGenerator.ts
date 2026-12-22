import fs from 'fs';
import path from 'path';
import { jsPDF } from 'jspdf';
import { CertificateRecord, ExaminationSettings } from '../src/types.ts';
import { OFFICIAL_CERTIFICATE_DATE_RANGE, OFFICIAL_DEPARTMENT } from './db.ts';

const CERT_ASSETS_DIR = path.resolve(process.cwd(), 'public', 'assets', 'cert');
const CERT_FONTS_DIR = path.resolve(process.cwd(), 'server', 'fonts');

const ASSET_FILES = {
  participationTemplate: path.join(CERT_ASSETS_DIR, 'participation_template.png'),
  achievementTemplate: path.join(CERT_ASSETS_DIR, 'achievement_template.png'),
  facultyCoordinatorsSig: path.join(CERT_ASSETS_DIR, 'sig_faculty_coordinators.png'),
  hodSig: path.join(CERT_ASSETS_DIR, 'sig_hod.png'),
};

const FONT_FILES = {
  serifBoldItalic: {
    file: path.join(CERT_FONTS_DIR, 'LiberationSerif-BoldItalic.ttf'),
    vfsName: 'LiberationSerif-BoldItalic.ttf',
    family: 'CertSerif',
    style: 'bolditalic' as const,
  },
  serifItalic: {
    file: path.join(CERT_FONTS_DIR, 'LiberationSerif-Italic.ttf'),
    vfsName: 'LiberationSerif-Italic.ttf',
    family: 'CertSerif',
    style: 'italic' as const,
  },
  sansBold: {
    file: path.join(CERT_FONTS_DIR, 'LiberationSans-Bold.ttf'),
    vfsName: 'LiberationSans-Bold.ttf',
    family: 'CertSans',
    style: 'bold' as const,
  },
  sansRegular: {
    file: path.join(CERT_FONTS_DIR, 'LiberationSans-Regular.ttf'),
    vfsName: 'LiberationSans-Regular.ttf',
    family: 'CertSans',
    style: 'normal' as const,
  },
};

const assetDataUrlCache = new Map<string, string>();
const fontBase64Cache = new Map<string, string>();

function loadLocalPngAsDataUrl(filePath: string, label: string): string {
  const cached = assetDataUrlCache.get(filePath);
  if (cached) return cached;
  if (!fs.existsSync(filePath)) {
    throw new CertificateAssetError(`Required certificate asset is missing: ${label} (${path.basename(filePath)}).`);
  }
  const buf = fs.readFileSync(filePath);
  if (buf.length < 64) {
    throw new CertificateAssetError(`Required certificate asset is corrupted or empty: ${label}.`);
  }
  const dataUrl = `data:image/png;base64,${buf.toString('base64')}`;
  assetDataUrlCache.set(filePath, dataUrl);
  return dataUrl;
}

function loadFontBase64(filePath: string, label: string): string {
  const cached = fontBase64Cache.get(filePath);
  if (cached) return cached;
  if (!fs.existsSync(filePath)) {
    throw new CertificateAssetError(`Required certificate font is missing: ${label} (${path.basename(filePath)}).`);
  }
  const base64 = fs.readFileSync(filePath).toString('base64');
  fontBase64Cache.set(filePath, base64);
  return base64;
}

function registerEmbeddedFonts(doc: jsPDF): void {
  for (const font of Object.values(FONT_FILES)) {
    const b64 = loadFontBase64(font.file, font.vfsName);
    doc.addFileToVFS(font.vfsName, b64);
    doc.addFont(font.vfsName, font.family, font.style, 'Identity-H');
  }
}

export class CertificateAssetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CertificateAssetError';
  }
}

export class CertificateValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CertificateValidationError';
  }
}

function detectJsPdfImageFormat(dataUrl: string): 'PNG' | 'JPEG' | null {
  const lower = dataUrl.slice(0, 40).toLowerCase();
  if (lower.startsWith('data:image/png;base64,')) return 'PNG';
  if (lower.startsWith('data:image/jpeg;base64,') || lower.startsWith('data:image/jpg;base64,')) return 'JPEG';
  return null;
}

function fitFontSize(
  doc: jsPDF,
  text: string,
  maxWidthMm: number,
  initialSizePt: number,
  minSizePt: number
): number {
  let size = initialSizePt;
  doc.setFontSize(size);
  while (size > minSizePt && doc.getTextWidth(text) > maxWidthMm) {
    size -= 0.5;
    doc.setFontSize(size);
  }
  return size;
}

function sanitizePdfText(value: string): string {
  return value
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function formatScoreValue(val: number): string {
  const rounded = Number(val.toFixed(2));
  if (Number.isInteger(rounded)) return String(rounded);
  return rounded.toFixed(2).replace(/\.?0+$/, '');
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

export function buildCertificateDownloadFilename(cert: Pick<CertificateRecord, 'certificateType' | 'studentName'>): string {
  const prefix = cert.certificateType === 'ACHIEVEMENT' ? 'Achievement_Certificate' : 'Participation_Certificate';
  const cleanedName = sanitizePdfText(cert.studentName || 'Student')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9\s_-]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 60) || 'Student';
  return `${prefix}_${cleanedName}.pdf`;
}

export function buildContentDispositionHeader(filename: string): string {
  const asciiFallback = filename.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '');
  const encoded = encodeURIComponent(filename);
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

export function assertCertificateAssetsReady(): void {
  loadLocalPngAsDataUrl(ASSET_FILES.participationTemplate, 'Participation Certificate Template');
  loadLocalPngAsDataUrl(ASSET_FILES.achievementTemplate, 'Achievement Certificate Template');
  loadLocalPngAsDataUrl(ASSET_FILES.facultyCoordinatorsSig, 'Faculty Coordinators Signature');
  loadLocalPngAsDataUrl(ASSET_FILES.hodSig, 'HoD, AI & DS Signature');
  for (const font of Object.values(FONT_FILES)) {
    loadFontBase64(font.file, font.vfsName);
  }
}

export function generateCertificatePdfBuffer(
  cert: CertificateRecord,
  settings: ExaminationSettings
): Buffer {
  const studentName = sanitizePdfText(cert.studentName || '');
  const yearOfStudy = sanitizePdfText(cert.yearOfStudy || '');
  const certificateCode = sanitizePdfText(cert.certificateCode || '');

  if (!studentName) {
    throw new CertificateValidationError('Student name is missing from the certificate record.');
  }
  if (!yearOfStudy) {
    throw new CertificateValidationError('Student year of study is missing from the certificate record.');
  }
  if (!certificateCode) {
    throw new CertificateValidationError('Certificate ID is missing from the certificate record.');
  }

  const isAchievement = cert.certificateType === 'ACHIEVEMENT';
  const templateDataUrl = isAchievement
    ? loadLocalPngAsDataUrl(ASSET_FILES.achievementTemplate, 'Achievement Certificate Template')
    : loadLocalPngAsDataUrl(ASSET_FILES.participationTemplate, 'Participation Certificate Template');

  // Verify approved signature assets are available when rendering Achievement (or if custom overrides missing)
  const facSigDataUrl = settings.facultyCoordinatorsSigUrl && detectJsPdfImageFormat(settings.facultyCoordinatorsSigUrl)
    ? settings.facultyCoordinatorsSigUrl
    : loadLocalPngAsDataUrl(ASSET_FILES.facultyCoordinatorsSig, 'Faculty Coordinators Signature');
  const hodSigDataUrl = settings.hodSigUrl && detectJsPdfImageFormat(settings.hodSigUrl)
    ? settings.hodSigUrl
    : loadLocalPngAsDataUrl(ASSET_FILES.hodSig, 'HoD, AI & DS Signature');

  // A4 Landscape: 297 × 210 mm
  const PAGE_W = 297;
  const PAGE_H = 210;
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });
  registerEmbeddedFonts(doc);

  // Preserve exact 3:2 (1536×1024) aspect ratio of the master artwork on a matching warm ivory A4 page
  const IMG_W = PAGE_W; // 297 mm
  const IMG_H = (PAGE_W * 1024) / 1536; // 198 mm exactly
  const OX = 0;
  const OY = (PAGE_H - IMG_H) / 2; // 6 mm top & bottom balanced ivory mat

  // Subtle matching warm ivory background with crisp navy perimeter trim
  doc.setFillColor(252, 248, 238);
  doc.rect(0, 0, PAGE_W, PAGE_H, 'F');
  doc.setFillColor(16, 44, 84);
  doc.rect(0, 0, PAGE_W, 1.4, 'F');
  doc.rect(0, PAGE_H - 1.4, PAGE_W, 1.4, 'F');

  // Master certificate background artwork (preserves exact logos, borders, ribbons, badge, laptop, date range)
  doc.addImage(templateDataUrl, 'PNG', OX, OY, IMG_W, IMG_H, undefined, 'FAST');

  // Helper converting fractional template coordinates (0..1) to A4 mm coordinates
  const px = (fx: number) => OX + fx * IMG_W;
  const py = (fy: number) => OY + fy * IMG_H;

  // Dynamic Student Name
  doc.setFont('CertSerif', 'bolditalic');
  doc.setTextColor(14, 39, 78);
  const nameY = isAchievement ? 0.533 : 0.627;
  const nameFont = fitFontSize(doc, studentName, IMG_W * 0.49, 29, 14);
  doc.setFontSize(nameFont);
  doc.text(studentName, px(0.5), py(nameY), { align: 'center' });

  // Dynamic Year & Department
  doc.setFont('CertSerif', 'italic');
  doc.setTextColor(14, 39, 78);
  const yearDeptLine = `of ${yearOfStudy} \u2013 ${OFFICIAL_DEPARTMENT}`;
  const ydY = isAchievement ? 0.578 : 0.679;
  const ydFont = fitFontSize(doc, yearDeptLine, IMG_W * 0.56, 13.5, 9.5);
  doc.setFontSize(ydFont);
  doc.text(yearDeptLine, px(0.5), py(ydY), { align: 'center' });

  // Achievement metrics (ONLY on ACHIEVEMENT certificates — strictly omitted on Participation)
  if (isAchievement) {
    if (typeof cert.marksObtained !== 'number' || typeof cert.percentage !== 'number') {
      throw new CertificateValidationError('Verified examination marks are missing for this Achievement certificate.');
    }
    const marksText = `${formatScoreValue(cert.marksObtained)} / 100`;
    const pctText = `${formatScoreValue(cert.percentage)}%`;

    doc.setFont('CertSans', 'bold');
    doc.setTextColor(14, 39, 78);

    // Achievement metrics placement
    const marksFont = fitFontSize(doc, marksText, IMG_W * 0.18, 15.5, 10.5);
    doc.setFontSize(marksFont);
    doc.text(marksText, px(0.326), py(0.765), { align: 'center' });

    const pctFont = fitFontSize(doc, pctText, IMG_W * 0.19, 15.5, 10.5);
    doc.setFontSize(pctFont);
    doc.text(pctText, px(0.548), py(0.765), { align: 'center' });
  }

  // Official approved signatures (Faculty Coordinators & HoD, AI & DS) on BOTH certificates
  // Preserving exact natural aspect ratios (151x56 and 222x62) centered above each gold signature line
  const facFmt = detectJsPdfImageFormat(facSigDataUrl) || 'PNG';
  const hodFmt = detectJsPdfImageFormat(hodSigDataUrl) || 'PNG';
  const facCenter = isAchievement ? 0.421 : 0.402;
  const hodCenter = isAchievement ? 0.690 : 0.647;
  const sigBottomY = isAchievement ? 0.899 : 0.896;

  const facH = IMG_H * 0.048;
  const facW = facH * (151 / 56);
  const hodH = IMG_H * 0.045;
  const hodW = hodH * (222 / 62);

  doc.addImage(facSigDataUrl, facFmt, px(facCenter) - facW / 2, py(sigBottomY) - facH, facW, facH, undefined, 'FAST');
  doc.addImage(hodSigDataUrl, hodFmt, px(hodCenter) - hodW / 2, py(sigBottomY) - hodH, hodW, hodH, undefined, 'FAST');

  // Bottom-Left: Certificate ID & Actual Issue Date (NO QR code, NO verify URL)
  const idMaxW = IMG_W * (isAchievement ? 0.22 : 0.205);
  const idText = `Certificate ID : ${certificateCode}`;
  const issuedText = `Issued Date : ${formatIssueDate(cert.issuedAt)}`;

  doc.setFont('CertSans', 'bold');
  doc.setTextColor(14, 39, 78);
  const idFont = fitFontSize(doc, idText, idMaxW, 8.6, 6.2);
  doc.setFontSize(idFont);
  doc.text(idText, px(0.056), py(0.888));

  doc.setFont('CertSans', 'normal');
  doc.setTextColor(44, 66, 98);
  const issuedFont = fitFontSize(doc, issuedText, idMaxW, 8.0, 6.0);
  doc.setFontSize(issuedFont);
  doc.text(issuedText, px(0.056), py(0.918));

  // Metadata properties for PDF readers
  doc.setProperties({
    title: isAchievement
      ? `Certificate of Achievement - ${studentName}`
      : `Certificate of Participation - ${studentName}`,
    subject: `${OFFICIAL_CERTIFICATE_DATE_RANGE} - CodeCraft C: From Syntax to Solutions`,
    author: 'Jansons Institute of Technology (Autonomous) - Iterators Club',
    creator: 'CodeCraft C Examination Portal',
  });

  const arrayBuffer = doc.output('arraybuffer');
  const pdfBuffer = Buffer.from(arrayBuffer);

  if (pdfBuffer.length < 1024 || pdfBuffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw new Error('Generated PDF output failed integrity validation.');
  }

  return pdfBuffer;
}
