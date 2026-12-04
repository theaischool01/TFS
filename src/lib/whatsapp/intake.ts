import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { getConfig } from "../config";
import type { SessionUser } from "../auth";
import {
  createCourtCaseRecord,
  findExactActiveCourtCaseDuplicate,
  validateCourtCaseSubmission,
  type ValidatedCourtCaseInput,
} from "../courtCases";
import { getTodayISTDateString } from "../datetime";
import {
  computeBufferSha256,
  validateUploadedDocument,
  type ValidatedDocumentFile,
} from "../storage";
import {
  WHATSAPP_DUPLICATE_CASE_MESSAGE,
  formatWhatsAppConfirmationPrompt,
  formatWhatsAppDirectSuccessReply,
  parseWhatsAppCourtCaseMessage,
} from "./parser";

const CONFIRMATION_TOKEN_TTL_SECONDS = 30 * 60; // 30 minutes

export function generateWhatsAppSubmissionRef(now: Date = new Date()): string {
  const datePart = getTodayISTDateString(now).replace(/-/g, "");
  const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `WA-SIM-${datePart}-${suffix}`;
}

export interface DuplicateActiveCaseSummary {
  id: string;
  courtNumber: string;
  caseNumber: string;
  status: string;
  paymentStatus: string;
}

interface ConfirmationTokenPayload {
  userId: string;
  submissionRef: string;
  messageSha256: string;
  documentSha256: string;
  exp: number;
}

function signTokenPayload(encoded: string): string {
  const { authSecret } = getConfig();
  return crypto
    .createHmac("sha256", authSecret)
    .update(`wa-sim-confirm:${encoded}`, "utf8")
    .digest("base64url");
}

export function createConfirmationToken(params: {
  userId: string;
  submissionRef: string;
  rawMessage: string;
  documentSha256: string;
}): string {
  const payload: ConfirmationTokenPayload = {
    userId: params.userId,
    submissionRef: params.submissionRef,
    messageSha256: crypto
      .createHash("sha256")
      .update(params.rawMessage, "utf8")
      .digest("hex"),
    documentSha256: params.documentSha256,
    exp: Math.floor(Date.now() / 1000) + CONFIRMATION_TOKEN_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  return `${encoded}.${signTokenPayload(encoded)}`;
}

export function verifyConfirmationToken(params: {
  token: string;
  userId: string;
  submissionRef: string;
  rawMessage: string;
  documentSha256: string;
}): { ok: true } | { ok: false; error: string } {
  const parts = params.token.trim().split(".");
  if (parts.length !== 2) {
    return {
      ok: false,
      error: "Invalid confirmation token. Please resend your details.",
    };
  }
  const [encoded, sig] = parts;
  if (!encoded || !sig) {
    return {
      ok: false,
      error: "Invalid confirmation token. Please resend your details.",
    };
  }

  const expectedSig = signTokenPayload(encoded);
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return {
      ok: false,
      error:
        "Confirmation token verification failed. Please resend your details.",
    };
  }

  let payload: ConfirmationTokenPayload;
  try {
    payload = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as ConfirmationTokenPayload;
  } catch {
    return { ok: false, error: "Malformed confirmation token." };
  }

  if (payload.exp < Math.floor(Date.now() / 1000)) {
    return {
      ok: false,
      error:
        "Confirmation session expired. Please resend your message and document to confirm again.",
    };
  }

  const actualMsgSha = crypto
    .createHash("sha256")
    .update(params.rawMessage, "utf8")
    .digest("hex");

  if (
    payload.userId !== params.userId ||
    payload.submissionRef !== params.submissionRef ||
    payload.messageSha256 !== actualMsgSha ||
    payload.documentSha256 !== params.documentSha256
  ) {
    return {
      ok: false,
      error:
        "Submission details or attached document changed after preview. Please review and confirm again.",
    };
  }

  return { ok: true };
}

export type ParseAndValidateDraftResult =
  | {
      ok: true;
      validated: ValidatedCourtCaseInput;
      document: ValidatedDocumentFile;
      documentSha256: string;
      confirmationMessage: string;
    }
  | {
      ok: false;
      kind: "validation_error";
      errors: string[];
      botReply: string;
    }
  | {
      ok: false;
      kind: "duplicate_case";
      existingCase: DuplicateActiveCaseSummary;
      errors: string[];
      botReply: string;
    };

