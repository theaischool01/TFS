import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { WORK_ITEM_STATUSES } from "@/lib/constants";
import {
  isValidISTDateString,
  parseISTDate,
  toISTDateString,
} from "@/lib/datetime";

const patchWorkItemSchema = z.object({
  title: z.string().trim().min(1).max(240).optional(),
  department_id: z.string().trim().min(1).optional(),
  owner: z.string().trim().min(1).max(120).optional(),
  status: z.enum(WORK_ITEM_STATUSES).optional(),
  due_date: z
    .string()
    .trim()
    .refine(isValidISTDateString, "Due date must be YYYY-MM-DD (IST)")
    .optional(),
});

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
    const parsed = patchWorkItemSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid payload" },
        { status: 400 }
      );
    }

    const existing = await prisma.workItem.findFirst({
      where: { id, active: true },
      include: { department: true },
    });
    if (!existing) {
      return NextResponse.json(
        { error: "Work item not found" },
        { status: 404 }
      );
    }

    if (
      user.role === "department_user" &&
      existing.departmentId !== user.departmentId
    ) {
      return NextResponse.json(
        { error: "Forbidden: work item belongs to another department" },
        { status: 403 }
      );
    }

    const nextDepartmentId =
      user.role === "department_user"
        ? existing.departmentId
        : (parsed.data.department_id ?? existing.departmentId);

    const targetDept = await prisma.department.findUnique({
      where: { id: nextDepartmentId },
    });
    if (!targetDept) {
      return NextResponse.json(
        { error: "Department not found" },
        { status: 404 }
      );
    }

    const nextDueDate = parsed.data.due_date
      ? parseISTDate(parsed.data.due_date)
      : existing.dueDate;

    const oldSnapshot = {
      title: existing.title,
      department: existing.department.name,
      owner: existing.owner,
      status: existing.status,
      due_date: toISTDateString(existing.dueDate),
    };

    const newSnapshot = {
      title: parsed.data.title ?? existing.title,
      department: targetDept.name,
      owner: parsed.data.owner ?? existing.owner,
      status: parsed.data.status ?? existing.status,
      due_date: toISTDateString(nextDueDate),
    };

    const updated = await prisma.$transaction(async (tx) => {
      const record = await tx.workItem.update({
        where: { id },
        data: {
          title: newSnapshot.title,
          departmentId: nextDepartmentId,
          owner: newSnapshot.owner,
          status: newSnapshot.status,
          dueDate: nextDueDate,
        },
        include: { department: true },
      });

      await recordAuditLog({
        entityType: "WorkItem",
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
      workItem: {
        id: updated.id,
        title: updated.title,
        department_id: updated.departmentId,
        department_name: updated.department.name,
        owner: updated.owner,
        status: updated.status,
        due_date: toISTDateString(updated.dueDate),
      },
    });
  } catch (error) {
    console.error("[PATCH /api/work-items/[id]]", error);
    return NextResponse.json(
      { error: "Failed to update work item" },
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
  const existing = await prisma.workItem.findFirst({
    where: { id, active: true },
    include: { department: true },
  });

  if (!existing) {
    return NextResponse.json({ error: "Work item not found" }, { status: 404 });
  }

  if (
    user.role === "department_user" &&
    existing.departmentId !== user.departmentId
  ) {
    return NextResponse.json(
      { error: "Forbidden: work item belongs to another department" },
      { status: 403 }
    );
  }

  // Soft delete only
  await prisma.$transaction(async (tx) => {
    await tx.workItem.update({
      where: { id },
      data: { active: false },
    });

    await recordAuditLog({
      entityType: "WorkItem",
      entityId: existing.id,
      action: "DELETE",
      actorId: user.id,
      oldValues: {
        title: existing.title,
        department: existing.department.name,
        owner: existing.owner,
        status: existing.status,
        active: true,
      },
      newValues: { active: false },
      tx,
    });
  });

  return NextResponse.json({ ok: true, id });
}
