import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { formatDateTimeIST } from "@/lib/datetime";
import {
  COURT_CASE_WITH_RELATIONS,
  serializeCourtCaseWithRole,
} from "@/lib/courtCases";

const rejectSchema = z.object({
  remark: z
    .string()
    .trim()
    .min(3, "A rejection remark (at least 3 characters) is required")
    .max(1000),
});

// Strict transition: Sent -> Pending (advocate and admin ONLY; secretary refused with 403).
// Preserves the rejected compliance report as a previous version in document history.
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiAuth(["advocate", "admin"]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  const now = new Date();

  try {
    const body = await request.json();
    const parsed = rejectSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Remark is required" },
        { status: 400 }
      );
    }

    const { remark } = parsed.data;

    const existing = await prisma.courtCase.findFirst({
      where: { id, active: true },
    });
    if (!existing) {
      return NextResponse.json(
        { error: "Court case not found" },
        { status: 404 }
      );
    }

    if (existing.paymentStatus !== "Sent") {
      return NextResponse.json(
        {
          error: `Payment state has already changed (current state: "${existing.paymentStatus}"). Refreshing row.`,
        },
        { status: 409 }
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const guard = await tx.courtCase.updateMany({
        where: {
          id,
          active: true,
          paymentStatus: "Sent",
        },
        data: {
          paymentStatus: "Pending",
          rejectionRemark: remark,
          rejectedOn: now,
          rejectedById: user.id,
        },
      });

      if (guard.count === 0) {
        throw new Error("CONFLICT_ALREADY_PROCESSED");
      }

      // Preserve the rejected compliance report as a non-current historical version
      await tx.document.updateMany({
        where: {
          courtCaseId: id,
          kind: "COMPLIANCE_REPORT",
          isCurrent: true,
        },
        data: { isCurrent: false },
      });

      await recordAuditLog({
        entityType: "CourtCase",
        entityId: id,
        action: "UPDATE",
        actorId: user.id,
        oldValues: {
          payment_status: "Sent",
          rejection_remark: existing.rejectionRemark ?? null,
        },
        newValues: {
          payment_status: "Pending",
          action_detail: "Compliance report rejected",
          rejection_remark: remark,
          rejected_on: formatDateTimeIST(now),
          rejected_by: user.name,
        },
        tx,
      });

      return tx.courtCase.findUniqueOrThrow({
        where: { id },
        include: COURT_CASE_WITH_RELATIONS,
      });
    });

    return NextResponse.json({
      courtCase: serializeCourtCaseWithRole(updated, now, user.role),
    });
  } catch (error) {
    if (error instanceof Error && error.message === "CONFLICT_ALREADY_PROCESSED") {
      return NextResponse.json(
        { error: "Compliance report has already been processed." },
        { status: 409 }
      );
    }
    console.error("[POST /api/court-cases/[id]/reject-compliance]", error);
    return NextResponse.json(
      { error: "Failed to reject compliance report" },
      { status: 500 }
    );
  }
}
