import type { Prisma } from "@prisma/client";
import type { UserRole } from "./constants";
import { classifyCourtCase } from "./alerts";
import {
  diffISTCalendarDays,
  formatDateIST,
  formatDateTimeIST,
  toISTDateString,
} from "./datetime";
import { buildCompliancePaymentUrl } from "./storage";

export const COURT_CASE_WITH_RELATIONS = {
  paidBy: { select: { id: true, name: true } },
  sentBy: { select: { id: true, name: true } },
  approvedBy: { select: { id: true, name: true } },
  rejectedBy: { select: { id: true, name: true } },
  documents: {
    include: { uploadedBy: { select: { id: true, name: true } } },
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
