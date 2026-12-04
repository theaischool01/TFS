import { z } from "zod";
import type { Prisma } from "@prisma/client";
import {
  COURT_CASE_STATUSES,
  SOURCE_CHANNEL_LABELS,
  getExternalSourceLabel,
  type CourtCaseStatus,
  type SourceChannel,
  type UserRole,
} from "./constants";
import { classifyCourtCase } from "./alerts";
import { recordAuditLog } from "./audit";
import {
  diffISTCalendarDays,
  formatDateIST,
  formatDateTimeIST,
  isValidISTDateString,
  parseISTDate,
  toISTDateString,
} from "./datetime";
import { prisma, type AppTransactionClient } from "./prisma";
import {
  buildCompliancePaymentUrl,
  removeStoredFileQuietly,
  saveDocumentBuffer,
  toPrismaBytes,
  validateUploadedDocument,
} from "./storage";
import { normalizeCaseKey } from "./googleForms";

export const COURT_CASE_WITH_RELATIONS = {
  paidBy: { select: { id: true, name: true } },
  sentBy: { select: { id: true, name: true } },
  approvedBy: { select: { id: true, name: true } },
  rejectedBy: { select: { id: true, name: true } },
  documents: {
    select: {
      id: true,
      kind: true,
      originalName: true,
      mimeType: true,
      sizeBytes: true,
      version: true,
      isCurrent: true,
      reportNumber: true,
      uploadedAt: true,
      uploadedBy: { select: { id: true, name: true } },
    },
    orderBy: [{ uploadedAt: "desc" as const }],
  },
} satisfies Prisma.CourtCaseInclude;

export type CourtCaseWithRelations = Prisma.CourtCaseGetPayload<{
  include: typeof COURT_CASE_WITH_RELATIONS;
}>;

export interface SerializedDocument {
  id: string;
  kind: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  version: number;
  isCurrent: boolean;
  reportNumber: string | null;
  uploadedByName: string;
  uploadedAt: string;
  uploadedAtIST: string;
  downloadUrl: string;
}

export const courtCaseFieldsSchema = z.object({
  court_number: z.string().trim().min(1, "Court number is required").max(120),
  case_number: z.string().trim().min(1, "Case number is required").max(120),
  contempt_number: z.string().trim().max(120).optional().default(""),
  rit_number: z.string().trim().max(120).optional().default(""),
  token: z.string().trim().max(120).optional().default(""),
  status: z.enum(COURT_CASE_STATUSES, {
    errorMap: () => ({ message: "Invalid court case status" }),
  }),
  hearing_date: z
    .string()
    .trim()
    .refine(isValidISTDateString, "Hearing date must be YYYY-MM-DD (IST)"),
  compliance_amount: z.string().trim().optional().default(""),
});

export type RawCourtCaseFields = z.input<typeof courtCaseFieldsSchema>;

export interface ValidatedCourtCaseInput {
  courtNumber: string;
  caseNumber: string;
  contemptNumber: string | null;
  ritNumber: string | null;
  token: string | null;
  status: CourtCaseStatus;
  hearingDateStr: string;
  hearingDate: Date;
  complianceAmount: number | null;
  paymentStatus: "Pending" | "Not due";
}

// Single source of validation for both the web portal form and external integrations.
export function validateCourtCaseSubmission(
  rawFields: RawCourtCaseFields
):
  | { ok: true; data: ValidatedCourtCaseInput }
  | { ok: false; error: string } {
  const parsed = courtCaseFieldsSchema.safeParse(rawFields);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid court case data",
    };
  }

  const data = parsed.data;
  let complianceAmount: number | null = null;
  let paymentStatus: "Pending" | "Not due" = "Not due";

  if (data.status === "Compliance") {
    const cleanedAmount = data.compliance_amount
      .replace(/[₹,]/g, "")
      .replace(/^rs\.?\s*/i, "")
      .trim();
    if (!cleanedAmount) {
      return {
        ok: false,
        error: "Compliance amount is required when status is Compliance",
      };
    }
    const num = Number(cleanedAmount);
    if (!Number.isFinite(num) || num <= 0) {
      return {
        ok: false,
        error: "Compliance amount must be a positive number",
      };
    }
    complianceAmount = Math.round(num * 100) / 100;
    paymentStatus = "Pending";
  }

  return {
    ok: true,
    data: {
      courtNumber: data.court_number,
      caseNumber: data.case_number,
      contemptNumber: data.contempt_number || null,
      ritNumber: data.rit_number || null,
      token: data.token || null,
      status: data.status,
      hearingDateStr: data.hearing_date,
      hearingDate: parseISTDate(data.hearing_date),
      complianceAmount,
      paymentStatus,
    },
  };
}

