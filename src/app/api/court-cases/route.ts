import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { COURT_CASE_STATUSES, PAYMENT_STATUSES } from "@/lib/constants";
import {
  formatDateIST,
  getTodayISTDateString,
  isValidISTDateString,
  parseISTDate,
} from "@/lib/datetime";
import { resolveAsOfDate } from "@/lib/alerts";
import {
  COURT_CASE_WITH_RELATIONS,
  serializeCourtCaseWithRole,
} from "@/lib/courtCases";
import {
  removeStoredFileQuietly,
  saveDocumentBuffer,
  validateUploadedDocument,
} from "@/lib/storage";

const courtCaseFieldsSchema = z.object({
  court_number: z.string().trim().min(1, "Court number is required").max(120),
  case_number: z.string().trim().min(1, "Case number is required").max(120),
  contempt_number: z.string().trim().max(120).optional().default(""),
  rit_number: z.string().trim().max(120).optional().default(""),
  token: z.string().trim().max(120).optional().default(""),
  status: z.enum(COURT_CASE_STATUSES, {
    errorMap: () => ({ message: "Invalid court case status" }),
  }),
  hearing_date: z
    .string()
    .trim()
    .refine(isValidISTDateString, "Hearing date must be YYYY-MM-DD (IST)"),
  compliance_amount: z.string().trim().optional().default(""),
});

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

  let storedPath: string | null = null;

  try {
    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.includes("multipart/form-data")) {
      return NextResponse.json(
        { error: "A document upload (PDF, DOC, or DOCX) is required when adding a court case" },
        { status: 400 }
      );
    }

    const formData = await request.formData();
    const rawFields = {
      court_number: String(formData.get("court_number") ?? ""),
      case_number: String(formData.get("case_number") ?? ""),
      contempt_number: String(formData.get("contempt_number") ?? ""),
      rit_number: String(formData.get("rit_number") ?? ""),
      token: String(formData.get("token") ?? ""),
      status: String(formData.get("status") ?? ""),
      hearing_date: String(
        formData.get("hearing_date") ?? formData.get("date") ?? ""
      ),
      compliance_amount: String(formData.get("compliance_amount") ?? ""),
    };

    const parsed = courtCaseFieldsSchema.safeParse(rawFields);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid court case data" },
        { status: 400 }
      );
    }

    const fileEntry = formData.get("document");
    if (!(fileEntry instanceof File) || fileEntry.size === 0) {
      return NextResponse.json(
        { error: "Document upload is required when adding a case" },
        { status: 400 }
      );
    }

    const fileBuffer = Buffer.from(await fileEntry.arrayBuffer());
    const docCheck = validateUploadedDocument(fileBuffer, fileEntry.name);
    if (!docCheck.ok) {
      return NextResponse.json({ error: docCheck.error }, { status: 400 });
    }

    const data = parsed.data;
    let complianceAmount: number | null = null;
    let paymentStatus = "Not due";

    if (data.status === "Compliance") {
      if (!data.compliance_amount) {
        return NextResponse.json(
          { error: "Compliance amount is required when status is Compliance" },
          { status: 400 }
        );
      }
      const num = Number(data.compliance_amount);
      if (!Number.isFinite(num) || num <= 0) {
        return NextResponse.json(
          { error: "Compliance amount must be a positive number" },
          { status: 400 }
        );
      }
      complianceAmount = Math.round(num * 100) / 100;
      paymentStatus = "Pending";
    }

    const hearingDate = parseISTDate(data.hearing_date);
    storedPath = await saveDocumentBuffer(
      "court-cases",
      docCheck.file.extension,
      fileBuffer
    );

    const created = await prisma.$transaction(async (tx) => {
      const record = await tx.courtCase.create({
        data: {
          courtNumber: data.court_number,
          caseNumber: data.case_number,
          contemptNumber: data.contempt_number || null,
          ritNumber: data.rit_number || null,
          token: data.token || null,
          status: data.status,
          hearingDate,
          complianceAmount,
          paymentStatus,
          active: true,
        },
      });

      const doc = await tx.document.create({
        data: {
          courtCaseId: record.id,
          kind: "CASE_DOCUMENT",
          originalName: docCheck.file.originalName,
          storedPath: storedPath!,
          mimeType: docCheck.file.mimeType,
          sizeBytes: docCheck.file.sizeBytes,
          version: 1,
          isCurrent: true,
          uploadedById: user.id,
        },
      });

      await recordAuditLog({
        entityType: "CourtCase",
        entityId: record.id,
        action: "CREATE",
        actorId: user.id,
        oldValues: null,
        newValues: {
          court_number: record.courtNumber,
          case_number: record.caseNumber,
          contempt_number: record.contemptNumber ?? "",
          rit_number: record.ritNumber ?? "",
          token: record.token ?? "",
          status: record.status,
          hearing_date: data.hearing_date,
          compliance_amount: complianceAmount,
          payment_status: paymentStatus,
          document: `${doc.originalName} (v${doc.version})`,
        },
        tx,
      });

      return tx.courtCase.findUniqueOrThrow({
        where: { id: record.id },
        include: COURT_CASE_WITH_RELATIONS,
      });
    });

    return NextResponse.json(
      { courtCase: serializeCourtCaseWithRole(created, new Date(), user.role) },
      { status: 201 }
    );
  } catch (error) {
    if (storedPath) {
      await removeStoredFileQuietly(storedPath);
    }
    console.error("[POST /api/court-cases]", error);
    return NextResponse.json(
      { error: "Failed to create court case" },
      { status: 500 }
    );
  }
}
