import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth";
import {
  buildSecretaryDashboardData,
  resolveAsOfDate,
} from "@/lib/alerts";
import { COURT_CASE_WITH_RELATIONS } from "@/lib/courtCases";

export async function GET(request: Request) {
  const { errorResponse } = await requireApiAuth(["secretary", "admin"]);
  if (errorResponse) return errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const { now, asOfOverride } = resolveAsOfDate(searchParams.get("asOf"));

    const [courtCases, meetings, files, workItems] = await Promise.all([
      prisma.courtCase.findMany({
        where: { active: true },
        include: COURT_CASE_WITH_RELATIONS,
        orderBy: [{ hearingDate: "asc" }],
      }),
      prisma.meeting.findMany({
        where: { active: true },
        orderBy: [{ date: "asc" }, { time: "asc" }],
      }),
      prisma.fileRecord.findMany({
        where: { active: true },
        include: { department: true },
        orderBy: [{ urgent: "desc" }, { dueDate: "asc" }],
      }),
      prisma.workItem.findMany({
        where: { active: true },
        include: { department: true },
        orderBy: [{ dueDate: "asc" }],
      }),
    ]);

    const payload = buildSecretaryDashboardData(
      { courtCases, meetings, files, workItems, now },
      asOfOverride
    );

    return NextResponse.json(payload);
  } catch (error) {
    console.error("[GET /api/dashboard/secretary]", error);
    return NextResponse.json(
      { error: "Failed to load executive dashboard data" },
      { status: 500 }
    );
  }
}