export async function findConflictingActiveCourtCase(
  courtNumber: string,
  caseNumber: string
): Promise<{
  id: string;
  courtNumber: string;
  caseNumber: string;
  status: string;
  paymentStatus: string;
} | null> {
  const normCourt = normalizeCaseKey(courtNumber);
  const normCase = normalizeCaseKey(caseNumber);

  const candidates = await prisma.courtCase.findMany({
    where: {
      active: true,
      caseNumber: { equals: caseNumber.trim(), mode: "insensitive" },
    },
    select: {
      id: true,
      courtNumber: true,
      caseNumber: true,
      status: true,
      paymentStatus: true,
    },
  });

  // Prefer exact (courtNumber + caseNumber) match; fall back to same active caseNumber
  const exact = candidates.find(
    (c) =>
      normalizeCaseKey(c.caseNumber) === normCase &&
      normalizeCaseKey(c.courtNumber) === normCourt
  );
  if (exact) return exact;

  return candidates.find((c) => normalizeCaseKey(c.caseNumber) === normCase) ?? null;
}

// Strict (Court Number + Case Number) active duplicate check used by the WhatsApp Simulator.
export async function findExactActiveCourtCaseDuplicate(
  courtNumber: string,
  caseNumber: string
): Promise<{
  id: string;
  courtNumber: string;
  caseNumber: string;
  status: string;
  paymentStatus: string;
} | null> {
  const normCourt = normalizeCaseKey(courtNumber);
  const normCase = normalizeCaseKey(caseNumber);

  const activeCases = await prisma.courtCase.findMany({
    where: { active: true },
    select: {
      id: true,
      courtNumber: true,
      caseNumber: true,
      status: true,
      paymentStatus: true,
    },
  });

  return (
    activeCases.find(
      (c) =>
        normalizeCaseKey(c.courtNumber) === normCourt &&
        normalizeCaseKey(c.caseNumber) === normCase
    ) ?? null
  );
}

export interface StagedCaseDocumentInput {
  originalName: string;
  storedPath: string;
  mimeType: string;
  sizeBytes: number;
  content: Uint8Array<ArrayBuffer> | null;
}

export interface CreateCourtCaseParams {
  rawFields: RawCourtCaseFields;
  actorUserId: string;
  sourceChannel?: SourceChannel;
  documentUpload?: {
    buffer: Buffer;
    originalName: string;
  };
  stagedDocument?: StagedCaseDocumentInput;
  auditExtras?: Record<string, unknown>;
  afterCreateInTx?: (
    tx: AppTransactionClient,
    createdCaseId: string
  ) => Promise<void>;
}

export type CreateCourtCaseResult =
  | { ok: true; record: CourtCaseWithRelations }
  | { ok: false; status: number; error: string };

