import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";

const resolveSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, "Please provide a resolution/rejection note (at least 3 characters)")
    .max(500)
    .optional()
    .default("Resolved legacy pending simulator submission without creating duplicate case"),
});

// Safely resolves/rejects legacy WhatsApp Simulator PENDING_REVIEW submissions
// without auto-importing or creating duplicate court cases, preserving full audit history.
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiAuth(["advocate", "admin"]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;

  try {
    const body = await request.json().catch(() => ({}));
    const parsed = resolveSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request" },
        { status: 400 }
      );
    }

    const existing = await prisma.externalSubmission.findUnique({
      where: { id },
      select: { id: true, channel: true, processingStatus: true },
    });

    if (!existing || existing.channel !== "whatsapp_simulator") {
      return NextResponse.json(
        { error: "Legacy WhatsApp Simulator pending record not found" },
        { status: 404 }
      );
    }

    if (existing.processingStatus !== "PENDING_REVIEW") {
      return NextResponse.json(
        {
          error: `Submission is already ${existing.processingStatus} and cannot be modified.`,
        },
        { status: 409 }
      );
    }

    const now = new Date();
    await prisma.$transaction(async (tx) => {
      const guard = await tx.externalSubmission.updateMany({
        where: {
          id,
          channel: "whatsapp_simulator",
          processingStatus: "PENDING_REVIEW",
        },
        data: {
          processingStatus: "REJECTED",
          reviewedById: user.id,
          reviewedAt: now,
          reviewNotes: parsed.data.reason,
          reviewReason: parsed.data.reason,
        },
      });
      if (guard.count === 0) {
        throw new Error("CONFLICT_ALREADY_PROCESSED");
      }

      await recordAuditLog({
        entityType: "ExternalSubmission",
        entityId: id,
        action: "UPDATE",
        actorId: user.id,
        oldValues: { processing_status: "PENDING_REVIEW" },
        newValues: {
          processing_status: "REJECTED",
          reason: parsed.data.reason,
          channel: "whatsapp_simulator",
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
        { error: "Submission was already resolved." },
        { status: 409 }
      );
    }
    console.error("[POST /api/whatsapp-simulator/pending/[id]/reject]", error);
    return NextResponse.json(
      { error: "Failed to resolve legacy simulator submission" },
      { status: 500 }
    );
  }
}
