import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth";
import { PAYMENT_STATUSES } from "@/lib/constants";
import { formatDateIST, getTodayISTDateString, toISTDateString } from "@/lib/datetime";
import { resolveAsOfDate } from "@/lib/alerts";
import {
  COURT_CASE_WITH_RELATIONS,
  serializeCourtCaseWithRole,
} from "@/lib/courtCases";

// Read-only compliance payments ledger for secretary, advocate, and admin.
export async function GET(request: Request) {
  const { user, errorResponse } = await requireApiAuth([
    "secretary",
    "advocate",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  const { searchParams } = new URL(request.url);
  const paymentStatus = (searchParams.get("paymentStatus") ?? "").trim();
  const search = (searchParams.get("search") ?? "").trim().toLowerCase();
  const fromDate = (searchParams.get("from") ?? "").trim();
  const toDate = (searchParams.get("to") ?? "").trim();
  const { now, asOfOverride } = resolveAsOfDate(searchParams.get("asOf"));

  if (
    paymentStatus &&
    paymentStatus !== "ALL" &&
    !(PAYMENT_STATUSES as readonly string[]).includes(paymentStatus)
  ) {
    return NextResponse.json(
      { error: "Invalid payment state filter" },
      { status: 400 }
    );
  }

  const allPaymentCases = await prisma.courtCase.findMany({
    where: {
      active: true,
      OR: [
        { paymentStatus: { not: "Not due" } },
        { complianceAmount: { not: null } },
        { paidOn: { not: null } },
      ],
    },
    include: COURT_CASE_WITH_RELATIONS,
    orderBy: [{ updatedAt: "desc" }],
  });

  // Unfiltered top counts across all compliance payment cases
  let pending = 0;
  let paidNotSent = 0;
  let sentAwaitingApproval = 0;
  let approved = 0;
  let approvedTotalAmount = 0;

  for (const c of allPaymentCases) {
    if (c.paymentStatus === "Pending") pending += 1;
    else if (c.paymentStatus === "Paid") paidNotSent += 1;
    else if (c.paymentStatus === "Sent") sentAwaitingApproval += 1;
    else if (c.paymentStatus === "Approved") {
      approved += 1;
      approvedTotalAmount += c.complianceAmount ?? 0;
    }
  }

  const filtered = allPaymentCases.filter((c) => {
    if (paymentStatus && paymentStatus !== "ALL" && c.paymentStatus !== paymentStatus) {
      return false;
    }
    if (search) {
      const matches =
        c.caseNumber.toLowerCase().includes(search) ||
        c.courtNumber.toLowerCase().includes(search) ||
        (c.paymentReference ?? "").toLowerCase().includes(search);
      if (!matches) return false;
    }
    if (fromDate || toDate) {
      const relevantDate = toISTDateString(c.paidOn ?? c.hearingDate);
      if (fromDate && relevantDate < fromDate) return false;
      if (toDate && relevantDate > toDate) return false;
    }
    return true;
  });

  return NextResponse.json({
    counts: {
      pending,
      paidNotSent,
      sentAwaitingApproval,
      approved,
      approvedTotalAmount: Math.round(approvedTotalAmount * 100) / 100,
    },
    payments: filtered.map((c) => serializeCourtCaseWithRole(c, now, user.role)),
    todayIST: getTodayISTDateString(now),
    asOfIST: formatDateIST(now),
    asOfOverride,
  });
}