// Shared transactional court-case creation service reused by web portal,
// direct Google Forms auto-import, and Pending Review approval.
export async function createCourtCaseRecord(
  params: CreateCourtCaseParams
): Promise<CreateCourtCaseResult> {
  const validated = validateCourtCaseSubmission(params.rawFields);
  if (!validated.ok) {
    return { ok: false, status: 400, error: validated.error };
  }

  let newStoredPathToRollback: string | null = null;
  let docMeta: StagedCaseDocumentInput;

  if (params.documentUpload) {
    const docCheck = validateUploadedDocument(
      params.documentUpload.buffer,
      params.documentUpload.originalName
    );
    if (!docCheck.ok) {
      return { ok: false, status: 400, error: docCheck.error };
    }

    const storedPath = await saveDocumentBuffer(
      "court-cases",
      docCheck.file.extension,
      params.documentUpload.buffer
    );
    newStoredPathToRollback = storedPath;
    docMeta = {
      originalName: docCheck.file.originalName,
      storedPath,
      mimeType: docCheck.file.mimeType,
      sizeBytes: docCheck.file.sizeBytes,
      content: toPrismaBytes(params.documentUpload.buffer),
    };
  } else if (params.stagedDocument) {
    docMeta = params.stagedDocument;
  } else {
    return {
      ok: false,
      status: 400,
      error: "Document upload is required when adding a case",
    };
  }

  const sourceChannel: SourceChannel = params.sourceChannel ?? "web_portal";
  const d = validated.data;

  try {
    const created = await prisma.$transaction(async (tx) => {
      const record = await tx.courtCase.create({
        data: {
          courtNumber: d.courtNumber,
          caseNumber: d.caseNumber,
          contemptNumber: d.contemptNumber,
          ritNumber: d.ritNumber,
          token: d.token,
          status: d.status,
          hearingDate: d.hearingDate,
          complianceAmount: d.complianceAmount,
          paymentStatus: d.paymentStatus,
          sourceChannel,
          active: true,
        },
      });

      const doc = await tx.document.create({
        data: {
          courtCaseId: record.id,
          kind: "CASE_DOCUMENT",
          originalName: docMeta.originalName,
          storedPath: docMeta.storedPath,
          mimeType: docMeta.mimeType,
          sizeBytes: docMeta.sizeBytes,
          content: docMeta.content,
          version: 1,
          isCurrent: true,
          uploadedById: params.actorUserId,
        },
      });

      await recordAuditLog({
        entityType: "CourtCase",
        entityId: record.id,
        action: "CREATE",
        actorId: params.actorUserId,
        oldValues: null,
        newValues: {
          court_number: record.courtNumber,
          case_number: record.caseNumber,
          contempt_number: record.contemptNumber ?? "",
          rit_number: record.ritNumber ?? "",
          token: record.token ?? "",
          status: record.status,
          hearing_date: d.hearingDateStr,
          compliance_amount: d.complianceAmount,
          payment_status: d.paymentStatus,
          source: SOURCE_CHANNEL_LABELS[sourceChannel],
          document: `${doc.originalName} (v${doc.version})`,
          ...(params.auditExtras ?? {}),
        },
        tx,
      });

      if (params.afterCreateInTx) {
        await params.afterCreateInTx(tx, record.id);
      }

      return tx.courtCase.findUniqueOrThrow({
        where: { id: record.id },
        include: COURT_CASE_WITH_RELATIONS,
      });
    });

    return { ok: true, record: created };
  } catch (error) {
    if (newStoredPathToRollback) {
      await removeStoredFileQuietly(newStoredPathToRollback);
    }
    throw error;
  }
}

export function canRoleViewDocument(
  viewerRole: UserRole,
  doc: { kind: string; isCurrent: boolean },
  casePaymentStatus: string
): boolean {
  if (viewerRole === "secretary" || viewerRole === "admin") return true;
  if (viewerRole !== "advocate") return false;
  // Unsent compliance reports (paymentStatus === "Paid") are visible only to Secretary/Admin until Sent
  if (
    doc.kind === "COMPLIANCE_REPORT" &&
    doc.isCurrent &&
    casePaymentStatus === "Paid"
  ) {
    return false;
  }
  return true;
}

