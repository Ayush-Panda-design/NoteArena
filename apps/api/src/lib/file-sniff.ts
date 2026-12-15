import { extname } from "node:path";

export type SniffedFormat = "pdf" | "docx" | "txt" | "csv" | "xlsx";

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04];
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-

function startsWithBytes(buf: Buffer, magic: number[]): boolean {
  if (buf.length < magic.length) return false;
  return magic.every((byte, idx) => buf[idx] === byte);
}

/**
 * Sniffs file magic bytes in addition to checking the extension so renamed
 * executables or binary blobs cannot bypass upload validation.
 */
export function sniffUploadedFile(
  buffer: Buffer,
  filename: string,
): { ok: true; format: SniffedFormat } | { ok: false; reason: string } {
  const ext = extname(filename).toLowerCase();

  if (ext === ".pdf") {
    if (!startsWithBytes(buffer, PDF_MAGIC)) {
      return { ok: false, reason: "File content does not match PDF signature" };
    }
    return { ok: true, format: "pdf" };
  }

  if (ext === ".docx" || ext === ".xlsx") {
    if (!startsWithBytes(buffer, ZIP_MAGIC)) {
      return {
        ok: false,
        reason: `File content does not match ${ext.slice(1).toUpperCase()} archive signature`,
      };
    }
    return { ok: true, format: ext.slice(1) as "docx" | "xlsx" };
  }

  if (ext === ".txt" || ext === ".csv") {
    // Reject binary payloads containing NUL bytes
    const sample = buffer.subarray(0, Math.min(buffer.length, 4096));
    if (sample.includes(0x00)) {
      return {
        ok: false,
        reason: "Binary content is not allowed in text/CSV uploads",
      };
    }
    return { ok: true, format: ext.slice(1) as "txt" | "csv" };
  }

  return {
    ok: false,
    reason: `Unsupported file type '${ext || "unknown"}'. Allowed: PDF, DOCX, TXT, CSV, XLSX.`,
  };
}
