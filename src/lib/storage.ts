import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { getConfig } from "./config";

export const MAX_DOCUMENT_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export type StorageBucket = "court-cases" | "compliance-reports";

export interface ValidatedDocumentFile {
  extension: ".pdf" | ".doc" | ".docx";
  mimeType: string;
  sizeBytes: number;
  originalName: string;
}

const PDF_MAGIC = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
const DOC_OLE_MAGIC = Buffer.from([
  0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1,
]); // Legacy MS Word OLE2
const ZIP_MAGIC_LOCAL = Buffer.from([0x50, 0x4b, 0x03, 0x04]); // PK.. (DOCX/OOXML)

export function sanitizeOriginalFileName(rawName: string): string {
  const base = path.basename(rawName || "document").trim();
  const cleaned = base.replace(/[^\w.\- ()]/g, "_").slice(0, 180);
  return cleaned || "document";
}

// Validates size, extension, AND binary magic bytes (never trusts extension or client MIME alone).
export function validateUploadedDocument(
  buffer: Buffer,
  rawName: string
): { ok: true; file: ValidatedDocumentFile } | { ok: false; error: string } {
  if (!buffer || buffer.length === 0) {
    return { ok: false, error: "Uploaded document is empty" };
  }
  if (buffer.length > MAX_DOCUMENT_SIZE_BYTES) {
    return {
      ok: false,
      error: "Document exceeds the maximum allowed size of 10 MB",
    };
  }

  const originalName = sanitizeOriginalFileName(rawName);
  const ext = path.extname(originalName).toLowerCase();

  if (ext === ".pdf") {
    if (buffer.length < 5 || !buffer.subarray(0, 5).equals(PDF_MAGIC)) {
      return {
        ok: false,
        error: "File content does not match a valid PDF document",
      };
    }
    return {
      ok: true,
      file: {
        extension: ".pdf",
        mimeType: "application/pdf",
        sizeBytes: buffer.length,
        originalName,
      },
    };
  }

  if (ext === ".doc") {
    if (buffer.length < 8 || !buffer.subarray(0, 8).equals(DOC_OLE_MAGIC)) {
      return {
        ok: false,
        error: "File content does not match a valid DOC (Word 97-2003) document",
      };
    }
    return {
      ok: true,
      file: {
        extension: ".doc",
        mimeType: "application/msword",
        sizeBytes: buffer.length,
        originalName,
      },
    };
  }

  if (ext === ".docx") {
    const isZip =
      buffer.length >= 4 && buffer.subarray(0, 4).equals(ZIP_MAGIC_LOCAL);
    const hasWordEntries =
      buffer.includes(Buffer.from("[Content_Types].xml", "utf8")) ||
      buffer.includes(Buffer.from("word/", "utf8"));
    if (!isZip || !hasWordEntries) {
      return {
        ok: false,
        error: "File content does not match a valid DOCX document",
      };
    }
    return {
      ok: true,
      file: {
        extension: ".docx",
        mimeType:
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        sizeBytes: buffer.length,
        originalName,
      },
    };
  }

  return {
    ok: false,
    error: "Only PDF, DOC, and DOCX files are allowed (max 10 MB)",
  };
}

function getStorageRoot(): string {
  const { uploadStorageDir } = getConfig();
  return path.resolve(process.cwd(), uploadStorageDir);
}

// Single storage boundary so local disk storage can be replaced with cloud object storage later.
export async function saveDocumentBuffer(
  bucket: StorageBucket,
  extension: ".pdf" | ".doc" | ".docx",
  buffer: Buffer
): Promise<string> {
  const root = getStorageRoot();
  const dir = path.join(root, bucket);
  await fs.mkdir(dir, { recursive: true });

  const generatedName = `${crypto.randomUUID()}${extension}`;
  const fullPath = path.join(dir, generatedName);
  await fs.writeFile(fullPath, buffer);

  return `${bucket}/${generatedName}`;
}

export async function readDocumentBuffer(storedPath: string): Promise<Buffer> {
  const root = getStorageRoot();
  const normalized = storedPath.replace(/\\/g, "/").replace(/^\/+/, "");
  const resolved = path.resolve(root, normalized);
  if (!resolved.startsWith(`${root}${path.sep}`)) {
    throw new Error("Invalid document storage path");
  }
  return fs.readFile(resolved);
}

export async function removeStoredFileQuietly(
  storedPath: string
): Promise<void> {
  try {
    const root = getStorageRoot();
    const normalized = storedPath.replace(/\\/g, "/").replace(/^\/+/, "");
    const resolved = path.resolve(root, normalized);
    if (resolved.startsWith(`${root}${path.sep}`)) {
      await fs.unlink(resolved);
    }
  } catch {
    // Best-effort cleanup for rolled-back uploads
  }
}

export function buildCompliancePaymentUrl(caseId: string): string {
  const { paymentLinkBaseUrl } = getConfig();
  const sep = paymentLinkBaseUrl.includes("?") ? "&" : "?";
  return `${paymentLinkBaseUrl}${sep}caseId=${encodeURIComponent(caseId)}`;
}