export function serializeCourtCaseWithRole(
  c: CourtCaseWithRelations,
  now: Date,
  viewerRole: UserRole
) {
  const cls = classifyCourtCase(c, now);
  const visibleDocs: SerializedDocument[] = c.documents
    .filter((d) => canRoleViewDocument(viewerRole, d, c.paymentStatus))
    .map((d) => ({
      id: d.id,
      kind: d.kind,
      originalName: d.originalName,
      mimeType: d.mimeType,
      sizeBytes: d.sizeBytes,
      version: d.version,
      isCurrent: d.isCurrent,
      reportNumber: d.reportNumber,
      uploadedByName: d.uploadedBy.name,
      uploadedAt: d.uploadedAt.toISOString(),
      uploadedAtIST: formatDateTimeIST(d.uploadedAt),
      downloadUrl: `/api/documents/${d.id}/download`,
    }));

  const currentDocument =
    visibleDocs.find((d) => d.kind === "CASE_DOCUMENT" && d.isCurrent) ?? null;
  const currentComplianceReport =
    visibleDocs.find((d) => d.kind === "COMPLIANCE_REPORT" && d.isCurrent) ??
    null;

  const hearingDateStr = toISTDateString(c.hearingDate);
  const hearingDateFormattedIST = formatDateIST(c.hearingDate);

  // Hide unsent payment details from advocate until Secretary sends report (keep visible when Sent/Approved/Pending-after-reject)
  const hideUnsentPaidDetails =
    viewerRole === "advocate" && c.paymentStatus === "Paid";

  const sourceChannel = c.sourceChannel || "web_portal";

  return {
    id: c.id,
    court_number: c.courtNumber,
    case_number: c.caseNumber,
    contempt_number: c.contemptNumber ?? "",
    rit_number: c.ritNumber ?? "",
    token: c.token ?? "",
    status: c.status,
    hearing_date: hearingDateStr,
    hearingDateFormattedIST,
    date: hearingDateStr,
    dateFormattedIST: hearingDateFormattedIST,
    compliance_amount: c.complianceAmount ?? null,
    payment_status: c.paymentStatus,
    payment_reference: hideUnsentPaidDetails ? null : (c.paymentReference ?? null),
    paid_on: hideUnsentPaidDetails
      ? null
      : c.paidOn
        ? c.paidOn.toISOString()
        : null,
    paid_on_ist: hideUnsentPaidDetails
      ? null
      : c.paidOn
        ? formatDateTimeIST(c.paidOn)
        : null,
    paid_by_name: hideUnsentPaidDetails ? null : (c.paidBy?.name ?? null),
    sent_on: c.sentOn ? c.sentOn.toISOString() : null,
    sent_on_ist: c.sentOn ? formatDateTimeIST(c.sentOn) : null,
    sent_by_name: c.sentBy?.name ?? null,
    approved_on: c.approvedOn ? c.approvedOn.toISOString() : null,
    approved_on_ist: c.approvedOn ? formatDateTimeIST(c.approvedOn) : null,
    approved_by_name: c.approvedBy?.name ?? null,
    approval_remark: c.approvalRemark ?? null,
    rejection_remark: c.rejectionRemark ?? null,
    rejected_on_ist: c.rejectedOn ? formatDateTimeIST(c.rejectedOn) : null,
    rejected_by_name: c.rejectedBy?.name ?? null,
    source_channel: sourceChannel,
    source_label: getExternalSourceLabel(sourceChannel),
    payment_url:
      c.paymentStatus === "Pending" &&
      (viewerRole === "secretary" || viewerRole === "admin")
        ? buildCompliancePaymentUrl(c.id)
        : null,
    current_document: currentDocument,
    current_compliance_report: currentComplianceReport,
    documents: visibleDocs,
    isPending: cls.isPending,
    isOverdue: cls.isOverdue,
    isHearingToday: cls.isHearingToday,
    isHearingNext7Days: cls.isHearingNext7Days,
    isHearingNext7ExclToday: cls.isHearingNext7ExclToday,
    bucket: cls.bucket,
    daysLeft: cls.daysLeft,
    daysUntilHearing: diffISTCalendarDays(now, c.hearingDate),
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}
