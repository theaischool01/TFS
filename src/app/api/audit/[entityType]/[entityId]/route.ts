import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth";
import { getEntityAuditLogs } from "@/lib/audit";
import { AUDIT_ENTITY_TYPES, type AuditEntityType } from "@/lib/constants";
import {
  diffISTCalendarDays,
  formatDateIST,
  formatDateTimeIST,
  toISTDateString,
} from "@/lib/datetime";
import { resolveAsOfDate } from "@/lib/alerts";
import { canRoleViewDocument } from "@/lib/courtCases";

export async function GET(
  request: Request,
  context: { params: Promise<{ entityType: string; entityId: string }> }
) {
  const { user, errorResponse } = await requireApiAuth();
  if (errorResponse) return errorResponse;

  const { entityType, entityId } = await context.params;
  if (!(AUDIT_ENTITY_TYPES as readonly string[]).includes(entityType)) {
    return NextResponse.json({ error: "Invalid entity type" }, { status: 400 });
  }

  const typedEntity = entityType as AuditEntityType;

  // Enforce strict per-role entity access
  if (
    user.role === "advocate" &&
    typedEntity !== "CourtCase" &&
    typedEntity !== "ExternalSubmission"
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (user.role === "assistant" && typedEntity !== "Meeting") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (user.role === "department_user") {
    if (typedEntity !== "FileRecord" && typedEntity !== "WorkItem") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (typedEntity === "FileRecord") {
      const file = await prisma.fileRecord.findUnique({
        where: { id: entityId },
        select: { departmentId: true },
      });
      if (!file || file.departmentId !== user.departmentId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    } else if (typedEntity === "WorkItem") {
      const item = await prisma.workItem.findUnique({
        where: { id: entityId },
        select: { departmentId: true },
      });
      if (!item || item.departmentId !== user.departmentId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    }
  }
  if (user.role === "secretary" && typedEntity === "User") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const auditLogs = await getEntityAuditLogs(typedEntity, entityId);
  const { searchParams } = new URL(request.url);
  const { now } = resolveAsOfDate(searchParams.get("asOf"));

  let stageHistory: Array<{
    id: string;
    stage: string;
    enteredAt: string;
    enteredDateIST: string;
    exitedAt: string | null;
    exitedDateIST: string | null;
    daysSpent: number;
    remarks: string;
    updatedByName: string | null;
    isCurrent: boolean;
  }> = [];

  if (typedEntity === "FileRecord") {
    const history = await prisma.fileStageHistory.findMany({
      where: { fileId: entityId },
      include: { updatedBy: { select: { name: true } } },
      orderBy: { enteredAt: "asc" },
    });

    stageHistory = history.map((h) => ({
      id: h.id,
      stage: h.stage,
      enteredAt: h.enteredAt.toISOString(),
      enteredDateIST: formatDateIST(h.enteredAt),
      exitedAt: h.exitedAt ? h.exitedAt.toISOString() : null,
      exitedDateIST: h.exitedAt ? formatDateIST(h.exitedAt) : null,
      daysSpent: Math.max(
        0,
        diffISTCalendarDays(h.enteredAt, h.exitedAt ?? now)
      ),
      remarks: h.remarks,
      updatedByName: h.updatedBy?.name ?? null,
      isCurrent: h.exitedAt === null,
    }));
  }

  let documents: Array<{
    id: string;
    kind: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    version: number;
    isCurrent: boolean;
    reportNumber: string | null;
    uploadedByName: string;
    uploadedAtIST: string;
    downloadUrl: string;
  }> = [];

  if (typedEntity === "CourtCase") {
    const courtCase = await prisma.courtCase.findUnique({
      where: { id: entityId },
      select: { paymentStatus: true },
    });
    const docs = await prisma.document.findMany({
      where: { courtCaseId: entityId },
      select: {
        id: true,
        kind: true,
        originalName: true,
        mimeType: true,
        sizeBytes: true,
        version: true,
        isCurrent: true,
        reportNumber: true,
        uploadedAt: true,
        uploadedBy: { select: { name: true } },
      },
      orderBy: [{ uploadedAt: "desc" }],
    });
    const paymentStatus = courtCase?.paymentStatus ?? "Not due";
    documents = docs
      .filter((d) => canRoleViewDocument(user.role, d, paymentStatus))
      .map((d) => ({
        id: d.id,
        kind: d.kind,
        originalName: d.originalName,
        mimeType: d.mimeType,
        sizeBytes: d.sizeBytes,
        version: d.version,
        isCurrent: d.isCurrent,
        reportNumber: d.reportNumber,
        uploadedByName: d.uploadedBy.name,
        uploadedAtIST: formatDateTimeIST(d.uploadedAt),
        downloadUrl: `/api/documents/${d.id}/download`,
      }));
  }

  return NextResponse.json({
    entityType: typedEntity,
    entityId,
    auditLogs,
    stageHistory,
    documents,
    asOfIST: toISTDateString(now),
  });
}
