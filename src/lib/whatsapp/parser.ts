import {
  COURT_CASE_STATUSES,
  formatAmountINR,
  type CourtCaseStatus,
} from "../constants";
import { isValidISTDateString, parseISTDate, IST_TIMEZONE } from "../datetime";
import type { RawCourtCaseFields } from "../courtCases";

export const MAX_WHATSAPP_MESSAGE_LENGTH = 4000;

export const WHATSAPP_GREETING_MESSAGE =
  "Welcome to Finance IMS. You can submit court case information and supporting documents through this chat. Please enter the case details using the provided format.";

export const WHATSAPP_DUPLICATE_CASE_MESSAGE =
  "An existing court case with this Court Number and Case Number has been found. Please check the case details or open the existing record.";

export const WHATSAPP_BLANK_TEMPLATE = [
  "Court Number: ",
  "Case Number: ",
  "Contempt Number: ",
  "RIT No: ",
  "Token: ",
  "Status: ",
  "Compliance Amount: ",
  "Hearing Date: ",
].join("\n");

export const WHATSAPP_DEMO_EXAMPLE = [
  "Court Number: Court 04",
  "Case Number: WP/DEMO/2026/002",
  "Contempt Number: CN/2026/09",
  "RIT No: RIT/2026/17",
  "Token: DEMO-002",
  "Status: Compliance",
  "Compliance Amount: 25000",
  "Hearing Date: 10-12-2026",
].join("\n");

type FieldKey = keyof RawCourtCaseFields;

// Recognized label aliases (normalized: lowercased, punctuation/extra spaces stripped)
const LABEL_ALIAS_MAP: Record<string, FieldKey> = {
  "court number": "court_number",
  "court no": "court_number",
  "court hall": "court_number",
  court: "court_number",
  bench: "court_number",

  "case number": "case_number",
  "case no": "case_number",
  "case id": "case_number",
  case: "case_number",

  "contempt number": "contempt_number",
  "contempt no": "contempt_number",
  contempt: "contempt_number",

  "rit no": "rit_number",
  "rit number": "rit_number",
  rit: "rit_number",
  "writ no": "rit_number",
  "writ number": "rit_number",

  token: "token",
  "token no": "token",
  "token number": "token",

  status: "status",
  "case status": "status",
  stage: "status",

  "compliance amount": "compliance_amount",
  "compliance amount inr": "compliance_amount",
  "compliance amt": "compliance_amount",
  amount: "compliance_amount",
  "amount inr": "compliance_amount",

  "hearing date": "hearing_date",
  "hearing date ist": "hearing_date",
  "next hearing date": "hearing_date",
  "next hearing": "hearing_date",
  "date of hearing": "hearing_date",
  date: "hearing_date",
};

const STATUS_CANONICAL_MAP: Record<string, CourtCaseStatus> = {
  admission: "Admission",
  compliance: "Compliance",
  "conditional appearance": "Conditional Appearance",
  "form 1": "Form 1",
  form1: "Form 1",
  "form 2": "Form 2",
  form2: "Form 2",
  "counter affidavit": "Counter-affidavit",
  counteraffidavit: "Counter-affidavit",
  disposed: "Disposed",
};

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function normalizeLabelKey(rawLabel: string): string {
  return rawLabel
    .toLowerCase()
    .replace(/[()._/-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeCanonicalStatus(raw: string): CourtCaseStatus | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const exact = COURT_CASE_STATUSES.find(
    (s) => s.toLowerCase() === trimmed.toLowerCase()
  );
  if (exact) return exact;

  const normalized = trimmed
    .toLowerCase()
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return STATUS_CANONICAL_MAP[normalized] ?? null;
}

/**
 * Normalizes unambiguous hearing date strings to IST YYYY-MM-DD.
 * Supports:
 * - YYYY-MM-DD (e.g., 2026-12-10)
 * - DD-MM-YYYY or DD/MM/YYYY (e.g., 10-12-2026 or 10/12/2026)
 * - DD Mon YYYY or DD Month YYYY (e.g., 10 Dec 2026, 10 December 2026)
 * Never guesses ambiguous or invalid calendar dates.
 */
export function normalizeHearingDateToIST(
  raw: string
): { ok: true; isoDate: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: "Hearing Date is required (use DD-MM-YYYY or YYYY-MM-DD)." };
  }

  // 1. YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    if (!isValidISTDateString(trimmed)) {
      return {
        ok: false,
        error: `Hearing Date "${trimmed}" is not a valid calendar date.`,
      };
    }
    return { ok: true, isoDate: trimmed };
  }

  // 2. DD-MM-YYYY or DD/MM/YYYY
  const dmy = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) {
      return {
        ok: false,
        error: `Hearing Date "${trimmed}" is invalid. Use DD-MM-YYYY (for example, 10-12-2026) or YYYY-MM-DD.`,
      };
    }
    const candidate = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (!isValidISTDateString(candidate)) {
      return {
        ok: false,
        error: `Hearing Date "${trimmed}" is not a valid calendar date.`,
      };
    }
    return { ok: true, isoDate: candidate };
  }

  // 3. DD Month YYYY (e.g., 10 December 2026 or 10 Dec 2026)
  const named = trimmed.match(/^(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})$/);
  if (named) {
    const day = Number(named[1]);
    const month = MONTH_NAME_MAP[named[2].toLowerCase()];
    const year = Number(named[3]);
    if (month && day >= 1 && day <= 31) {
      const candidate = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      if (isValidISTDateString(candidate)) {
        return { ok: true, isoDate: candidate };
      }
    }
    return {
      ok: false,
      error: `Hearing Date "${trimmed}" is not a valid calendar date.`,
    };
  }

  return {
    ok: false,
    error: `Hearing Date "${trimmed}" is not in a supported format. Use DD-MM-YYYY (e.g., 10-12-2026) or YYYY-MM-DD (e.g., 2026-12-10).`,
  };
}

