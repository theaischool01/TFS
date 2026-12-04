import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import {
  createCourtCaseRecord,
  serializeCourtCaseWithRole,
} from "@/lib/courtCases";
import {
  readDocumentBufferWithFallback,
  removeStoredFileQuietly,
} from "@/lib/storage";

const approveSubmissionSchema = z.object({
  advocate_user_id: z
    .string()
    .trim()
    .min(1, "Please select an active advocate to attribute this case to"),
  review_notes: z.string().trim().max(1000).optional().default(""),
});

// Approves a Pending Review Google Form submission and imports it into CourtCase
// through the exact shared createCourtCaseRecord() service.
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user: reviewer, errorResponse } = await requireApiAuth([
    "advocate",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;

  try {
    const body = await request.json().catch(() => ({}));
    const parsed = approveSubmissionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid approval request" },
        { status: 400 }
      );
    }

    const { advocate_user_id, review_notes } = parsed.data;
    const targetAdvocate = await prisma.user.findUnique({
      where: { id: advocate_user_id },
      select: { id: true, name: true, email: true, role: true, active: true },
    });

    if (
      !targetAdvocate ||
      !targetAdvocate.active ||
      (targetAdvocate.role !== "advocate" && targetAdvocate.role !== "admin")
    ) {
      return NextResponse.json(
        {
          error:
            "Selected user must be an active Advocate or Admin account.",
        },
        { status: 400 }
      );
    }

    const submission = await prisma.externalSubmission.findUnique({
      where: { id },
    });

    if (!submission || submission.channel !== "google_forms") {
      return NextResponse.json(
        { error: "Google Form submission not found" },
        { status: 404 }
      );
    }

    if (submission.processingStatus !== "PENDING_REVIEW") {
      return NextResponse.json(
        {
          error: `Submission has already been processed (current state: ${submission.processingStatus}).`,
        },
        { status: 409 }
      );
    }

    if (!submission.docStoredPath || !submission.docOriginalName) {
      return NextResponse.json(
        { error: "Submission is missing a staged supporting document" },
        { status: 400 }
      );
    }

    let docBuffer: Buffer;
    try {
      docBuffer = await readDocumentBufferWithFallback(
        submission.docStoredPath,
        submission.docContent
      );
    } catch {
      return NextResponse.json(
        { error: "Staged document could not be loaded from storage" },
        { status: 404 }
      );
    }

    const now = new Date();
    const oldStagedPath = submission.docStoredPath;

    const creation = await createCourtCaseRecord({
      rawFields: {
        court_number: submission.courtNumber,
        case_number: submission.caseNumber,
        contempt_number: submission.contemptNumber ?? "",
        rit_number: submission.ritNumber ?? "",
        token: submission.token ?? "",
        status: submission.status as never,
        hearing_date: submission.hearingDateRaw,
        compliance_amount:
          submission.complianceAmount !== null &&
          submission.complianceAmount !== undefined
            ? String(submission.complianceAmount)
            : "",
      },
      actorUserId: targetAdvocate.id,
      sourceChannel: "google_forms",
      documentUpload: {
        buffer: docBuffer,
        originalName: submission.docOriginalName,
      },
      auditExtras: {
        google_form_id: submission.externalFormId,
        google_form_response_id: submission.externalResponseId,
        verified_by: reviewer.name,
        attributed_advocate: targetAdvocate.name,
        ...(submission.respondentEmail
          ? { respondent_email: submission.respondentEmail }
          : {}),
        ...(review_notes ? { review_notes } : {}),
      },
      afterCreateInTx: async (tx, createdCaseId) => {
        const guard = await tx.externalSubmission.updateMany({
          where: {
            id: submission.id,
            processingStatus: "PENDING_REVIEW",
          },
          data: {
            processingStatus: "IMPORTED",
            courtCaseId: createdCaseId,
            assignedAdvocateId: targetAdvocate.id,
            reviewedById: reviewer.id,
            reviewedAt: now,
            reviewNotes: review_notes || null,
            docContent: null, // Free duplicated staged bytes now stored on Document.content
          },
        });

        if (guard.count === 0) {
          throw new Error("CONFLICT_ALREADY_PROCESSED");
        }

        await recordAuditLog({
          entityType: "ExternalSubmission",
          entityId: submission.id,
          action: "UPDATE",
          actorId: reviewer.id,
          oldValues: { processing_status: "PENDING_REVIEW" },
          newValues: {
            processing_status: "IMPORTED",
            court_case_id: createdCaseId,
            attributed_advocate: targetAdvocate.name,
            review_notes: review_notes || "",
          },
          tx,
        });
      },
    });

    if (!creation.ok) {
      return NextResponse.json(
        { error: creation.error },
        { status: creation.status }
      );
    }

    // Best-effort cleanup of old intake-documents staging file once safely copied to court-cases/
    if (oldStagedPath.startsWith("intake-documents/")) {
      await removeStoredFileQuietly(oldStagedPath);
    }

    return NextResponse.json(
      {
        ok: true,
        submissionId: submission.id,
        courtCase: serializeCourtCaseWithRole(
          creation.record,
          now,
          reviewer.role
        ),
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof Error && error.message === "CONFLICT_ALREADY_PROCESSED") {
      return NextResponse.json(
        { error: "Submission was already approved or rejected." },
        { status: 409 }
      );
    }
    console.error("[POST /api/integrations/google-forms/submissions/[id]/approve]", error);
    return NextResponse.json(
      { error: "Failed to approve and import submission" },
      { status: 500 }
    );
  }
}
