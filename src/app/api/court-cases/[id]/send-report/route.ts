import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { formatDateTimeIST } from "@/lib/datetime";
import {
  COURT_CASE_WITH_RELATIONS,
  serializeCourtCaseWithRole,
} from "@/lib/courtCases";

// Narrowly scoped report-dispatch action: allowed ONLY for secretary and admin.
// Strict transition: Paid -> Sent (no skipping, double-click safe, does NOT change case status).
export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiAuth(["secretary", "admin"]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  const now = new Date();

  try {
    const existing = await prisma.courtCase.findFirst({
      where: { id, active: true },
      include: {
        documents: {
          where: { kind: "COMPLIANCE_REPORT", isCurrent: true },
          select: { id: true, reportNumber: true, originalName: true },
        },
      },
    });

    if (!existing) {
      return NextResponse.json(
        { error: "Court case not found" },
        { status: 404 }
      );
    }

    if (existing.paymentStatus !== "Paid") {
      return NextResponse.json(
        {
          error: `Cannot send compliance report when payment state is "${existing.paymentStatus}". Expected "Paid".`,
        },
        { status: 409 }
      );
    }

    const currentReport = existing.documents[0];
    if (!currentReport) {
      return NextResponse.json(
        { error: "No generated compliance report found for this case" },
        { status: 409 }
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const guard = await tx.courtCase.updateMany({
        where: {
          id,
          active: true,
          paymentStatus: "Paid",
        },
        data: {
          paymentStatus: "Sent",
          sentOn: now,
          sentById: user.id,
        },
      });

      if (guard.count === 0) {
        throw new Error("CONFLICT_ALREADY_SENT");
      }

      await recordAuditLog({
        entityType: "CourtCase",
        entityId: id,
        action: "UPDATE",
        actorId: user.id,
        oldValues: {
          payment_status: "Paid",
        },
        newValues: {
          payment_status: "Sent",
          sent_on: formatDateTimeIST(now),
          sent_by: user.name,
          compliance_report: currentReport.reportNumber ?? currentReport.originalName,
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
    if (error instanceof Error && error.message === "CONFLICT_ALREADY_SENT") {
      return NextResponse.json(
        { error: "Compliance report has already been sent." },
        { status: 409 }
      );
    }
    console.error("[POST /api/court-cases/[id]/send-report]", error);
    return NextResponse.json(
      { error: "Failed to send compliance report" },
      { status: 500 }
    );
  }
}