export function formatLongDateIST(isoDate: string): string {
  try {
    const parsed = parseISTDate(isoDate);
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: IST_TIMEZONE,
      day: "2-digit",
      month: "long",
      year: "numeric",
    }).format(parsed);
  } catch {
    return isoDate;
  }
}

export function parseConfirmationReply(
  text: string
): "YES" | "NO" | null {
  const normalized = text
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/g, "")
    .trim();
  if (normalized === "yes" || normalized === "y" || normalized === "confirm") {
    return "YES";
  }
  if (
    normalized === "no" ||
    normalized === "n" ||
    normalized === "edit" ||
    normalized === "cancel"
  ) {
    return "NO";
  }
  return null;
}

export interface ParsedWhatsAppMessage {
  ok: boolean;
  fields: RawCourtCaseFields;
  normalizedStatus: CourtCaseStatus | null;
  normalizedHearingDate: string | null;
  errors: string[];
  missingFields: string[];
}

/**
 * Deterministic, transport-agnostic parser for structured WhatsApp court case messages.
 * Reusable by both the internal WhatsApp Simulator and future Meta WhatsApp Cloud API webhooks.
 */
export function parseWhatsAppCourtCaseMessage(
  rawMessage: string
): ParsedWhatsAppMessage {
  const errors: string[] = [];
  const missingFields: string[] = [];

  const extracted: Record<FieldKey, string> = {
    court_number: "",
    case_number: "",
    contempt_number: "",
    rit_number: "",
    token: "",
    status: "",
    hearing_date: "",
    compliance_amount: "",
  };

  if (!rawMessage || !rawMessage.trim()) {
    return {
      ok: false,
      fields: extracted as RawCourtCaseFields,
      normalizedStatus: null,
      normalizedHearingDate: null,
      errors: ["Message cannot be empty. Please paste the court case template and fill in the required fields."],
      missingFields: ["Court Number", "Case Number", "Status", "Hearing Date"],
    };
  }

  if (rawMessage.length > MAX_WHATSAPP_MESSAGE_LENGTH) {
    return {
      ok: false,
      fields: extracted as RawCourtCaseFields,
      normalizedStatus: null,
      normalizedHearingDate: null,
      errors: [
        `Message exceeds the maximum length of ${MAX_WHATSAPP_MESSAGE_LENGTH} characters.`,
      ],
      missingFields: [],
    };
  }

  const lines = rawMessage.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Match "Label: value" or "Label = value" (also allows "Label - value" only when label matches a known key)
    const colonIdx = line.indexOf(":");
    const eqIdx = line.indexOf("=");
    let sepIdx = -1;
    if (colonIdx > 0 && (eqIdx < 0 || colonIdx < eqIdx)) {
      sepIdx = colonIdx;
    } else if (eqIdx > 0) {
      sepIdx = eqIdx;
    }

    let rawLabel = "";
    let rawVal = "";

    if (sepIdx > 0) {
      rawLabel = line.slice(0, sepIdx);
      rawVal = line.slice(sepIdx + 1).trim();
    } else {
      const dashMatch = line.match(/^([A-Za-z0-9 ()/.]+?)\s+-\s+(.*)$/);
      if (dashMatch) {
        rawLabel = dashMatch[1];
        rawVal = dashMatch[2].trim();
      } else {
        continue;
      }
    }

    const mappedKey = LABEL_ALIAS_MAP[normalizeLabelKey(rawLabel)];
    if (!mappedKey) continue;

    // Clean placeholder dashes like "-" or "N/A" for optional fields
    if (
      (mappedKey === "contempt_number" ||
        mappedKey === "rit_number" ||
        mappedKey === "token" ||
        mappedKey === "compliance_amount") &&
      /^(-|n\/a|na|none|nil)$/i.test(rawVal)
    ) {
      extracted[mappedKey] = "";
    } else {
      extracted[mappedKey] = rawVal;
    }
  }

  if (!extracted.court_number) {
    missingFields.push("Court Number");
    errors.push("Court Number is required.");
  }

  if (!extracted.case_number) {
    missingFields.push("Case Number");
    errors.push("Case Number is required.");
  }

  let normalizedStatus: CourtCaseStatus | null = null;
  if (!extracted.status) {
    missingFields.push("Status");
    errors.push(
      `Status is required. Allowed values: ${COURT_CASE_STATUSES.join(", ")}.`
    );
  } else {
    normalizedStatus = normalizeCanonicalStatus(extracted.status);
    if (!normalizedStatus) {
      errors.push(
        `Invalid Status "${extracted.status}". Allowed statuses: ${COURT_CASE_STATUSES.join(", ")}.`
      );
    } else {
      extracted.status = normalizedStatus;
    }
  }

  let normalizedHearingDate: string | null = null;
  if (!extracted.hearing_date) {
    missingFields.push("Hearing Date");
    errors.push("Hearing Date is required (use DD-MM-YYYY or YYYY-MM-DD).");
  } else {
    const dateResult = normalizeHearingDateToIST(extracted.hearing_date);
    if (!dateResult.ok) {
      errors.push(dateResult.error);
    } else {
      normalizedHearingDate = dateResult.isoDate;
      extracted.hearing_date = dateResult.isoDate;
    }
  }

  // Compliance amount rules mirror the canonical court case creation service
  if (normalizedStatus === "Compliance") {
    const cleanedAmt = extracted.compliance_amount
      .replace(/[₹,]/g, "")
      .replace(/^rs\.?\s*/i, "")
      .trim();
    if (!cleanedAmt) {
      missingFields.push("Compliance Amount");
      errors.push("Compliance Amount (INR) is required when Status is Compliance.");
    } else {
      const num = Number(cleanedAmt);
      if (!Number.isFinite(num) || num <= 0) {
        errors.push(
          `Compliance Amount "${extracted.compliance_amount}" must be a positive number.`
        );
      } else {
        extracted.compliance_amount = String(Math.round(num * 100) / 100);
      }
    }
  } else {
    // Non-Compliance statuses must clear compliance amount per existing platform business rules
    extracted.compliance_amount = "";
  }

  return {
    ok: errors.length === 0,
    fields: extracted as RawCourtCaseFields,
    normalizedStatus,
    normalizedHearingDate,
    errors,
    missingFields,
  };
}

