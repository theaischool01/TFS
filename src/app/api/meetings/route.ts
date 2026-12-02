import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { MEETING_PRIORITIES, MEETING_STATUSES } from "@/lib/constants";
import {
  formatDateIST,
  getISTCurrentWeekBounds,
  getTodayISTDateString,
  isValidISTDateString,
  isValidISTTimeString,
  parseISTDateTime,
} from "@/lib/datetime";
import { classifyMeeting, resolveAsOfDate } from "@/lib/alerts";

const meetingSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(200),
  date: z
    .string()
    .trim()
    .refine(isValidISTDateString, "Date must be YYYY-MM-DD (IST)"),
  time: z
    .string()
    .trim()
    .refine(isValidISTTimeString, "Time must be HH:mm (24h IST)"),
  location: z.string().trim().min(1, "Location is required").max(200),
  attendees: z.string().trim().min(1, "Attendees are required").max(500),
  priority: z.enum(MEETING_PRIORITIES, {
    errorMap: () => ({ message: "Invalid priority" }),
  }),
  notes: z.string().trim().max(1500).optional().default(""),
  status: z
    .enum(MEETING_STATUSES, {
      errorMap: () => ({ message: "Invalid meeting status" }),
    })
    .optional()
    .default("Scheduled"),
});

function serializeMeeting(
  m: {
    id: string;
    title: string;
    date: string;
    time: string;
    scheduledAt: Date;
    location: string;
    attendees: string;
    priority: string;
    notes: string;
    status: string;
    active: boolean;
    createdAt: Date;
    updatedAt: Date;
  },
  now: Date
) {
  const cls = classifyMeeting(m, now);
  return {
    id: m.id,
    title: m.title,
    date: m.date,
    time: m.time,
    scheduledAt: m.scheduledAt.toISOString(),
    location: m.location,
    attendees: m.attendees,
    priority: m.priority,
    notes: m.notes,
    status: m.status,
    isToday: cls.isToday,
    todayBucket: cls.todayBucket,
    isRemainingToday: cls.isRemainingToday,
    isFutureScheduled: cls.isFutureScheduled,
    createdAt: m.createdAt.toISOString(),
    updatedAt: m.updatedAt.toISOString(),
  };
}

export async function GET(request: Request) {
  const { errorResponse } = await requireApiAuth([
    "assistant",
    "secretary",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  const { searchParams } = new URL(request.url);
  const range = (searchParams.get("range") ?? "all").trim();
  const status = (searchParams.get("status") ?? "").trim();

  if (
    status &&
    status !== "ALL" &&
    !(MEETING_STATUSES as readonly string[]).includes(status)
  ) {
    return NextResponse.json(
      { error: "Invalid status filter" },
      { status: 400 }
    );
  }

  const { now, asOfOverride } = resolveAsOfDate(searchParams.get("asOf"));
  const todayStr = getTodayISTDateString(now);
  const weekBounds = getISTCurrentWeekBounds(now);

  const dateFilter =
    range === "today"
      ? { date: todayStr }
      : range === "week"
        ? {
            date: {
              gte: weekBounds.startDateStr,
              lte: weekBounds.endDateStr,
            },
          }
        : {};

  const meetings = await prisma.meeting.findMany({
    where: {
      active: true,
      ...dateFilter,
      ...(status && status !== "ALL" ? { status } : {}),
    },
    orderBy: [{ date: "asc" }, { time: "asc" }],
  });

  return NextResponse.json({
    meetings: meetings.map((m) => serializeMeeting(m, now)),
    todayIST: todayStr,
    asOfIST: formatDateIST(now),
    asOfOverride,
    weekBounds,
  });
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireApiAuth(["assistant", "admin"]);
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = meetingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid meeting data" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const scheduledAt = parseISTDateTime(data.date, data.time);

    const created = await prisma.$transaction(async (tx) => {
      const record = await tx.meeting.create({
        data: {
          title: data.title,
          date: data.date,
          time: data.time,
          scheduledAt,
          location: data.location,
          attendees: data.attendees,
          priority: data.priority,
          notes: data.notes,
          status: data.status,
          active: true,
        },
      });

      await recordAuditLog({
        entityType: "Meeting",
        entityId: record.id,
        action: "CREATE",
        actorId: user.id,
        oldValues: null,
        newValues: {
          title: record.title,
          date: record.date,
          time: record.time,
          location: record.location,
          attendees: record.attendees,
          priority: record.priority,
          notes: record.notes,
          status: record.status,
        },
        tx,
      });

      return record;
    });

    return NextResponse.json(
      { meeting: serializeMeeting(created, new Date()) },
      { status: 201 }
    );
  } catch (error) {
    console.error("[POST /api/meetings]", error);
    return NextResponse.json(
      { error: "Failed to create meeting" },
      { status: 500 }
    );
  }
}
