"use client";

import Link from "next/link";
import type { ExecutiveModuleKey, SecretaryCardsData } from "./types";
import { withAsOf } from "./types";

interface Props {
  moduleKey: ExecutiveModuleKey;
  cards: SecretaryCardsData;
  filePendingDays: number;
  asOfParam: string | null;
  onClose: () => void;
  onFocusChart: (moduleKey: ExecutiveModuleKey) => void;
}

interface BreakdownStat {
  label: string;
  value: number;
  note?: string;
  tone?: "red" | "amber" | "green" | "neutral";
  href: string;
}

const STAT_TONE: Record<NonNullable<BreakdownStat["tone"]>, string> = {
  red: "text-red-700",
  amber: "text-amber-700",
  green: "text-green-700",
  neutral: "text-gray-900",
};

export function ModuleMetricBreakdown({
  moduleKey,
  cards,
  filePendingDays,
  asOfParam,
  onClose,
  onFocusChart,
}: Props) {
  let heading = "";
  let footnote = "";
  let moduleHref = "";
  let moduleLinkLabel = "";
  let stats: BreakdownStat[] = [];

  if (moduleKey === "courtCases") {
    const c = cards.courtCases;
    heading = "Court Cases & Compliance Payments — Detailed Breakdown";
    footnote = `Hearings today (${c.hearingsToday}) and next 7 days (${c.hearingsNext7Days}) are subsets of Pending cases. Disposed cases (${c.disposed}) are finished. Compliance payments: ${c.pendingPayment} pending, ${c.paidNotSent} paid (not sent), ${c.sentAwaitingApproval} sent (awaiting approval), ${c.approvedPayment} approved.`;
    moduleHref = withAsOf("/dashboard/secretary/court-cases", asOfParam);
    moduleLinkLabel = "Open Court Cases";
    stats = [
      {
        label: "Pending cases",
        value: c.pending,
        href: withAsOf(
          "/dashboard/secretary/court-cases?scope=pending",
          asOfParam
        ),
      },
      {
        label: "Hearings today",
        value: c.hearingsToday,
        tone: c.hearingsToday > 0 ? "amber" : "neutral",
        href: withAsOf(
          "/dashboard/secretary/court-cases?scope=pending&datePreset=today",
          asOfParam
        ),
      },
      {
        label: "Overdue hearings",
        value: c.overdue,
        tone: c.overdue > 0 ? "red" : "neutral",
        href: withAsOf(
          "/dashboard/secretary/court-cases?scope=pending&overdue=true",
          asOfParam
        ),
      },
      {
        label: "Pending payment",
        value: c.pendingPayment,
        tone: c.pendingPayment > 0 ? "red" : "neutral",
        href: withAsOf(
          "/dashboard/secretary/court-cases?paymentStatus=Pending",
          asOfParam
        ),
      },
      {
        label: "Paid (not sent)",
        value: c.paidNotSent,
        tone: c.paidNotSent > 0 ? "amber" : "neutral",
        href: withAsOf(
          "/dashboard/secretary/court-cases?paymentStatus=Paid",
          asOfParam
        ),
      },
      {
        label: "Sent (awaiting approval)",
        value: c.sentAwaitingApproval,
        tone: c.sentAwaitingApproval > 0 ? "amber" : "neutral",
        href: withAsOf(
          "/dashboard/secretary/court-cases?paymentStatus=Sent",
          asOfParam
        ),
      },
    ];
  } else if (moduleKey === "meetings") {
    const m = cards.meetings;
    heading = "Meetings — Daily & Schedule Breakdown";
    footnote =
      m.nextMeeting
        ? `Next upcoming: ${m.nextMeeting.isToday ? "Today" : m.nextMeeting.date} at ${m.nextMeeting.timeFormatted} IST — ${m.nextMeeting.title} (${m.nextMeeting.location}).`
        : "No upcoming scheduled meetings on record.";
    moduleHref = withAsOf("/dashboard/secretary/meetings", asOfParam);
    moduleLinkLabel = "Open Meetings";
    stats = [
      {
        label: "Scheduled today (non-cancelled)",
        value: m.todayTotal,
        href: withAsOf("/dashboard/secretary/meetings?range=today", asOfParam),
      },
      {
        label: "Upcoming today",
        value: m.upcomingToday,
        href: withAsOf(
          "/dashboard/secretary/meetings?range=today&timeBucket=upcoming",
          asOfParam
        ),
      },
      {
        label: "Time passed (unmarked)",
        value: m.timePassedUnmarkedToday,
        tone: m.timePassedUnmarkedToday > 0 ? "amber" : "neutral",
        href: withAsOf(
          "/dashboard/secretary/meetings?range=today&timeBucket=time_passed_unmarked",
          asOfParam
        ),
      },
      {
        label: "Completed today",
        value: m.completedToday,
        tone: "green",
        href: withAsOf(
          "/dashboard/secretary/meetings?range=today&status=Completed",
          asOfParam
        ),
      },
      {
        label: "High priority today",
        value: m.highPriorityToday,
        tone: m.highPriorityToday > 0 ? "red" : "neutral",
        href: withAsOf(
          "/dashboard/secretary/meetings?range=today&priority=High",
          asOfParam
        ),
      },
      {
        label: "All upcoming scheduled",
        value: m.upcomingTotal,
        href: withAsOf(
          "/dashboard/secretary/meetings?range=upcoming&status=Scheduled",
          asOfParam
        ),
      },
    ];
  } else if (moduleKey === "files") {
    const f = cards.files;
    heading = "File Tracking — Detailed Breakdown";
    footnote = `Note: Urgent (${f.urgent}), Overdue (${f.overdue}), and Pending >${filePendingDays}d (${f.pendingTooLong}) are overlapping attributes on the ${f.activeTotal} active files and are not mutually exclusive.`;
    moduleHref = withAsOf("/dashboard/secretary/files", asOfParam);
    moduleLinkLabel = "Open File Tracking (8 Stages)";
    stats = [
      {
        label: "Active files",
        value: f.activeTotal,
        href: withAsOf("/dashboard/secretary/files", asOfParam),
      },
      {
        label: "At Secretary stage",
        value: f.atSecretary,
        href: withAsOf("/dashboard/secretary/files?stage=Secretary", asOfParam),
      },
      {
        label: "Urgent (overlapping)",
        value: f.urgent,
        tone: f.urgent > 0 ? "red" : "neutral",
        href: withAsOf("/dashboard/secretary/files?urgent=true", asOfParam),
      },
      {
        label: "Overdue (overlapping)",
        value: f.overdue,
        tone: f.overdue > 0 ? "red" : "neutral",
        href: withAsOf("/dashboard/secretary/files?dueBucket=overdue", asOfParam),
      },
      {
        label: `Pending >${filePendingDays}d (overlapping)`,
        value: f.pendingTooLong,
        tone: f.pendingTooLong > 0 ? "amber" : "neutral",
        href: withAsOf(
          "/dashboard/secretary/files?pendingLong=true",
          asOfParam
        ),
      },
      {
        label: "Due today",
        value: f.dueToday,
        tone: f.dueToday > 0 ? "amber" : "neutral",
        href: withAsOf("/dashboard/secretary/files?dueToday=true", asOfParam),
      },
    ];
  } else {
    const w = cards.workItems;
    heading = "Work Items — Detailed Breakdown";
    footnote =
      "Open work items exclude Completed records. Status groups and due-date urgency may overlap.";
    moduleHref = withAsOf("/dashboard/secretary/work-items", asOfParam);
    moduleLinkLabel = "Open Work Items";
    stats = [
      {
        label: "Open work items",
        value: w.openTotal,
        href: withAsOf(
          "/dashboard/secretary/work-items?scope=open",
          asOfParam
        ),
      },
      {
        label: "Due today",
        value: w.dueToday,
        tone: w.dueToday > 0 ? "amber" : "neutral",
        href: withAsOf(
          "/dashboard/secretary/work-items?scope=open&dueToday=true",
          asOfParam
        ),
      },
      {
        label: "Overdue",
        value: w.overdue,
        tone: w.overdue > 0 ? "red" : "neutral",
        href: withAsOf(
          "/dashboard/secretary/work-items?scope=open&dueBucket=overdue",
          asOfParam
        ),
      },
      {
        label: "Pending approval",
        value: w.pendingApproval,
        tone: w.pendingApproval > 0 ? "amber" : "neutral",
        href: withAsOf(
          "/dashboard/secretary/work-items?scope=open&status=Pending%20Approval",
          asOfParam
        ),
      },
      {
        label: "In progress",
        value: w.inProgress,
        href: withAsOf(
          "/dashboard/secretary/work-items?scope=open&status=In%20Progress",
          asOfParam
        ),
      },
      {
        label: "Completed",
        value: w.completed,
        tone: "green",
        href: withAsOf(
          "/dashboard/secretary/work-items?scope=completed",
          asOfParam
        ),
      },
    ];
  }

  return (
    <div className="bg-white border border-gray-300 rounded shadow-sm p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-gray-100">
        <h3 className="text-sm font-semibold text-navy">{heading}</h3>
        <div className="flex items-center gap-3 text-xs">
          <button
            type="button"
            onClick={() => onFocusChart(moduleKey)}
            className="text-gray-600 hover:text-navy underline"
          >
            Focus in distribution chart
          </button>
          <Link
            href={moduleHref}
            className="font-medium text-navy hover:underline"
          >
            {moduleLinkLabel} &rarr;
          </Link>
          <button
            type="button"
            onClick={onClose}
            className="border border-gray-300 px-2 py-0.5 rounded text-gray-600 hover:bg-gray-50"
          >
            Close
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 py-3">
        {stats.map((st) => (
          <Link
            key={st.label}
            href={st.href}
            className="border border-gray-200 hover:border-navy rounded p-2.5 bg-gray-50/50 hover:bg-white transition-colors"
          >
            <p className="text-[11px] text-gray-600 leading-snug">{st.label}</p>
            <p
              className={`text-lg font-semibold tabular-nums mt-1 ${STAT_TONE[st.tone ?? "neutral"]}`}
            >
              {st.value}
            </p>
          </Link>
        ))}
      </div>

      <p className="text-xs text-gray-500">{footnote}</p>
    </div>
  );
}