export function formatWhatsAppConfirmationPrompt(params: {
  courtNumber: string;
  caseNumber: string;
  contemptNumber: string | null;
  ritNumber: string | null;
  token: string | null;
  status: CourtCaseStatus;
  complianceAmount: number | null;
  hearingDateIso: string;
  documentName: string;
  conflictWarning?: string | null;
}): string {
  const lines = [
    "Please confirm the following court case details:",
    "",
    `Court Number: ${params.courtNumber}`,
    `Case Number: ${params.caseNumber}`,
  ];

  if (params.contemptNumber) {
    lines.push(`Contempt Number: ${params.contemptNumber}`);
  }
  if (params.ritNumber) {
    lines.push(`RIT No: ${params.ritNumber}`);
  }
  if (params.token) {
    lines.push(`Token: ${params.token}`);
  }

  lines.push(`Status: ${params.status}`);

  if (params.status === "Compliance" && params.complianceAmount !== null) {
    lines.push(
      `Compliance Amount: ${formatAmountINR(params.complianceAmount)}`
    );
  }

  lines.push(`Hearing Date: ${formatLongDateIST(params.hearingDateIso)}`);
  lines.push(`Document: ${params.documentName}`);

  if (params.conflictWarning) {
    lines.push("");
    lines.push(`Notice: ${params.conflictWarning}`);
  }

  lines.push("");
  lines.push("Reply YES to submit or NO to edit.");

  return lines.join("\n");
}

export function formatWhatsAppDirectSuccessReply(params: {
  courtNumber: string;
  caseNumber: string;
  status: string;
  submissionRef: string;
}): string {
  return [
    "Your court case has been successfully added to Finance IMS.",
    "",
    `Court Number: ${params.courtNumber}`,
    `Case Number: ${params.caseNumber}`,
    `Status: ${params.status}`,
    `Submission Reference: ${params.submissionRef}`,
    "",
    "The case is now available in the Court Cases register and Finance Secretary Dashboard.",
  ].join("\n");
}
