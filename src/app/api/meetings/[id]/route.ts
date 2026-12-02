import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth";
import { getEntityAuditLogs, recordAuditLog } from "@/lib/audit";
import { MEETING_PRIORITIES, MEETING_STATUSES } from "@/lib/constants";
import {
  isValidISTDateString,
  isValidISTTimeString,
  parseISTDateTime,
} from "@/lib/datetime";

const meetingPatchSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  date: z
    .string()
    .trim()
    .refine(isValidISTDateString, "Date must be YYYY-MM-DD (IST)")
    .optional(),
  time: z
    .string()
    .trim()
    .refine(isValidISTTimeString, "Time must be HH:mm (24h IST)")
    .optional(),
  location: z.string().trim().min(1).max(200).optional(),
  attendees: z.string().trim().min(1).max(500).optional(),
  priority: z.enum(MEETING_PRIORITIES).optional(),
  notes: z.string().trim().max(1500).optional(),
  status: z.enum(MEETING_STATUSES).optional(),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse } = await requireApiAuth([
    "assistant",
    "secretary",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  const record = await prisma.meeting.findFirst({
    where: { id, active: true },
  });
  if (!record) {
    return NextResponse.json({ error: "Meeting not found" }, { status: 404 });
  }

  const auditLogs = await getEntityAuditLogs("Meeting", record.id);
  return NextResponse.json({
    meeting: {
      id: record.id,
      title: record.title,
      date: record.date,
      time: record.time,
      scheduledAt: record.scheduledAt.toISOString(),
      location: record.location,
      attendees: record.attendees,
      priority: record.priority,
      notes: record.notes,
      status: record.status,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    },
    auditLogs,
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiAuth(["assistant", "admin"]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;

  try {
    const body = await request.json();
    const parsed = meetingPatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid payload" },
        { status: 400 }
      );
    }

    const existing = await prisma.meeting.findFirst({
      where: { id, active: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Meeting not found" }, { status: 404 });
    }

    const nextDate = parsed.data.date ?? existing.date;
    const nextTime = parsed.data.time ?? existing.time;
    const scheduledAt = parseISTDateTime(nextDate, nextTime);

    const nextState = {
      title: parsed.data.title ?? existing.title,
      date: nextDate,
      time: nextTime,
      location: parsed.data.location ?? existing.location,
      attendees: parsed.data.attendees ?? existing.attendees,
      priority: parsed.data.priority ?? existing.priority,
      notes: parsed.data.notes ?? existing.notes,
      status: parsed.data.status ?? existing.status,
    };

    const oldState = {
      title: existing.title,
      date: existing.date,
      time: existing.time,
      location: existing.location,
      attendees: existing.attendees,
      priority: existing.priority,
      notes: existing.notes,
      status: existing.status,
    };

    const updated = await prisma.$transaction(async (tx) => {
      const record = await tx.meeting.update({
        where: { id },
        data: {
          ...nextState,
          scheduledAt,
        },
      });

      await recordAuditLog({
        entityType: "Meeting",
        entityId: record.id,
        action: "UPDATE",
        actorId: user.id,
        oldValues: oldState,
        newValues: nextState,
        tx,
      });

      return record;
    });

    return NextResponse.json({
      meeting: {
        id: updated.id,
        title: updated.title,
        date: updated.date,
        time: updated.time,
        scheduledAt: updated.scheduledAt.toISOString(),
        location: updated.location,
        attendees: updated.attendees,
        priority: updated.priority,
        notes: updated.notes,
        status: updated.status,
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      },
    });
  } catch (error) {
    console.error("[PATCH /api/meetings/[id]]", error);
    return NextResponse.json(
      { error: "Failed to update meeting" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiAuth(["assistant", "admin"]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  const existing = await prisma.meeting.findFirst({
    where: { id, active: true },
  });
  if (!existing) {
    return NextResponse.json({ error: "Meeting not found" }, { status: 404 });
  }

  // Soft delete only (active = false). Never hard delete.
  await prisma.$transaction(async (tx) => {
    await tx.meeting.update({
      where: { id },
      data: { active: false },
    });

    await recordAuditLog({
      entityType: "Meeting",
      entityId: existing.id,
      action: "DELETE",
      actorId: user.id,
      oldValues: {
        title: existing.title,
        date: existing.date,
        time: existing.time,
        location: existing.location,
        status: existing.status,
        active: true,
      },
      newValues: { active: false },
      tx,
    });
  });

  return NextResponse.json({ ok: true, id });
}
