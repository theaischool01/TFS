"use client";

import type { ExecutiveModuleKey, SecretaryCardsData } from "./types";
import { withAsOf } from "./types";
import { ExecutiveModuleCard } from "./ExecutiveModuleCard";
import { ModuleMetricBreakdown } from "./ModuleMetricBreakdown";

interface Props {
  cards: SecretaryCardsData;
  filePendingDays: number;
  asOfParam: string | null;
  expandedModule: ExecutiveModuleKey | null;
  selectedChartModule: "all" | ExecutiveModuleKey;
  onToggleExpand: (moduleKey: ExecutiveModuleKey) => void;
  onSelectChartModule: (moduleKey: ExecutiveModuleKey) => void;
}

export function ExecutiveOverviewCards({
  cards,
  filePendingDays,
  asOfParam,
  expandedModule,
  selectedChartModule,
  onToggleExpand,
  onSelectChartModule,
}: Props) {
  const cc = cards.courtCases;
  const mt = cards.meetings;
  const fl = cards.files;
  const wk = cards.workItems;

  const nextMeetingLabel = mt.nextMeeting
    ? mt.nextMeeting.isToday
      ? mt.nextMeeting.timeFormatted
      : `${mt.nextMeeting.date.slice(5)} ${mt.nextMeeting.timeFormatted}`
    : "None";

  return (
    <section aria-label="Executive module overview" className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Card 1: Court Cases */}
        <ExecutiveModuleCard
          title="Court Cases"
          primaryValue={cc.pending}
          primaryLabel="pending"
          primaryHref={withAsOf(
            "/dashboard/secretary/court-cases?scope=pending",
            asOfParam
          )}
          primarySubtext={`${cc.disposed} disposed · ${cc.paidNotSent} paid · ${cc.sentAwaitingApproval} sent`}
          metrics={[
            {
              label: "Hearings in next 7 days",
              value: cc.hearingsNext7Days,
              tone: cc.hearingsNext7Days > 0 ? "amber" : "neutral",
              href: withAsOf(
                "/dashboard/secretary/court-cases?scope=pending&datePreset=next7",
                asOfParam
              ),
            },
            {
              label: "Overdue cases",
              value: cc.overdue,
              tone: cc.overdue > 0 ? "red" : "neutral",
              href: withAsOf(
                "/dashboard/secretary/court-cases?scope=pending&overdue=true",
                asOfParam
              ),
            },
            {
              label: "Pending payment",
              value: cc.pendingPayment,
              tone: cc.pendingPayment > 0 ? "red" : "neutral",
              href: withAsOf(
                "/dashboard/secretary/court-cases?paymentStatus=Pending",
                asOfParam
              ),
            },
          ]}
          actionLabel="View Court Cases"
          actionHref={withAsOf("/dashboard/secretary/court-cases", asOfParam)}
          isExpanded={expandedModule === "courtCases"}
          isChartSelected={selectedChartModule === "courtCases"}
          onToggleExpand={() => onToggleExpand("courtCases")}
          onSelectChart={() => onSelectChartModule("courtCases")}
        />

        {/* Card 2: Meetings */}
        <ExecutiveModuleCard
          title="Meetings"
          primaryValue={mt.todayTotal}
          primaryLabel="today"
          primaryHref={withAsOf(
            "/dashboard/secretary/meetings?range=today",
            asOfParam
          )}
          primarySubtext={`${mt.remainingToday} remaining · ${mt.completedToday} completed`}
          metrics={[
            {
              label: "Remaining today",
              value: mt.remainingToday,
              tone: mt.remainingToday > 0 ? "amber" : "neutral",
              href: withAsOf(
                "/dashboard/secretary/meetings?range=today&status=Scheduled",
                asOfParam
              ),
            },
            {
              label: "Completed today",
              value: mt.completedToday,
              tone: mt.completedToday > 0 ? "green" : "neutral",
              href: withAsOf(
                "/dashboard/secretary/meetings?range=today&status=Completed",
                asOfParam
              ),
            },
            {
              label: mt.nextMeeting
                ? `Next: ${mt.nextMeeting.title}`
                : "Next upcoming",
              value: nextMeetingLabel,
              tone:
                mt.nextMeeting?.priority === "High" ? "red" : "neutral",
              href: withAsOf(
                "/dashboard/secretary/meetings?range=upcoming&status=Scheduled",
                asOfParam
              ),
            },
          ]}
          actionLabel="View Meetings"
          actionHref={withAsOf("/dashboard/secretary/meetings", asOfParam)}
          isExpanded={expandedModule === "meetings"}
          isChartSelected={selectedChartModule === "meetings"}
          onToggleExpand={() => onToggleExpand("meetings")}
          onSelectChart={() => onSelectChartModule("meetings")}
        />

        {/* Card 3: File Tracking */}
        <ExecutiveModuleCard
          title="File Tracking"
          primaryValue={fl.activeTotal}
          primaryLabel="active files"
          primaryHref={withAsOf("/dashboard/secretary/files", asOfParam)}
          primarySubtext={`${fl.atSecretary} at Secretary stage`}
          metrics={[
            {
              label: "Urgent files",
              value: fl.urgent,
              tone: fl.urgent > 0 ? "red" : "neutral",
              href: withAsOf(
                "/dashboard/secretary/files?urgent=true",
                asOfParam
              ),
            },
            {
              label: "Overdue files",
              value: fl.overdue,
              tone: fl.overdue > 0 ? "red" : "neutral",
              href: withAsOf(
                "/dashboard/secretary/files?dueBucket=overdue",
                asOfParam
              ),
            },
            {
              label: `Pending >${filePendingDays} days`,
              value: fl.pendingTooLong,
              tone: fl.pendingTooLong > 0 ? "amber" : "neutral",
              href: withAsOf(
                "/dashboard/secretary/files?pendingLong=true",
                asOfParam
              ),
            },
          ]}
          actionLabel="View Files"
          actionHref={withAsOf("/dashboard/secretary/files", asOfParam)}
          isExpanded={expandedModule === "files"}
          isChartSelected={selectedChartModule === "files"}
          onToggleExpand={() => onToggleExpand("files")}
          onSelectChart={() => onSelectChartModule("files")}
        />

        {/* Card 4: Work Items */}
        <ExecutiveModuleCard
          title="Work Items"
          primaryValue={wk.openTotal}
          primaryLabel="open items"
          primaryHref={withAsOf(
            "/dashboard/secretary/work-items?scope=open",
            asOfParam
          )}
          primarySubtext={`${wk.inProgress} in progress · ${wk.completed} completed`}
          metrics={[
            {
              label: "Due today",
              value: wk.dueToday,
              tone: wk.dueToday > 0 ? "amber" : "neutral",
              href: withAsOf(
                "/dashboard/secretary/work-items?scope=open&dueToday=true",
                asOfParam
              ),
            },
            {
              label: "Overdue",
              value: wk.overdue,
              tone: wk.overdue > 0 ? "red" : "neutral",
              href: withAsOf(
                "/dashboard/secretary/work-items?scope=open&dueBucket=overdue",
                asOfParam
              ),
            },
            {
              label: "Pending approval",
              value: wk.pendingApproval,
              tone: wk.pendingApproval > 0 ? "amber" : "neutral",
              href: withAsOf(
                "/dashboard/secretary/work-items?scope=open&status=Pending%20Approval",
                asOfParam
              ),
            },
          ]}
          actionLabel="View Work Items"
          actionHref={withAsOf("/dashboard/secretary/work-items", asOfParam)}
          isExpanded={expandedModule === "workItems"}
          isChartSelected={selectedChartModule === "workItems"}
          onToggleExpand={() => onToggleExpand("workItems")}
          onSelectChart={() => onSelectChartModule("workItems")}
        />
      </div>

      {/* Shared compact expanded breakdown panel beneath card row */}
      {expandedModule && (
        <ModuleMetricBreakdown
          moduleKey={expandedModule}
          cards={cards}
          filePendingDays={filePendingDays}
          asOfParam={asOfParam}
          onClose={() => onToggleExpand(expandedModule)}
          onFocusChart={onSelectChartModule}
        />
      )}
    </section>
  );
}
