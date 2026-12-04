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
import {
  generateComplianceReportNumber,
  generateComplianceReportPdf,
} from "@/lib/pdf";
import {
  removeStoredFileQuietly,
  saveDocumentBuffer,
  toPrismaBytes,
} from "@/lib/storage";

const paySchema = z.object({
  payment_reference: z
    .string()
    .trim()
    .min(2, "Payment reference number is required")
    .max(120),
});

// Narrowly scoped payment confirmation action: allowed ONLY for secretary and admin.
// Strict transition: Pending -> Paid (never skips, double-click safe, does NOT change case status).
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiAuth(["secretary", "admin"]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  let storedReportPath: string | null = null;

  try {
    const body = await request.json();
    const parsed = paySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid payment details" },
        { status: 400 }
      );
    }

    const { payment_reference } = parsed.data;
    const now = new Date();

    const existing = await prisma.courtCase.findFirst({
      where: { id, active: true },
    });
    if (!existing) {
      return NextResponse.json(
        { error: "Court case not found" },
        { status: 404 }
      );
    }

    if (existing.status !== "Compliance") {
      return NextResponse.json(
        { error: "Payment is only allowed for cases in Compliance status" },
        { status: 409 }
      );
    }

    if (existing.paymentStatus !== "Pending") {
      return NextResponse.json(
        {
          error: `Cannot confirm payment when payment state is "${existing.paymentStatus}". Expected "Pending".`,
        },
        { status: 409 }
      );
    }

    if (!existing.complianceAmount || existing.complianceAmount <= 0) {
      return NextResponse.json(
        { error: "Compliance amount is missing on this court case" },
        { status: 400 }
      );
    }

    const reportNumber = generateComplianceReportNumber(now);
    const pdfBuffer = generateComplianceReportPdf({
      reportNumber,
      courtNumber: existing.courtNumber,
      caseNumber: existing.caseNumber,
      contemptNumber: existing.contemptNumber,
      ritNumber: existing.ritNumber,
      token: existing.token,
      status: existing.status,
      hearingDate: existing.hearingDate,
      complianceAmount: existing.complianceAmount,
      paymentReference: payment_reference,
      paidOn: now,
      paidByName: user.name,
      generatedAt: now,
    });

    storedReportPath = await saveDocumentBuffer(
      "compliance-reports",
      ".pdf",
      pdfBuffer
    );

    const updated = await prisma.$transaction(async (tx) => {
      // Atomic conditional update prevents double-click or concurrent duplicate payments
      const guard = await tx.courtCase.updateMany({
        where: {
          id,
          active: true,
          status: "Compliance",
          paymentStatus: "Pending",
        },
        data: {
          paymentStatus: "Paid",
          paymentReference: payment_reference,
          paidOn: now,
          paidById: user.id,
          sentOn: null,
          sentById: null,
          approvedOn: null,
          approvedById: null,
        },
      });

      if (guard.count === 0) {
        throw new Error("CONFLICT_ALREADY_PROCESSED");
      }

      const latestVersion = await tx.document.aggregate({
        where: { courtCaseId: id, kind: "COMPLIANCE_REPORT" },
        _max: { version: true },
      });
      const nextVersion = (latestVersion._max.version ?? 0) + 1;

      await tx.document.updateMany({
        where: { courtCaseId: id, kind: "COMPLIANCE_REPORT", isCurrent: true },
        data: { isCurrent: false },
      });

      const reportFileName = `Compliance_Report_${reportNumber}.pdf`;
      const reportDoc = await tx.document.create({
        data: {
          courtCaseId: id,
          kind: "COMPLIANCE_REPORT",
          originalName: reportFileName,
          storedPath: storedReportPath!,
          mimeType: "application/pdf",
          sizeBytes: pdfBuffer.length,
          content: toPrismaBytes(pdfBuffer),
          version: nextVersion,
          isCurrent: true,
          reportNumber,
          uploadedById: user.id,
          uploadedAt: now,
        },
      });

      await recordAuditLog({
        entityType: "CourtCase",
        entityId: id,
        action: "UPDATE",
        actorId: user.id,
        oldValues: {
          payment_status: "Pending",
          payment_reference: existing.paymentReference ?? "",
        },
        newValues: {
          payment_status: "Paid",
          payment_reference,
          compliance_amount: existing.complianceAmount,
          paid_on: formatDateTimeIST(now),
          paid_by: user.name,
          compliance_report: `${reportDoc.originalName} (${reportNumber}, v${reportDoc.version})`,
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
      reportNumber,
    });
  } catch (error) {
    if (storedReportPath) {
      await removeStoredFileQuietly(storedReportPath);
    }
    if (error instanceof Error && error.message === "CONFLICT_ALREADY_PROCESSED") {
      return NextResponse.json(
        {
          error:
            "Payment was already recorded or case is no longer in Pending state.",
        },
        { status: 409 }
      );
    }
    console.error("[POST /api/court-cases/[id]/pay]", error);
    return NextResponse.json(
      { error: "Failed to record compliance payment" },
      { status: 500 }
    );
  }
}
