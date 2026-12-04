import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth";
import { getEntityAuditLogs, recordAuditLog } from "@/lib/audit";
import { COURT_CASE_STATUSES } from "@/lib/constants";
import {
  isValidISTDateString,
  parseISTDate,
  toISTDateString,
} from "@/lib/datetime";
import {
  COURT_CASE_WITH_RELATIONS,
  serializeCourtCaseWithRole,
} from "@/lib/courtCases";
import {
  removeStoredFileQuietly,
  saveDocumentBuffer,
  toPrismaBytes,
  validateUploadedDocument,
} from "@/lib/storage";

const courtCaseUpdateSchema = z.object({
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

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiAuth([
    "advocate",
    "secretary",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  const record = await prisma.courtCase.findFirst({
    where: { id, active: true },
    include: COURT_CASE_WITH_RELATIONS,
  });

  if (!record) {
    return NextResponse.json(
      { error: "Court case not found" },
      { status: 404 }
    );
  }

  const auditLogs = await getEntityAuditLogs("CourtCase", record.id);
  const now = new Date();

  return NextResponse.json({
    courtCase: serializeCourtCaseWithRole(record, now, user.role),
    auditLogs,
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiAuth(["advocate", "admin"]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  let storedPath: string | null = null;

  try {
    const contentType = request.headers.get("content-type") ?? "";
    let rawFields: Record<string, string>;
    let uploadedFile: File | null = null;

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      rawFields = {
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
      const fileEntry = formData.get("document");
      if (fileEntry instanceof File && fileEntry.size > 0) {
        uploadedFile = fileEntry;
      }
    } else {
      const body = (await request.json()) as Record<string, unknown>;
      rawFields = {
        court_number: String(body.court_number ?? ""),
        case_number: String(body.case_number ?? ""),
        contempt_number: String(body.contempt_number ?? ""),
        rit_number: String(body.rit_number ?? ""),
        token: String(body.token ?? ""),
        status: String(body.status ?? ""),
        hearing_date: String(body.hearing_date ?? body.date ?? ""),
        compliance_amount:
          body.compliance_amount !== undefined && body.compliance_amount !== null
            ? String(body.compliance_amount)
            : "",
      };
    }

    const parsed = courtCaseUpdateSchema.safeParse(rawFields);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid payload" },
        { status: 400 }
      );
    }

    const existing = await prisma.courtCase.findFirst({
      where: { id, active: true },
      include: COURT_CASE_WITH_RELATIONS,
    });
    if (!existing) {
      return NextResponse.json(
        { error: "Court case not found" },
        { status: 404 }
      );
    }

    const data = parsed.data;
    const isPaymentLocked =
      existing.paymentStatus === "Paid" || existing.paymentStatus === "Sent";

    // Enforce payment workflow integrity: case status cannot bypass approval while Paid or Sent
    if (isPaymentLocked && data.status !== existing.status) {
      return NextResponse.json(
        {
          error:
            "Cannot change case status while compliance payment is Paid or Sent. Complete approval or rejection first.",
        },
        { status: 409 }
      );
    }

    let nextComplianceAmount: number | null = existing.complianceAmount ?? null;
    let nextPaymentStatus = existing.paymentStatus;

    if (isPaymentLocked || existing.paymentStatus === "Approved") {
      // Preserve paid/sent/approved amount & payment state
      nextComplianceAmount = existing.complianceAmount ?? null;
      nextPaymentStatus = existing.paymentStatus;
    } else if (data.status === "Compliance") {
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
      nextComplianceAmount = Math.round(num * 100) / 100;
      nextPaymentStatus = "Pending";
    } else {
      nextComplianceAmount = null;
      nextPaymentStatus = "Not due";
    }

    let validatedDoc: ReturnType<typeof validateUploadedDocument> | null = null;
    let fileBuffer: Buffer | null = null;
    if (uploadedFile) {
      fileBuffer = Buffer.from(await uploadedFile.arrayBuffer());
      validatedDoc = validateUploadedDocument(fileBuffer, uploadedFile.name);
      if (!validatedDoc.ok) {
        return NextResponse.json({ error: validatedDoc.error }, { status: 400 });
      }
      storedPath = await saveDocumentBuffer(
        "court-cases",
        validatedDoc.file.extension,
        fileBuffer
      );
    }

    const hearingDate = parseISTDate(data.hearing_date);
    const prevDoc =
      existing.documents.find(
        (d) => d.kind === "CASE_DOCUMENT" && d.isCurrent
      ) ?? null;

    const oldValues: Record<string, unknown> = {
      court_number: existing.courtNumber,
      case_number: existing.caseNumber,
      contempt_number: existing.contemptNumber ?? "",
      rit_number: existing.ritNumber ?? "",
      token: existing.token ?? "",
      status: existing.status,
      hearing_date: toISTDateString(existing.hearingDate),
      compliance_amount: existing.complianceAmount ?? null,
      payment_status: existing.paymentStatus,
      document: prevDoc ? `${prevDoc.originalName} (v${prevDoc.version})` : "-",
    };

    const updated = await prisma.$transaction(async (tx) => {
      let newDocLabel = oldValues.document;

      if (validatedDoc && validatedDoc.ok && storedPath) {
        const latestVersion = await tx.document.aggregate({
          where: { courtCaseId: id, kind: "CASE_DOCUMENT" },
          _max: { version: true },
        });
        const nextVersion = (latestVersion._max.version ?? 0) + 1;

        await tx.document.updateMany({
          where: { courtCaseId: id, kind: "CASE_DOCUMENT", isCurrent: true },
          data: { isCurrent: false },
        });

        const createdDoc = await tx.document.create({
          data: {
            courtCaseId: id,
            kind: "CASE_DOCUMENT",
            originalName: validatedDoc.file.originalName,
            storedPath,
            mimeType: validatedDoc.file.mimeType,
            sizeBytes: validatedDoc.file.sizeBytes,
            content: fileBuffer ? toPrismaBytes(fileBuffer) : null,
            version: nextVersion,
            isCurrent: true,
            uploadedById: user.id,
          },
        });
        newDocLabel = `${createdDoc.originalName} (v${createdDoc.version})`;
      }

      const record = await tx.courtCase.update({
        where: { id },
        data: {
          courtNumber: data.court_number,
          caseNumber: data.case_number,
          contemptNumber: data.contempt_number || null,
          ritNumber: data.rit_number || null,
          token: data.token || null,
          status: data.status,
          hearingDate,
          complianceAmount: nextComplianceAmount,
          paymentStatus: nextPaymentStatus,
        },
        include: COURT_CASE_WITH_RELATIONS,
      });

      const newValues: Record<string, unknown> = {
        court_number: record.courtNumber,
        case_number: record.caseNumber,
        contempt_number: record.contemptNumber ?? "",
        rit_number: record.ritNumber ?? "",
        token: record.token ?? "",
        status: record.status,
        hearing_date: data.hearing_date,
        compliance_amount: record.complianceAmount ?? null,
        payment_status: record.paymentStatus,
        document: newDocLabel,
      };

      await recordAuditLog({
        entityType: "CourtCase",
        entityId: record.id,
        action: "UPDATE",
        actorId: user.id,
        oldValues,
        newValues,
        tx,
      });

      return record;
    });

    return NextResponse.json({
      courtCase: serializeCourtCaseWithRole(updated, new Date(), user.role),
    });
  } catch (error) {
    if (storedPath) {
      await removeStoredFileQuietly(storedPath);
    }
    console.error("[PATCH /api/court-cases/[id]]", error);
    return NextResponse.json(
      { error: "Failed to update court case" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiAuth(["advocate", "admin"]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;

  const existing = await prisma.courtCase.findFirst({
    where: { id, active: true },
  });
  if (!existing) {
    return NextResponse.json(
      { error: "Court case not found" },
      { status: 404 }
    );
  }

  // Soft delete only (active = false). Never hard delete.
  await prisma.$transaction(async (tx) => {
    await tx.courtCase.update({
      where: { id },
      data: { active: false },
    });

    await recordAuditLog({
      entityType: "CourtCase",
      entityId: existing.id,
      action: "DELETE",
      actorId: user.id,
      oldValues: {
        court_number: existing.courtNumber,
        case_number: existing.caseNumber,
        status: existing.status,
        hearing_date: toISTDateString(existing.hearingDate),
        payment_status: existing.paymentStatus,
        active: true,
      },
      newValues: { active: false },
      tx,
    });
  });

  return NextResponse.json({ ok: true, id });
}
