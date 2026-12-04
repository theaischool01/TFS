import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";

const rejectSubmissionSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, "Please enter a rejection reason (at least 3 characters)")
    .max(1000),
});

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
    const parsed = rejectSubmissionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Rejection reason required" },
        { status: 400 }
      );
    }

    const { reason } = parsed.data;
    const now = new Date();

    const existing = await prisma.externalSubmission.findUnique({
      where: { id },
      select: { id: true, channel: true, processingStatus: true },
    });
    if (!existing || existing.channel !== "google_forms") {
      return NextResponse.json(
        { error: "Google Form submission not found" },
        { status: 404 }
      );
    }
    if (existing.processingStatus !== "PENDING_REVIEW") {
      return NextResponse.json(
        {
          error: `Submission has already been processed (current state: ${existing.processingStatus}).`,
        },
        { status: 409 }
      );
    }

    await prisma.$transaction(async (tx) => {
      const guard = await tx.externalSubmission.updateMany({
        where: { id, processingStatus: "PENDING_REVIEW" },
        data: {
          processingStatus: "REJECTED",
          reviewedById: reviewer.id,
          reviewedAt: now,
          reviewNotes: reason,
          reviewReason: reason,
        },
      });
      if (guard.count === 0) {
        throw new Error("CONFLICT_ALREADY_PROCESSED");
      }

      await recordAuditLog({
        entityType: "ExternalSubmission",
        entityId: id,
        action: "UPDATE",
        actorId: reviewer.id,
        oldValues: { processing_status: "PENDING_REVIEW" },
        newValues: {
          processing_status: "REJECTED",
          reason,
        },
        tx,
      });
    });

    return NextResponse.json({
      ok: true,
      submissionId: id,
      processingStatus: "REJECTED",
    });
  } catch (error) {
    if (error instanceof Error && error.message === "CONFLICT_ALREADY_PROCESSED") {
      return NextResponse.json(
        { error: "Submission was already approved or rejected." },
        { status: 409 }
      );
    }
    console.error("[POST /api/integrations/google-forms/submissions/[id]/reject]", error);
    return NextResponse.json(
      { error: "Failed to reject submission" },
      { status: 500 }
    );
  }
}
