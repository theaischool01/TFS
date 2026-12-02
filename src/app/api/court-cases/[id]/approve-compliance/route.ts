import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { COURT_CASE_STATUSES } from "@/lib/constants";
import { formatDateTimeIST } from "@/lib/datetime";
import {
  COURT_CASE_WITH_RELATIONS,
  serializeCourtCaseWithRole,
} from "@/lib/courtCases";

const approveSchema = z.object({
  new_status: z.enum(COURT_CASE_STATUSES).optional().default("Disposed"),
  remark: z.string().trim().max(1000).optional(),
});

// Strict transition: Sent -> Approved (advocate and admin ONLY; secretary refused with 403).
// Updates case status ONLY at this approval step.
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiAuth(["advocate", "admin"]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  const now = new Date();

  try {
    const body = await request.json().catch(() => ({}));
    const parsed = approveSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid case status" },
        { status: 400 }
      );
    }

    const { new_status, remark } = parsed.data;
    const cleanRemark = remark && remark.length > 0 ? remark : null;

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
          paymentStatus: "Approved",
          status: new_status,
          approvedOn: now,
          approvedById: user.id,
          approvalRemark: cleanRemark,
        },
      });

      if (guard.count === 0) {
        throw new Error("CONFLICT_ALREADY_PROCESSED");
      }

      const oldValues: Record<string, unknown> = {
        payment_status: "Sent",
        status: existing.status,
      };
      const newValues: Record<string, unknown> = {
        payment_status: "Approved",
        status: new_status,
        approved_on: formatDateTimeIST(now),
        approved_by: user.name,
      };
      if (cleanRemark) {
        oldValues.approval_remark = existing.approvalRemark ?? null;
        newValues.approval_remark = cleanRemark;
      }

      await recordAuditLog({
        entityType: "CourtCase",
        entityId: id,
        action: "UPDATE",
        actorId: user.id,
        oldValues,
        newValues,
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
        { error: "Compliance report has already been approved or returned." },
        { status: 409 }
      );
    }
    console.error("[POST /api/court-cases/[id]/approve-compliance]", error);
    return NextResponse.json(
      { error: "Failed to approve compliance report" },
      { status: 500 }
    );
  }
}
