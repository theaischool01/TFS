import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth";
import { formatDateTimeIST } from "@/lib/datetime";

// Lists any historical legacy WhatsApp Simulator records still marked PENDING_REVIEW
// so authorized advocates can safely resolve/reject them without touching the Google Form Intake Queue.
export async function GET() {
  const { errorResponse } = await requireApiAuth(["advocate", "admin"]);
  if (errorResponse) return errorResponse;

  const rows = await prisma.externalSubmission.findMany({
    where: {
      channel: "whatsapp_simulator",
      processingStatus: "PENDING_REVIEW",
    },
    select: {
      id: true,
      externalResponseId: true,
      submittedAt: true,
      courtNumber: true,
      caseNumber: true,
      status: true,
      reviewReason: true,
      conflictCaseId: true,
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  return NextResponse.json({
    pending: rows.map((r) => ({
      id: r.id,
      submissionRef: r.externalResponseId,
      submittedAtIST: formatDateTimeIST(r.submittedAt),
      courtNumber: r.courtNumber,
      caseNumber: r.caseNumber,
      status: r.status,
      reviewReason: r.reviewReason,
      conflictCaseId: r.conflictCaseId,
    })),
  });
}
