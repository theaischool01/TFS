import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth";
import { EXTERNAL_SUBMISSION_STATUSES } from "@/lib/constants";
import { formatDateIST, formatDateTimeIST, parseISTDate } from "@/lib/datetime";

export async function GET(request: Request) {
  const { user, errorResponse } = await requireApiAuth(["advocate", "admin"]);
  if (errorResponse) return errorResponse;

  const { searchParams } = new URL(request.url);
  const statusFilter = (searchParams.get("status") ?? "PENDING_REVIEW").trim();

  if (
    statusFilter !== "ALL" &&
    !(EXTERNAL_SUBMISSION_STATUSES as readonly string[]).includes(statusFilter)
  ) {
    return NextResponse.json(
      { error: "Invalid submission status filter" },
      { status: 400 }
    );
  }

  // Exclusively scoped to Google Forms submissions across all status tabs and counters.
  const [rows, groupedCounts, advocates] = await Promise.all([
    prisma.externalSubmission.findMany({
      where: {
        channel: "google_forms",
        ...(statusFilter !== "ALL" ? { processingStatus: statusFilter } : {}),
      },
      select: {
        id: true,
        channel: true,
        externalFormId: true,
        externalResponseId: true,
        submittedAt: true,
        respondentEmail: true,
        identityVerified: true,
        processingStatus: true,
        reviewReason: true,
        courtNumber: true,
        caseNumber: true,
        contemptNumber: true,
        ritNumber: true,
        token: true,
        status: true,
        hearingDateRaw: true,
        complianceAmount: true,
        docOriginalName: true,
        docStoredPath: true,
        docMimeType: true,
        docSizeBytes: true,
        courtCaseId: true,
        conflictCaseId: true,
        assignedAdvocateId: true,
        assignedAdvocate: { select: { id: true, name: true, email: true } },
        reviewedBy: { select: { id: true, name: true } },
        reviewedAt: true,
        reviewNotes: true,
        createdAt: true,
      },
      orderBy: [{ createdAt: "desc" }],
      take: 100,
    }),
    prisma.externalSubmission.groupBy({
      by: ["processingStatus"],
      where: { channel: "google_forms" },
      _count: { _all: true },
    }),
    prisma.user.findMany({
      where: {
        active: true,
        role: { in: ["advocate", "admin"] },
      },
      select: { id: true, name: true, email: true, role: true },
      orderBy: [{ role: "desc" }, { name: "asc" }],
    }),
  ]);

  const conflictIds = Array.from(
    new Set(rows.map((r) => r.conflictCaseId).filter((id): id is string => Boolean(id)))
  );
  const conflictMap = new Map<
    string,
    { id: string; courtNumber: string; caseNumber: string; status: string; paymentStatus: string }
  >();
  if (conflictIds.length > 0) {
    const conflicts = await prisma.courtCase.findMany({
      where: { id: { in: conflictIds } },
      select: {
        id: true,
        courtNumber: true,
        caseNumber: true,
        status: true,
        paymentStatus: true,
      },
    });
    for (const c of conflicts) conflictMap.set(c.id, c);
  }

  const counts = {
    pendingReview: 0,
    imported: 0,
    rejected: 0,
    failed: 0,
  };
  for (const g of groupedCounts) {
    if (g.processingStatus === "PENDING_REVIEW") counts.pendingReview = g._count._all;
    else if (g.processingStatus === "IMPORTED") counts.imported = g._count._all;
    else if (g.processingStatus === "REJECTED") counts.rejected = g._count._all;
    else if (g.processingStatus === "FAILED") counts.failed = g._count._all;
  }

  return NextResponse.json({
    counts,
    currentUserId: user.id,
    advocates,
    submissions: rows.map((r) => {
      let hearingDateFormattedIST = r.hearingDateRaw;
      try {
        if (r.hearingDateRaw) {
          hearingDateFormattedIST = formatDateIST(parseISTDate(r.hearingDateRaw));
        }
      } catch {
        // Keep raw value on failed rows with invalid date
      }
      const conflictCase = r.conflictCaseId
        ? (conflictMap.get(r.conflictCaseId) ?? null)
        : null;

      return {
        id: r.id,
        channel: r.channel,
        external_form_id: r.externalFormId,
        external_response_id: r.externalResponseId,
        submitted_at: r.submittedAt.toISOString(),
        submitted_at_ist: formatDateTimeIST(r.submittedAt),
        respondent_email: r.respondentEmail,
        identity_verified: r.identityVerified,
        processing_status: r.processingStatus,
        review_reason: r.reviewReason,
        court_number: r.courtNumber,
        case_number: r.caseNumber,
        contempt_number: r.contemptNumber ?? "",
        rit_number: r.ritNumber ?? "",
        token: r.token ?? "",
        status: r.status,
        hearing_date: r.hearingDateRaw,
        hearingDateFormattedIST,
        compliance_amount: r.complianceAmount,
        doc_original_name: r.docOriginalName,
        doc_mime_type: r.docMimeType,
        doc_size_bytes: r.docSizeBytes,
        doc_download_url:
          r.docStoredPath || r.courtCaseId
            ? `/api/integrations/google-forms/submissions/${r.id}/document`
            : null,
        court_case_id: r.courtCaseId,
        conflict_case: conflictCase
          ? {
              id: conflictCase.id,
              court_number: conflictCase.courtNumber,
              case_number: conflictCase.caseNumber,
              status: conflictCase.status,
              payment_status: conflictCase.paymentStatus,
            }
          : null,
        assigned_advocate: r.assignedAdvocate,
        reviewed_by_name: r.reviewedBy?.name ?? null,
        reviewed_at_ist: r.reviewedAt ? formatDateTimeIST(r.reviewedAt) : null,
        review_notes: r.reviewNotes,
      };
    }),
  });
}
