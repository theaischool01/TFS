import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth";
import { getEntityAuditLogs, recordAuditLog } from "@/lib/audit";
import { SECRETARIAT_STAGES } from "@/lib/constants";
import {
  diffISTCalendarDays,
  formatDateIST,
  isValidISTDateString,
  parseISTDate,
  toISTDateString,
} from "@/lib/datetime";

const patchFileSchema = z.object({
  file_number: z.string().trim().min(1).max(80).optional(),
  subject: z.string().trim().min(1).max(300).optional(),
  department_id: z.string().trim().min(1).optional(),
  current_stage: z
    .enum(SECRETARIAT_STAGES, {
      errorMap: () => ({ message: "Invalid Secretariat stage" }),
    })
    .optional(),
  urgent: z.boolean().optional(),
  due_date: z
    .string()
    .trim()
    .refine(isValidISTDateString, "Due date must be YYYY-MM-DD (IST)")
    .optional(),
  remarks: z.string().trim().max(1000).optional(),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiAuth([
    "department_user",
    "secretary",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  const record = await prisma.fileRecord.findFirst({
    where: { id, active: true },
    include: {
      department: true,
      stageHistory: {
        include: { updatedBy: { select: { name: true } } },
        orderBy: { enteredAt: "asc" },
      },
    },
  });

  if (!record) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }

  if (
    user.role === "department_user" &&
    record.departmentId !== user.departmentId
  ) {
    return NextResponse.json(
      { error: "Forbidden: file belongs to another department" },
      { status: 403 }
    );
  }

  const auditLogs = await getEntityAuditLogs("FileRecord", record.id);
  const now = new Date();

  return NextResponse.json({
    file: {
      id: record.id,
      file_number: record.fileNumber,
      subject: record.subject,
      department_id: record.departmentId,
      department_name: record.department.name,
      current_stage: record.currentStage,
      stage_entered_at: record.stageEnteredAt.toISOString(),
      urgent: record.urgent,
      due_date: toISTDateString(record.dueDate),
      remarks: record.remarks,
      stageHistory: record.stageHistory.map((h) => ({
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
      })),
    },
    auditLogs,
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiAuth([
    "department_user",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;

  try {
    const body = await request.json();
    const parsed = patchFileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid payload" },
        { status: 400 }
      );
    }

    const existing = await prisma.fileRecord.findFirst({
      where: { id, active: true },
      include: { department: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "File not found" }, { status: 404 });
    }

    if (
      user.role === "department_user" &&
      existing.departmentId !== user.departmentId
    ) {
      return NextResponse.json(
        { error: "Forbidden: cannot modify files outside your department" },
        { status: 403 }
      );
    }

    const data = parsed.data;
    const nextDepartmentId =
      user.role === "department_user"
        ? existing.departmentId
        : (data.department_id ?? existing.departmentId);

    if (
      data.file_number &&
      data.file_number.toLowerCase() !== existing.fileNumber.toLowerCase()
    ) {
      const dup = await prisma.fileRecord.findFirst({
        where: {
          fileNumber: { equals: data.file_number, mode: "insensitive" },
          active: true,
          NOT: { id },
        },
      });
      if (dup) {
        return NextResponse.json(
          { error: `Active file ${data.file_number} already exists` },
          { status: 409 }
        );
      }
    }

    const targetDepartment = await prisma.department.findUnique({
      where: { id: nextDepartmentId },
    });
    if (!targetDepartment) {
      return NextResponse.json(
        { error: "Department not found" },
        { status: 404 }
      );
    }

    const now = new Date();
    const nextStage = data.current_stage ?? existing.currentStage;
    const stageChanged = nextStage !== existing.currentStage;
    const nextDueDate = data.due_date
      ? parseISTDate(data.due_date)
      : existing.dueDate;
    const nextRemarks = data.remarks ?? existing.remarks;

    const oldSnapshot = {
      file_number: existing.fileNumber,
      subject: existing.subject,
      department: existing.department.name,
      current_stage: existing.currentStage,
      urgent: existing.urgent,
      due_date: toISTDateString(existing.dueDate),
      remarks: existing.remarks,
    };

    const newSnapshot = {
      file_number: data.file_number ?? existing.fileNumber,
      subject: data.subject ?? existing.subject,
      department: targetDepartment.name,
      current_stage: nextStage,
      urgent: data.urgent ?? existing.urgent,
      due_date: toISTDateString(nextDueDate),
      remarks: nextRemarks,
    };

    const updated = await prisma.$transaction(async (tx) => {
      if (stageChanged) {
        // Close any open stage history row atomically under PostgreSQL READ COMMITTED
        await tx.fileStageHistory.updateMany({
          where: { fileId: existing.id, exitedAt: null },
          data: { exitedAt: now },
        });

        await tx.fileStageHistory.create({
          data: {
            fileId: existing.id,
            stage: nextStage,
            enteredAt: now,
            exitedAt: null,
            remarks:
              nextRemarks ||
              `Moved from ${existing.currentStage} to ${nextStage}.`,
            updatedById: user.id,
          },
        });
      }

      const record = await tx.fileRecord.update({
        where: { id },
        data: {
          fileNumber: newSnapshot.file_number,
          subject: newSnapshot.subject,
          departmentId: nextDepartmentId,
          currentStage: nextStage,
          stageEnteredAt: stageChanged ? now : existing.stageEnteredAt,
          urgent: newSnapshot.urgent,
          dueDate: nextDueDate,
          remarks: nextRemarks,
        },
        include: { department: true },
      });

      await recordAuditLog({
        entityType: "FileRecord",
        entityId: record.id,
        action: "UPDATE",
        actorId: user.id,
        oldValues: oldSnapshot,
        newValues: newSnapshot,
        tx,
      });

      return record;
    });

    return NextResponse.json({
      file: {
        id: updated.id,
        file_number: updated.fileNumber,
        subject: updated.subject,
        department_id: updated.departmentId,
        department_name: updated.department.name,
        current_stage: updated.currentStage,
        urgent: updated.urgent,
        due_date: toISTDateString(updated.dueDate),
        remarks: updated.remarks,
      },
    });
  } catch (error) {
    console.error("[PATCH /api/files/[id]]", error);
    return NextResponse.json(
      { error: "Failed to update file" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiAuth([
    "department_user",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  const existing = await prisma.fileRecord.findFirst({
    where: { id, active: true },
    include: { department: true },
  });

  if (!existing) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }

  if (
    user.role === "department_user" &&
    existing.departmentId !== user.departmentId
  ) {
    return NextResponse.json(
      { error: "Forbidden: cannot delete files outside your department" },
      { status: 403 }
    );
  }

  // Soft delete only (active = false). Never hard delete.
  await prisma.$transaction(async (tx) => {
    await tx.fileRecord.update({
      where: { id },
      data: { active: false },
    });

    await recordAuditLog({
      entityType: "FileRecord",
      entityId: existing.id,
      action: "DELETE",
      actorId: user.id,
      oldValues: {
        file_number: existing.fileNumber,
        subject: existing.subject,
        department: existing.department.name,
        current_stage: existing.currentStage,
        active: true,
      },
      newValues: { active: false },
      tx,
    });
  });

  return NextResponse.json({ ok: true, id });
}
