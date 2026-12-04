import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth";
import { COURT_CASE_STATUSES, PAYMENT_STATUSES } from "@/lib/constants";
import { formatDateIST, getTodayISTDateString } from "@/lib/datetime";
import { resolveAsOfDate } from "@/lib/alerts";
import {
  COURT_CASE_WITH_RELATIONS,
  createCourtCaseRecord,
  serializeCourtCaseWithRole,
} from "@/lib/courtCases";

export async function GET(request: Request) {
  const { user, errorResponse } = await requireApiAuth([
    "advocate",
    "secretary",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  const { searchParams } = new URL(request.url);
  const search = (searchParams.get("search") ?? "").trim().toLowerCase();
  const statusFilter = (searchParams.get("status") ?? "").trim();
  const paymentStatusFilter = (searchParams.get("paymentStatus") ?? "").trim();

  if (
    statusFilter &&
    statusFilter !== "ALL" &&
    !(COURT_CASE_STATUSES as readonly string[]).includes(statusFilter)
  ) {
    return NextResponse.json(
      { error: "Invalid status filter" },
      { status: 400 }
    );
  }

  if (
    paymentStatusFilter &&
    paymentStatusFilter !== "ALL" &&
    !(PAYMENT_STATUSES as readonly string[]).includes(paymentStatusFilter)
  ) {
    return NextResponse.json(
      { error: "Invalid payment status filter" },
      { status: 400 }
    );
  }

  const cases = await prisma.courtCase.findMany({
    where: {
      active: true,
      ...(statusFilter && statusFilter !== "ALL"
        ? { status: statusFilter }
        : {}),
      ...(paymentStatusFilter && paymentStatusFilter !== "ALL"
        ? { paymentStatus: paymentStatusFilter }
        : {}),
    },
    include: COURT_CASE_WITH_RELATIONS,
    orderBy: [{ hearingDate: "asc" }, { updatedAt: "desc" }],
  });

  const { now, asOfOverride } = resolveAsOfDate(searchParams.get("asOf"));
  const filtered = search
    ? cases.filter(
        (c) =>
          c.courtNumber.toLowerCase().includes(search) ||
          c.caseNumber.toLowerCase().includes(search) ||
          (c.contemptNumber ?? "").toLowerCase().includes(search) ||
          (c.ritNumber ?? "").toLowerCase().includes(search) ||
          (c.token ?? "").toLowerCase().includes(search) ||
          c.status.toLowerCase().includes(search)
      )
    : cases;

  const awaitingApprovalCount = await prisma.courtCase.count({
    where: { active: true, paymentStatus: "Sent" },
  });

  return NextResponse.json({
    cases: filtered.map((c) => serializeCourtCaseWithRole(c, now, user.role)),
    awaitingApprovalCount,
    todayIST: getTodayISTDateString(now),
    asOfIST: formatDateIST(now),
    asOfOverride,
  });
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireApiAuth(["advocate", "admin"]);
  if (errorResponse) return errorResponse;

  try {
    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.includes("multipart/form-data")) {
      return NextResponse.json(
        {
          error:
            "A document upload (PDF, DOC, or DOCX) is required when adding a court case",
        },
        { status: 400 }
      );
    }

    const formData = await request.formData();
    const fileEntry = formData.get("document");
    if (!(fileEntry instanceof File) || fileEntry.size === 0) {
      return NextResponse.json(
        { error: "Document upload is required when adding a case" },
        { status: 400 }
      );
    }

    const fileBuffer = Buffer.from(await fileEntry.arrayBuffer());
    const result = await createCourtCaseRecord({
      rawFields: {
        court_number: String(formData.get("court_number") ?? ""),
        case_number: String(formData.get("case_number") ?? ""),
        contempt_number: String(formData.get("contempt_number") ?? ""),
        rit_number: String(formData.get("rit_number") ?? ""),
        token: String(formData.get("token") ?? ""),
        status: String(formData.get("status") ?? "") as never,
        hearing_date: String(
          formData.get("hearing_date") ?? formData.get("date") ?? ""
        ),
        compliance_amount: String(formData.get("compliance_amount") ?? ""),
      },
      actorUserId: user.id,
      sourceChannel: "web_portal",
      documentUpload: {
        buffer: fileBuffer,
        originalName: fileEntry.name,
      },
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json(
      {
        courtCase: serializeCourtCaseWithRole(
          result.record,
          new Date(),
          user.role
        ),
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[POST /api/court-cases]", error);
    return NextResponse.json(
      { error: "Failed to create court case" },
      { status: 500 }
    );
  }
}
