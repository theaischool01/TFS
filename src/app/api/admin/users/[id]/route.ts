import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { hashPassword, requireApiAuth } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { ROLES } from "@/lib/constants";

const patchUserSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  role: z.enum(ROLES).optional(),
  departmentId: z.string().trim().nullable().optional(),
  active: z.boolean().optional(),
  password: z.string().min(8).max(100).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user: actor, errorResponse } = await requireApiAuth(["admin"]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;

  try {
    const body = await request.json();
    const parsed = patchUserSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid user update" },
        { status: 400 }
      );
    }

    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    if (existing.id === actor.id && parsed.data.active === false) {
      return NextResponse.json(
        { error: "You cannot deactivate your own admin account" },
        { status: 400 }
      );
    }

    const nextRole = parsed.data.role ?? existing.role;
    const nextDepartmentId =
      nextRole === "department_user"
        ? (parsed.data.departmentId !== undefined
            ? parsed.data.departmentId
            : existing.departmentId)
        : null;

    if (nextRole === "department_user" && !nextDepartmentId) {
      return NextResponse.json(
        { error: "Department is required for department_user role" },
        { status: 400 }
      );
    }

    const updateData: {
      name: string;
      role: string;
      departmentId: string | null;
      active: boolean;
      passwordHash?: string;
    } = {
      name: parsed.data.name ?? existing.name,
      role: nextRole,
      departmentId: nextDepartmentId,
      active: parsed.data.active ?? existing.active,
    };

    if (parsed.data.password) {
      updateData.passwordHash = await hashPassword(parsed.data.password);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const record = await tx.user.update({
        where: { id },
        data: updateData,
        include: { department: true },
      });

      await recordAuditLog({
        entityType: "User",
        entityId: record.id,
        action: "UPDATE",
        actorId: actor.id,
        oldValues: {
          name: existing.name,
          role: existing.role,
          departmentId: existing.departmentId,
          active: existing.active,
        },
        newValues: {
          name: record.name,
          role: record.role,
          departmentId: record.departmentId,
          active: record.active,
          passwordReset: Boolean(parsed.data.password),
        },
        tx,
      });

      return record;
    });

    return NextResponse.json({
      user: {
        id: updated.id,
        email: updated.email,
        name: updated.name,
        role: updated.role,
        departmentId: updated.departmentId,
        departmentName: updated.department?.name ?? null,
        active: updated.active,
      },
    });
  } catch (error) {
    console.error("[PATCH /api/admin/users/[id]]", error);
    return NextResponse.json(
      { error: "Failed to update user" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user: actor, errorResponse } = await requireApiAuth(["admin"]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  if (existing.id === actor.id) {
    return NextResponse.json(
      { error: "You cannot deactivate your own admin account" },
      { status: 400 }
    );
  }

  // Soft delete only
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id },
      data: { active: false },
    });

    await recordAuditLog({
      entityType: "User",
      entityId: existing.id,
      action: "DELETE",
      actorId: actor.id,
      oldValues: {
        email: existing.email,
        name: existing.name,
        role: existing.role,
        active: existing.active,
      },
      newValues: { active: false },
      tx,
    });
  });

  return NextResponse.json({ ok: true, id });
}
