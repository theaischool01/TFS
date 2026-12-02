import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { hashPassword, requireApiAuth } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { ROLES } from "@/lib/constants";

const createUserSchema = z.object({
  email: z.string().trim().email("Valid email is required").max(160),
  name: z.string().trim().min(1, "Name is required").max(120),
  password: z.string().min(8, "Password must be at least 8 characters").max(100),
  role: z.enum(ROLES, { errorMap: () => ({ message: "Invalid role" }) }),
  departmentId: z.string().trim().nullable().optional(),
});

export async function GET() {
  const { errorResponse } = await requireApiAuth(["admin"]);
  if (errorResponse) return errorResponse;

  const [users, departments] = await Promise.all([
    prisma.user.findMany({
      include: { department: true },
      orderBy: [{ active: "desc" }, { role: "asc" }, { name: "asc" }],
    }),
    prisma.department.findMany({ orderBy: { name: "asc" } }),
  ]);

  // Never expose passwordHash
  return NextResponse.json({
    users: users.map((u) => ({
      id: u.id,
      email: u.email,
      name: u.name,
      role: u.role,
      departmentId: u.departmentId,
      departmentName: u.department?.name ?? null,
      active: u.active,
      createdAt: u.createdAt.toISOString(),
      updatedAt: u.updatedAt.toISOString(),
    })),
    departments,
  });
}

export async function POST(request: Request) {
  const { user: actor, errorResponse } = await requireApiAuth(["admin"]);
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = createUserSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid user payload" },
        { status: 400 }
      );
    }

    const email = parsed.data.email.toLowerCase();
    const role = parsed.data.role;
    const departmentId =
      role === "department_user" ? parsed.data.departmentId || null : null;

    if (role === "department_user" && !departmentId) {
      return NextResponse.json(
        { error: "A department must be selected for department_user role" },
        { status: 400 }
      );
    }

    if (departmentId) {
      const dept = await prisma.department.findUnique({
        where: { id: departmentId },
      });
      if (!dept) {
        return NextResponse.json(
          { error: "Selected department not found" },
          { status: 404 }
        );
      }
    }

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return NextResponse.json(
        { error: "A user with this email already exists" },
        { status: 409 }
      );
    }

    const passwordHash = await hashPassword(parsed.data.password);

    const created = await prisma.$transaction(async (tx) => {
      const record = await tx.user.create({
        data: {
          email,
          name: parsed.data.name,
          passwordHash,
          role,
          departmentId,
          active: true,
        },
        include: { department: true },
      });

      await recordAuditLog({
        entityType: "User",
        entityId: record.id,
        action: "CREATE",
        actorId: actor.id,
        oldValues: null,
        newValues: {
          email: record.email,
          name: record.name,
          role: record.role,
          departmentId: record.departmentId,
          active: record.active,
        },
        tx,
      });

      return record;
    });

    return NextResponse.json(
      {
        user: {
          id: created.id,
          email: created.email,
          name: created.name,
          role: created.role,
          departmentId: created.departmentId,
          departmentName: created.department?.name ?? null,
          active: created.active,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[POST /api/admin/users]", error);
    return NextResponse.json(
      { error: "Failed to create user" },
      { status: 500 }
    );
  }
}
