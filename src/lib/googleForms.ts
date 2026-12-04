import crypto from "crypto";

export const VERIFIED_GOOGLE_FORM_ID =
  "1VJRrKk9uJfP7TN6-ArscyQCIsWbo9Vv-t49XmSu0wh8";
export const VERIFIED_GOOGLE_SPREADSHEET_ID =
  "1Y-KvtAp5i2LsyZeoDEGKTRXlC_P9odrWtW3-TQji53c";

export const GOOGLE_FORM_SIGNATURE_HEADER = "x-gf-signature";
export const GOOGLE_FORM_TIMESTAMP_HEADER = "x-gf-timestamp";
export const MAX_GOOGLE_FORMS_REQUEST_BYTES = 12 * 1024 * 1024; // 12 MB ceiling (10 MB doc + multipart overhead)

export interface GoogleFormCanonicalPayload {
  timestamp: string;
  formId: string;
  responseId: string;
  submittedAt: string;
  respondentEmail: string;
  identityVerified: string;
  courtNumber: string;
  caseNumber: string;
  contemptNumber: string;
  ritNumber: string;
  token: string;
  status: string;
  hearingDate: string;
  complianceAmount: string;
  documentName: string;
  documentSha256: string;
}

function sanitizeCanonicalField(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

export function buildCanonicalSigningString(
  p: GoogleFormCanonicalPayload
): string {
  return [
    "v1",
    sanitizeCanonicalField(p.timestamp),
    sanitizeCanonicalField(p.formId),
    sanitizeCanonicalField(p.responseId),
    sanitizeCanonicalField(p.submittedAt),
    sanitizeCanonicalField(p.respondentEmail).toLowerCase(),
    sanitizeCanonicalField(p.identityVerified).toLowerCase(),
    sanitizeCanonicalField(p.courtNumber),
    sanitizeCanonicalField(p.caseNumber),
    sanitizeCanonicalField(p.contemptNumber),
    sanitizeCanonicalField(p.ritNumber),
    sanitizeCanonicalField(p.token),
    sanitizeCanonicalField(p.status),
    sanitizeCanonicalField(p.hearingDate),
    sanitizeCanonicalField(p.complianceAmount),
    sanitizeCanonicalField(p.documentName),
    sanitizeCanonicalField(p.documentSha256).toLowerCase(),
  ].join("\n");
}

export function signGoogleFormPayload(
  payload: GoogleFormCanonicalPayload,
  secret: string
): string {
  const canonical = buildCanonicalSigningString(payload);
  return crypto
    .createHmac("sha256", secret)
    .update(canonical, "utf8")
    .digest("hex");
}

export function verifyGoogleFormSignature(params: {
  payload: GoogleFormCanonicalPayload;
  providedSignature: string | null;
  timestampHeader: string | null;
  secret: string;
  maxSkewSeconds: number;
  nowMs?: number;
}): { ok: true } | { ok: false; error: string } {
  const tsRaw = (params.timestampHeader ?? "").trim();
  const sigRaw = (params.providedSignature ?? "").trim().toLowerCase();

  if (!tsRaw || !/^\d{10,13}$/.test(tsRaw)) {
    return { ok: false, error: "Missing or invalid X-GF-Timestamp header" };
  }
  if (!sigRaw || !/^[0-9a-f]{64}$/.test(sigRaw)) {
    return { ok: false, error: "Missing or invalid X-GF-Signature header" };
  }

  const tsSeconds =
    tsRaw.length === 13 ? Math.floor(Number(tsRaw) / 1000) : Number(tsRaw);
  const nowSeconds = Math.floor((params.nowMs ?? Date.now()) / 1000);
  if (
    !Number.isFinite(tsSeconds) ||
    Math.abs(nowSeconds - tsSeconds) > params.maxSkewSeconds
  ) {
    return {
      ok: false,
      error: "Request timestamp is outside the allowed validity window",
    };
  }

  const expected = signGoogleFormPayload(
    { ...params.payload, timestamp: tsRaw },
    params.secret
  );

  const a = Buffer.from(sigRaw, "hex");
  const b = Buffer.from(expected, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, error: "Invalid request signature" };
  }

  return { ok: true };
}

export function normalizeCaseKey(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}
