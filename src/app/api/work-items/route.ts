import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { WORK_ITEM_STATUSES } from "@/lib/constants";
import {
  formatDateIST,
  getTodayISTDateString,
  isValidISTDateString,
  parseISTDate,
  toISTDateString,
} from "@/lib/datetime";
import {
  classifyWorkItem,
  DUE_SOON_WINDOW_DAYS,
  resolveAsOfDate,
} from "@/lib/alerts";

const createWorkItemSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(240),
  department_id: z.string().trim().min(1).optional(),
  owner: z.string().trim().min(1, "Owner is required").max(120),
  status: z
    .enum(WORK_ITEM_STATUSES, {
      errorMap: () => ({ message: "Invalid work item status" }),
    })
    .optional()
    .default("Not Started"),
  due_date: z
    .string()
    .trim()
    .refine(isValidISTDateString, "Due date must be YYYY-MM-DD (IST)"),
});

export async function GET(request: Request) {
  const { user, errorResponse } = await requireApiAuth([
    "department_user",
    "secretary",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  if (user.role === "department_user" && !user.departmentId) {
    return NextResponse.json(
      { error: "Department assignment missing for user" },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(request.url);
  const deptParam = (searchParams.get("departmentId") ?? "").trim();
  const statusFilter = (searchParams.get("status") ?? "").trim();

  if (
    statusFilter &&
    statusFilter !== "ALL" &&
    !(WORK_ITEM_STATUSES as readonly string[]).includes(statusFilter)
  ) {
    return NextResponse.json(
      { error: "Invalid work item status filter" },
      { status: 400 }
    );
  }

  const effectiveDepartmentId =
    user.role === "department_user"
      ? user.departmentId!
      : deptParam && deptParam !== "ALL"
        ? deptParam
        : undefined;

  const items = await prisma.workItem.findMany({
    where: {
      active: true,
      ...(effectiveDepartmentId ? { departmentId: effectiveDepartmentId } : {}),
      ...(statusFilter && statusFilter !== "ALL"
        ? { status: statusFilter }
        : {}),
    },
    include: { department: true },
    orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }],
  });

  const { now, asOfOverride } = resolveAsOfDate(searchParams.get("asOf"));
  return NextResponse.json({
    workItems: items.map((w) => {
      const cls = classifyWorkItem(w, now);
      return {
        id: w.id,
        title: w.title,
        department_id: w.departmentId,
        department_name: w.department.name,
        department_code: w.department.code,
        owner: w.owner,
        status: w.status,
        due_date: toISTDateString(w.dueDate),
        dueDateFormattedIST: formatDateIST(w.dueDate),
        daysLeft: cls.daysLeft,
        dueBucket: cls.dueBucket,
        isOpen: cls.isOpen,
        isDueToday: cls.isDueToday,
        isOverdue: cls.isOverdue,
        createdAt: w.createdAt.toISOString(),
        updatedAt: w.updatedAt.toISOString(),
      };
    }),
    dueSoonWindowDays: DUE_SOON_WINDOW_DAYS,
    todayIST: getTodayISTDateString(now),
    asOfIST: formatDateIST(now),
    asOfOverride,
  });
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireApiAuth([
    "department_user",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  if (user.role === "department_user" && !user.departmentId) {
    return NextResponse.json(
      { error: "Department assignment missing for user" },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const parsed = createWorkItemSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid work item" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const targetDepartmentId =
      user.role === "department_user" ? user.departmentId! : data.department_id;
    if (!targetDepartmentId) {
      return NextResponse.json(
        { error: "Department is required" },
        { status: 400 }
      );
    }

    const department = await prisma.department.findUnique({
      where: { id: targetDepartmentId },
    });
    if (!department) {
      return NextResponse.json(
        { error: "Department not found" },
        { status: 404 }
      );
    }

    const created = await prisma.$transaction(async (tx) => {
      const record = await tx.workItem.create({
        data: {
          title: data.title,
          departmentId: targetDepartmentId,
          owner: data.owner,
          status: data.status,
          dueDate: parseISTDate(data.due_date),
          active: true,
        },
        include: { department: true },
      });

      await recordAuditLog({
        entityType: "WorkItem",
        entityId: record.id,
        action: "CREATE",
        actorId: user.id,
        oldValues: null,
        newValues: {
          title: record.title,
          department: department.name,
          owner: record.owner,
          status: record.status,
          due_date: data.due_date,
        },
        tx,
      });

      return record;
    });

    return NextResponse.json(
      {
        workItem: {
          id: created.id,
          title: created.title,
          department_id: created.departmentId,
          department_name: created.department.name,
          owner: created.owner,
          status: created.status,
          due_date: toISTDateString(created.dueDate),
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[POST /api/work-items]", error);
    return NextResponse.json(
      { error: "Failed to create work item" },
      { status: 500 }
    );
  }
}