/**
 * Shared parse + validation + document check + immediate duplicate-case check.
 * Never writes invalid or duplicate simulator messages to any review queue.
 */
export async function parseAndValidateWhatsAppDraft(params: {
  rawMessage: string;
  fileBuffer: Buffer | null;
  fileName: string;
  documentCount?: number;
}): Promise<ParseAndValidateDraftResult> {
  const errors: string[] = [];

  const parsed = parseWhatsAppCourtCaseMessage(params.rawMessage);
  if (!parsed.ok) {
    errors.push(...parsed.errors);
  }

  let validatedCase: ValidatedCourtCaseInput | null = null;
  if (parsed.ok) {
    const coreValidation = validateCourtCaseSubmission(parsed.fields);
    if (!coreValidation.ok) {
      errors.push(coreValidation.error);
    } else {
      validatedCase = coreValidation.data;
    }
  }

  let validatedDoc: ValidatedDocumentFile | null = null;
  if ((params.documentCount ?? (params.fileBuffer ? 1 : 0)) > 1) {
    errors.push(
      "Only one supporting document is allowed per court case submission."
    );
  } else if (!params.fileBuffer || params.fileBuffer.length === 0) {
    errors.push(
      "Supporting document is required. Please attach a PDF, DOC, or DOCX file (max 10 MB)."
    );
  } else {
    const docCheck = validateUploadedDocument(
      params.fileBuffer,
      params.fileName
    );
    if (!docCheck.ok) {
      errors.push(docCheck.error);
    } else {
      validatedDoc = docCheck.file;
    }
  }

  if (
    errors.length > 0 ||
    !validatedCase ||
    !validatedDoc ||
    !params.fileBuffer
  ) {
    const bulletList = errors.map((e) => `• ${e}`).join("\n");
    return {
      ok: false,
      kind: "validation_error",
      errors,
      botReply: `Some required details could not be validated:\n\n${bulletList}\n\nPlease edit your message or attachment and send again.`,
    };
  }

  // Immediate duplicate check for matching active (Court Number + Case Number)
  const existingCase = await findExactActiveCourtCaseDuplicate(
    validatedCase.courtNumber,
    validatedCase.caseNumber
  );

  if (existingCase) {
    return {
      ok: false,
      kind: "duplicate_case",
      existingCase,
      errors: [WHATSAPP_DUPLICATE_CASE_MESSAGE],
      botReply: WHATSAPP_DUPLICATE_CASE_MESSAGE,
    };
  }

  const documentSha256 = computeBufferSha256(params.fileBuffer);

  const confirmationMessage = formatWhatsAppConfirmationPrompt({
    courtNumber: validatedCase.courtNumber,
    caseNumber: validatedCase.caseNumber,
    contemptNumber: validatedCase.contemptNumber,
    ritNumber: validatedCase.ritNumber,
    token: validatedCase.token,
    status: validatedCase.status,
    complianceAmount: validatedCase.complianceAmount,
    hearingDateIso: validatedCase.hearingDateStr,
    documentName: validatedDoc.originalName,
    conflictWarning: null,
  });

  return {
    ok: true,
    validated: validatedCase,
    document: validatedDoc,
    documentSha256,
    confirmationMessage,
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

export type WhatsAppDirectSubmitResult =
  | {
      ok: true;
      httpStatus: 200 | 201;
      duplicate: boolean;
      submissionRef: string;
      submissionId: string;
      courtCaseId: string;
      courtNumber: string;
      caseNumber: string;
      status: string;
      paymentStatus: string;
      botReply: string;
    }
  | {
      ok: false;
      httpStatus: 400 | 403 | 409 | 500;
      duplicateCaseDetected?: boolean;
      existingCase?: DuplicateActiveCaseSummary;
      errors: string[];
      botReply: string;
    };

/**
 * Direct court case creation service for the authenticated WhatsApp Simulator.
 * Completely separate from the Google Form Intake Queue:
 * - Never routes WhatsApp Simulator submissions to Pending Review.
 * - Uses the authenticated active advocate/admin session as the trusted actor.
 * - Blocks duplicate active (Court Number + Case Number) cases immediately with 409.
 * - Enforces atomic idempotency via ExternalSubmission tracking (channel = whatsapp_simulator).
 */
export async function submitVerifiedWhatsAppSimulatorCase(params: {
  submissionRef: string;
  rawMessage: string;
  fileBuffer: Buffer;
  fileName: string;
  actorUser: SessionUser;
}): Promise<WhatsAppDirectSubmitResult> {
  if (
    !params.actorUser.active ||
    (params.actorUser.role !== "advocate" && params.actorUser.role !== "admin")
  ) {
    const msg = "Only active advocates and administrators can submit court cases.";
    return { ok: false, httpStatus: 403, errors: [msg], botReply: msg };
  }

  const uniqueWhere = {
    channel_externalFormId_externalResponseId: {
      channel: "whatsapp_simulator",
      externalFormId: "whatsapp_simulator",
      externalResponseId: params.submissionRef,
    },
  };

  // 1. Idempotency check BEFORE any write (protects repeated YES, double-clicks, retries)
  const existingSub = await prisma.externalSubmission.findUnique({
    where: uniqueWhere,
    select: {
      id: true,
      processingStatus: true,
      courtCaseId: true,
      courtNumber: true,
      caseNumber: true,
      status: true,
      courtCase: {
        select: {
          id: true,
          courtNumber: true,
          caseNumber: true,
          status: true,
          paymentStatus: true,
        },
      },
    },
  });

  if (existingSub && existingSub.processingStatus === "IMPORTED" && existingSub.courtCaseId) {
    const cNum = existingSub.courtCase?.courtNumber ?? existingSub.courtNumber;
    const caseNum = existingSub.courtCase?.caseNumber ?? existingSub.caseNumber;
    const st = existingSub.courtCase?.status ?? existingSub.status;
    const paySt = existingSub.courtCase?.paymentStatus ?? "Not due";
    return {
      ok: true,
      httpStatus: 200,
      duplicate: true,
      submissionRef: params.submissionRef,
      submissionId: existingSub.id,
      courtCaseId: existingSub.courtCaseId,
      courtNumber: cNum,
      caseNumber: caseNum,
      status: st,
      paymentStatus: paySt,
      botReply: formatWhatsAppDirectSuccessReply({
        courtNumber: cNum,
        caseNumber: caseNum,
        status: st,
        submissionRef: params.submissionRef,
      }),
    };
  }

  // 2. Full server-side re-parse, validation, and active duplicate guard
  const check = await parseAndValidateWhatsAppDraft({
    rawMessage: params.rawMessage,
    fileBuffer: params.fileBuffer,
    fileName: params.fileName,
    documentCount: 1,
  });

  if (!check.ok) {
    if (check.kind === "duplicate_case") {
      return {
        ok: false,
        httpStatus: 409,
        duplicateCaseDetected: true,
        existingCase: check.existingCase,
        errors: check.errors,
        botReply: check.botReply,
      };
    }
    return {
      ok: false,
      httpStatus: 400,
      duplicateCaseDetected: false,
      errors: check.errors,
      botReply: check.botReply,
    };
  }

  const d = check.validated;
  const docFile = check.document;
  const now = new Date();

  const rawPayloadJson = JSON.stringify({
    channel: "whatsapp_simulator",
    submission_ref: params.submissionRef,
    submitted_at: now.toISOString(),
    actor_user_id: params.actorUser.id,
    document_name: docFile.originalName,
    document_size_bytes: docFile.sizeBytes,
    document_sha256: check.documentSha256,
  });

  // 3. Direct transactional CourtCase + Document + AuditLog + idempotency tracker write
  let submissionId = "";
  try {
    const creation = await createCourtCaseRecord({
      rawFields: {
        court_number: d.courtNumber,
        case_number: d.caseNumber,
        contempt_number: d.contemptNumber ?? "",
        rit_number: d.ritNumber ?? "",
        token: d.token ?? "",
        status: d.status,
        hearing_date: d.hearingDateStr,
        compliance_amount:
          d.complianceAmount !== null ? String(d.complianceAmount) : "",
      },
      actorUserId: params.actorUser.id,
      sourceChannel: "whatsapp_simulator",
      documentUpload: {
        buffer: params.fileBuffer,
        originalName: docFile.originalName,
      },
      auditExtras: {
        submission_reference: params.submissionRef,
        intake_channel: "whatsapp_simulator",
      },
      afterCreateInTx: async (tx, createdCaseId) => {
        if (existingSub && existingSub.processingStatus === "FAILED") {
          const guard = await tx.externalSubmission.updateMany({
            where: {
              id: existingSub.id,
              processingStatus: "FAILED",
            },
            data: {
              submittedAt: now,
              processingStatus: "IMPORTED",
              reviewReason: null,
              courtNumber: d.courtNumber,
              caseNumber: d.caseNumber,
              contemptNumber: d.contemptNumber,
              ritNumber: d.ritNumber,
              token: d.token,
              status: d.status,
              hearingDateRaw: d.hearingDateStr,
              complianceAmount: d.complianceAmount,
              docOriginalName: docFile.originalName,
              docMimeType: docFile.mimeType,
              docSizeBytes: docFile.sizeBytes,
              docSha256: check.documentSha256,
              courtCaseId: createdCaseId,
              assignedAdvocateId: params.actorUser.id,
              reviewedById: params.actorUser.id,
              reviewedAt: now,
              reviewNotes: "Directly added via WhatsApp Simulator",
              rawPayloadJson,
            },
          });
          if (guard.count === 0) {
            throw new Error("CONFLICT_DUPLICATE_SUBMISSION");
          }
          submissionId = existingSub.id;
        } else {
          // Strict create() ensures concurrent YES races hit P2002 and roll back the duplicate CourtCase
          const sub = await tx.externalSubmission.create({
            data: {
              channel: "whatsapp_simulator",
              externalFormId: "whatsapp_simulator",
              externalResponseId: params.submissionRef,
              submittedAt: now,
              respondentEmail: params.actorUser.email,
              identityVerified: true,
              processingStatus: "IMPORTED",
              reviewReason: null,
              courtNumber: d.courtNumber,
              caseNumber: d.caseNumber,
              contemptNumber: d.contemptNumber,
              ritNumber: d.ritNumber,
              token: d.token,
              status: d.status,
              hearingDateRaw: d.hearingDateStr,
              complianceAmount: d.complianceAmount,
              docOriginalName: docFile.originalName,
              docMimeType: docFile.mimeType,
              docSizeBytes: docFile.sizeBytes,
              docSha256: check.documentSha256,
              courtCaseId: createdCaseId,
              assignedAdvocateId: params.actorUser.id,
              reviewedById: params.actorUser.id,
              reviewedAt: now,
              reviewNotes: "Directly added via WhatsApp Simulator",
              rawPayloadJson,
            },
            select: { id: true },
          });
          submissionId = sub.id;
        }
      },
    });

    if (!creation.ok) {
      return {
        ok: false,
        httpStatus: 400,
        errors: [creation.error],
        botReply: `Submission could not be saved: ${creation.error}`,
      };
    }

    return {
      ok: true,
      httpStatus: 201,
      duplicate: false,
      submissionRef: params.submissionRef,
      submissionId,
      courtCaseId: creation.record.id,
      courtNumber: creation.record.courtNumber,
      caseNumber: creation.record.caseNumber,
      status: creation.record.status,
      paymentStatus: creation.record.paymentStatus,
      botReply: formatWhatsAppDirectSuccessReply({
        courtNumber: creation.record.courtNumber,
        caseNumber: creation.record.caseNumber,
        status: creation.record.status,
        submissionRef: params.submissionRef,
      }),
    };
  } catch (error) {
    if (
      isUniqueConstraintError(error) ||
      (error instanceof Error &&
        error.message === "CONFLICT_DUPLICATE_SUBMISSION")
    ) {
      const raced = await prisma.externalSubmission.findUnique({
        where: uniqueWhere,
        select: {
          id: true,
          courtCaseId: true,
          courtNumber: true,
          caseNumber: true,
          status: true,
          courtCase: {
            select: { paymentStatus: true },
          },
        },
      });
      if (raced?.courtCaseId) {
        return {
          ok: true,
          httpStatus: 200,
          duplicate: true,
          submissionRef: params.submissionRef,
          submissionId: raced.id,
          courtCaseId: raced.courtCaseId,
          courtNumber: raced.courtNumber,
          caseNumber: raced.caseNumber,
          status: raced.status,
          paymentStatus: raced.courtCase?.paymentStatus ?? "Not due",
          botReply: formatWhatsAppDirectSuccessReply({
            courtNumber: raced.courtNumber,
            caseNumber: raced.caseNumber,
            status: raced.status,
            submissionRef: params.submissionRef,
          }),
        };
      }
    }
    throw error;
  }
}
