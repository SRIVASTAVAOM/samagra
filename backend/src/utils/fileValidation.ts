import path from 'path';

export interface FileSignatureRule {
  mime: string;
  extensions: string[];
  matches: (buffer: Buffer) => boolean;
}

const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const OLE2_HEADER = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

export const FILE_SIGNATURE_RULES: Record<string, FileSignatureRule> = {
  'image/jpeg': {
    mime: 'image/jpeg',
    extensions: ['.jpg', '.jpeg'],
    matches: (buffer) => buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
  },
  'image/png': {
    mime: 'image/png',
    extensions: ['.png'],
    matches: (buffer) => buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG_HEADER),
  },
  'image/webp': {
    mime: 'image/webp',
    extensions: ['.webp'],
    matches: (buffer) =>
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP',
  },
  'application/pdf': {
    mime: 'application/pdf',
    extensions: ['.pdf'],
    matches: (buffer) => buffer.length >= 4 && buffer.subarray(0, 4).toString('ascii') === '%PDF',
  },
  'application/msword': {
    mime: 'application/msword',
    extensions: ['.doc'],
    matches: (buffer) => buffer.length >= 8 && buffer.subarray(0, 8).equals(OLE2_HEADER),
  },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    extensions: ['.docx'],
    matches: (buffer) =>
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      buffer[2] === 0x03 &&
      buffer[3] === 0x04,
  },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    extensions: ['.xlsx'],
    matches: (buffer) =>
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      buffer[2] === 0x03 &&
      buffer[3] === 0x04,
  },
};

export const INLINE_SAFE_MIMES = new Set<string>([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

export function sanitizeFileName(rawName: string, fallback = 'file'): string {
  const base = path.basename(rawName || fallback);
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return fallback;
  }
  return cleaned;
}

export function normalizeMimeType(mime?: string | null): string {
  if (!mime) return '';
  const base = mime.split(';')[0].trim().toLowerCase();
  return base === 'image/jpg' ? 'image/jpeg' : base;
}

export function validateImageSignature(buffer: Buffer, ext: string): string | null {
  const normalizedExt = ext.toLowerCase();
  if ((normalizedExt === '.jpg' || normalizedExt === '.jpeg') && FILE_SIGNATURE_RULES['image/jpeg'].matches(buffer)) {
    return 'image/jpeg';
  }
  if (normalizedExt === '.png' && FILE_SIGNATURE_RULES['image/png'].matches(buffer)) {
    return 'image/png';
  }
  if (normalizedExt === '.webp' && FILE_SIGNATURE_RULES['image/webp'].matches(buffer)) {
    return 'image/webp';
  }
  return null;
}

export interface ValidateUploadInput {
  buffer: Buffer;
  fileName: string;
  allowedMimes: string[];
  declaredMime?: string | null;
}

export type ValidateUploadResult =
  | { valid: true; safeFileName: string; ext: string; verifiedMime: string }
  | { valid: false; error: string };

/**
 * Validates an uploaded buffer against an explicit MIME & extension allowlist
 * and requires matching magic bytes (fails closed when signatures do not match).
 */
export function validateUploadedFile(input: ValidateUploadInput): ValidateUploadResult {
  const safeFileName = sanitizeFileName(input.fileName, '');
  const ext = path.extname(safeFileName).toLowerCase();
  if (!safeFileName || !ext) {
    return { valid: false, error: 'A valid filename with an allowed extension is required.' };
  }

  const allowedRules = input.allowedMimes
    .map((m) => FILE_SIGNATURE_RULES[normalizeMimeType(m)])
    .filter((r): r is FileSignatureRule => Boolean(r));

  const ruleForExt = allowedRules.find((r) => r.extensions.includes(ext));
  if (!ruleForExt) {
    return { valid: false, error: `Unsupported file extension (${ext}).` };
  }

  const normalizedDeclared = normalizeMimeType(input.declaredMime);
  if (
    normalizedDeclared &&
    normalizedDeclared !== 'application/octet-stream' &&
    normalizedDeclared !== 'multipart/form-data' &&
    normalizedDeclared !== ruleForExt.mime
  ) {
    return { valid: false, error: `File MIME type (${normalizedDeclared}) does not match extension (${ext}).` };
  }

  if (!input.buffer || input.buffer.length === 0 || !ruleForExt.matches(input.buffer)) {
    return {
      valid: false,
      error: `Invalid or spoofed file content: bytes do not match expected ${ruleForExt.mime} format.`,
    };
  }

  return {
    valid: true,
    safeFileName,
    ext,
    verifiedMime: ruleForExt.mime,
  };
}

/**
 * Builds safe response headers for binary file downloads:
 * - Always prevents MIME sniffing via X-Content-Type-Options: nosniff
 * - Restricts Content-Disposition: inline strictly to verified image/PDF types
 */
export function getSafeDownloadHeaders(
  fileName: string,
  mimeType: string,
  buffer?: Buffer,
  requestedInline = false
): { contentType: string; contentDisposition: string; xContentTypeOptions: 'nosniff' } {
  const safeName = sanitizeFileName(fileName, 'document');
  const normalizedMime = normalizeMimeType(mimeType);
  const rule = FILE_SIGNATURE_RULES[normalizedMime];
  const signatureVerified = rule ? (!buffer || rule.matches(buffer)) : false;

  const canRenderInline = requestedInline && signatureVerified && INLINE_SAFE_MIMES.has(normalizedMime);
  const dispositionType = canRenderInline ? 'inline' : 'attachment';
  const responseMime = rule && signatureVerified ? rule.mime : 'application/octet-stream';

  return {
    contentType: responseMime,
    contentDisposition: `${dispositionType}; filename="${safeName}"`,
    xContentTypeOptions: 'nosniff',
  };
}
