import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import {
  getNextSecretariatStage,
  SECRETARIAT_STAGES,
  type SecretariatStage,
} from "@/lib/constants";
import {
  diffISTCalendarDays,
  formatDateIST,
  getTodayISTDateString,
  isValidISTDateString,
  parseISTDate,
  toISTDateString,
} from "@/lib/datetime";
import {
  classifyFileRecord,
  DUE_SOON_WINDOW_DAYS,
  resolveAsOfDate,
} from "@/lib/alerts";
import { getConfig } from "@/lib/config";

const createFileSchema = z.object({
  file_number: z.string().trim().min(1, "File number is required").max(80),
  subject: z.string().trim().min(1, "Subject is required").max(300),
  department_id: z.string().trim().min(1).optional(),
  current_stage: z
    .enum(SECRETARIAT_STAGES, {
      errorMap: () => ({ message: "Invalid Secretariat stage" }),
    })
    .optional()
    .default("Section"),
  urgent: z.boolean().optional().default(false),
  due_date: z
    .string()
    .trim()
    .refine(isValidISTDateString, "Due date must be YYYY-MM-DD (IST)"),
  remarks: z.string().trim().max(1000).optional().default(""),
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
  const search = (searchParams.get("search") ?? "").trim().toLowerCase();
  const stageFilter = (searchParams.get("stage") ?? "").trim();
  const deptParam = (searchParams.get("departmentId") ?? "").trim();
  const urgentOnly = searchParams.get("urgent") === "true";

  if (
    stageFilter &&
    stageFilter !== "ALL" &&
    !(SECRETARIAT_STAGES as readonly string[]).includes(stageFilter)
  ) {
    return NextResponse.json(
      { error: "Invalid Secretariat stage filter" },
      { status: 400 }
    );
  }

  // Strictly enforce own-department scoping for department_user
  const effectiveDepartmentId =
    user.role === "department_user"
      ? user.departmentId!
      : deptParam && deptParam !== "ALL"
        ? deptParam
        : undefined;

  const files = await prisma.fileRecord.findMany({
    where: {
      active: true,
      ...(effectiveDepartmentId ? { departmentId: effectiveDepartmentId } : {}),
      ...(stageFilter && stageFilter !== "ALL"
        ? { currentStage: stageFilter }
        : {}),
      ...(urgentOnly ? { urgent: true } : {}),
    },
    include: {
      department: true,
      stageHistory: {
        include: { updatedBy: { select: { name: true } } },
        orderBy: { enteredAt: "asc" },
      },
    },
    orderBy: [{ urgent: "desc" }, { dueDate: "asc" }],
  });

  const { now, asOfOverride } = resolveAsOfDate(searchParams.get("asOf"));
  const config = getConfig();

  const filtered = search
    ? files.filter(
        (f) =>
          f.fileNumber.toLowerCase().includes(search) ||
          f.subject.toLowerCase().includes(search) ||
          f.department.name.toLowerCase().includes(search) ||
          f.currentStage.toLowerCase().includes(search) ||
          f.remarks.toLowerCase().includes(search)
      )
    : files;

  return NextResponse.json({
    files: filtered.map((f) => {
      const cls = classifyFileRecord(f, now);
      return {
        id: f.id,
        file_number: f.fileNumber,
        subject: f.subject,
        department_id: f.departmentId,
        department_name: f.department.name,
        department_code: f.department.code,
        current_stage: f.currentStage,
        next_stage: getNextSecretariatStage(f.currentStage as SecretariatStage),
        stage_entered_at: f.stageEnteredAt.toISOString(),
        stage_entered_date_ist: formatDateIST(f.stageEnteredAt),
        days_in_stage: cls.daysPending,
        daysLeft: cls.daysLeft,
        dueBucket: cls.dueBucket,
        isDueToday: cls.isDueToday,
        isAtSecretary: cls.isAtSecretary,
        urgent: f.urgent,
        due_date: toISTDateString(f.dueDate),
        dueDateFormattedIST: formatDateIST(f.dueDate),
        remarks: f.remarks,
        isPendingTooLong: cls.isPendingTooLong,
        isOverdue: cls.isOverdue,
        stageHistory: f.stageHistory.map((h) => ({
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
        createdAt: f.createdAt.toISOString(),
        updatedAt: f.updatedAt.toISOString(),
      };
    }),
    filePendingThresholdDays: config.alerts.filePendingDays,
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
    const parsed = createFileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid file data" },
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

    const duplicate = await prisma.fileRecord.findFirst({
      where: {
        fileNumber: { equals: data.file_number, mode: "insensitive" },
        active: true,
      },
    });
    if (duplicate) {
      return NextResponse.json(
        { error: `Active file ${data.file_number} already exists` },
        { status: 409 }
      );
    }

    const now = new Date();
    const dueDate = parseISTDate(data.due_date);

    const created = await prisma.$transaction(async (tx) => {
      const record = await tx.fileRecord.create({
        data: {
          fileNumber: data.file_number,
          subject: data.subject,
          departmentId: targetDepartmentId,
          currentStage: data.current_stage,
          stageEnteredAt: now,
          urgent: data.urgent,
          dueDate,
          remarks: data.remarks,
          active: true,
        },
        include: { department: true },
      });

      await tx.fileStageHistory.create({
        data: {
          fileId: record.id,
          stage: record.currentStage,
          enteredAt: now,
          exitedAt: null,
          remarks: data.remarks || `File initiated at ${record.currentStage}.`,
          updatedById: user.id,
        },
      });

      await recordAuditLog({
        entityType: "FileRecord",
        entityId: record.id,
        action: "CREATE",
        actorId: user.id,
        oldValues: null,
        newValues: {
          file_number: record.fileNumber,
          subject: record.subject,
          department: department.name,
          current_stage: record.currentStage,
          urgent: record.urgent,
          due_date: data.due_date,
          remarks: record.remarks,
        },
        tx,
      });

      return record;
    });

    return NextResponse.json(
      {
        file: {
          id: created.id,
          file_number: created.fileNumber,
          subject: created.subject,
          department_id: created.departmentId,
          department_name: created.department.name,
          current_stage: created.currentStage,
          urgent: created.urgent,
          due_date: toISTDateString(created.dueDate),
          remarks: created.remarks,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[POST /api/files]", error);
    return NextResponse.json(
      { error: "Failed to create file" },
      { status: 500 }
    );
  }
}
