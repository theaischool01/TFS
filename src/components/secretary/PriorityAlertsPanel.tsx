"use client";

import { useEffect } from "react";
import Link from "next/link";
import { formatAmountINR } from "@/lib/constants";
import { StatusBadge } from "@/components/StatusBadge";
import type { PaymentNotice, SystemAlert } from "./types";

export type AlertFilterKey =
  | "ALL"
  | "CourtCase"
  | "Meeting"
  | "FileRecord"
  | "WorkItem";

const FILTER_TABS: Array<{ id: AlertFilterKey; label: string }> = [
  { id: "ALL", label: "All" },
  { id: "CourtCase", label: "Court Cases" },
  { id: "Meeting", label: "Meetings" },
  { id: "FileRecord", label: "Files" },
  { id: "WorkItem", label: "Work Items" },
];

const MODULE_TAG: Record<SystemAlert["entityType"], string> = {
  CourtCase: "Court Cases",
  Meeting: "Meetings",
  FileRecord: "Files",
  WorkItem: "Work Items",
};

const RULE_LABEL: Record<SystemAlert["rule"], string> = {
  OVERDUE: "Overdue",
  HEARING_SOON: "Hearing soon",
  MEETING_SOON: "Meeting soon",
  FILE_PENDING_LONG: "Pending long",
  COMPLIANCE_PAYMENT_PENDING: "Payment pending",
};

const INITIAL_VISIBLE_ALERTS = 5;

interface Props {
  alerts: SystemAlert[];
  paymentNotices: PaymentNotice[];
  thresholds: {
    hearingDays: number;
    filePendingDays: number;
    meetingHours: number;
  };
  selectedFilter: AlertFilterKey;
  allAlertsOpen: boolean;
  sendingCaseId: string | null;
  onSelectFilter: (filter: AlertFilterKey) => void;
  onToggleAllAlerts: (open: boolean) => void;
  onSelectAlert: (
    entityType: SystemAlert["entityType"],
    entityId: string
  ) => void;
  onSendReport: (caseId: string) => void;
}

function AlertFeedRow({
  alert,
  onClick,
}: {
  alert: SystemAlert;
  onClick: () => void;
}) {
  return (
    <div className="px-3.5 py-2.5 hover:bg-gray-50 transition-colors flex items-start justify-between gap-3">
      <button
        type="button"
        onClick={onClick}
        className="flex-1 text-left flex items-start gap-2.5 min-w-0 focus:outline-none"
      >
        <span
          className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${
            alert.tone === "red" ? "bg-red-600" : "bg-amber-600"
          }`}
          aria-hidden="true"
        />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-sm font-medium text-navy truncate max-w-full hover:underline">
              {alert.title}
            </span>
            <span className="text-[11px] text-gray-500">
              {MODULE_TAG[alert.entityType]}
            </span>
          </div>
          <p className="text-xs text-gray-600 mt-0.5 line-clamp-1">
            {alert.message}
          </p>
        </div>
      </button>

      <div className="flex items-center gap-2 shrink-0 pt-0.5">
        {alert.rule === "COMPLIANCE_PAYMENT_PENDING" && alert.paymentUrl && (
          <Link
            href={alert.paymentUrl}
            className="bg-navy hover:bg-navyHover text-white text-xs font-medium px-2.5 py-0.5 rounded-sm"
          >
            Pay
          </Link>
        )}
        <StatusBadge tone={alert.tone}>
          {alert.deadlineLabel || RULE_LABEL[alert.rule]}
        </StatusBadge>
        <button
          type="button"
          onClick={onClick}
          aria-label={`Inspect ${alert.title}`}
          className="text-xs text-gray-400 hover:text-navy"
        >
          &rsaquo;
        </button>
      </div>
    </div>
  );
}

export function PriorityAlertsPanel({
  alerts,
  paymentNotices,
  thresholds,
  selectedFilter,
  allAlertsOpen,
  sendingCaseId,
  onSelectFilter,
  onToggleAllAlerts,
  onSelectAlert,
  onSendReport,
}: Props) {
  useEffect(() => {
    if (!allAlertsOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onToggleAllAlerts(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [allAlertsOpen, onToggleAllAlerts]);

  const counts: Record<AlertFilterKey, number> = {
    ALL: alerts.length,
    CourtCase: alerts.filter((a) => a.entityType === "CourtCase").length,
    Meeting: alerts.filter((a) => a.entityType === "Meeting").length,
    FileRecord: alerts.filter((a) => a.entityType === "FileRecord").length,
    WorkItem: alerts.filter((a) => a.entityType === "WorkItem").length,
  };

  const filtered =
    selectedFilter === "ALL"
      ? alerts
      : alerts.filter((a) => a.entityType === selectedFilter);

  const topVisible = filtered.slice(0, INITIAL_VISIBLE_ALERTS);
  const overdueCount = filtered.filter((a) => a.rule === "OVERDUE").length;
  const pendingPayCount = filtered.filter(
    (a) => a.rule === "COMPLIANCE_PAYMENT_PENDING"
  ).length;

  return (
    <>
      <section
        aria-label="Priority Alerts"
        className="bg-white border border-gray-200 rounded shadow-sm flex flex-col"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-gray-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-gray-900">
              Priority Alerts
            </h3>
            <span className="text-xs font-semibold px-2 py-0.5 rounded bg-gray-100 text-gray-700 tabular-nums">
              {filtered.length}
            </span>
            {pendingPayCount > 0 && (
              <span className="text-xs font-medium text-red-700">
                {pendingPayCount} payment pending
              </span>
            )}
            {overdueCount > 0 && (
              <span className="text-xs font-medium text-red-700">
                {overdueCount} overdue
              </span>
            )}
          </div>

          {alerts.length > 0 && (
            <button
              type="button"
              onClick={() => onToggleAllAlerts(true)}
              className="text-xs font-medium text-navy hover:underline"
            >
              View All Alerts ({alerts.length})
            </button>
          )}
        </div>

        {/* Module Filter Strip */}
        <div className="px-4 py-2 border-b border-gray-100 bg-gray-50/60 flex flex-wrap items-center gap-1.5">
          {FILTER_TABS.map((tab) => {
            const active = selectedFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectFilter(tab.id)}
                className={`px-2.5 py-1 text-xs rounded border transition-colors ${
                  active
                    ? "bg-navy text-white border-navy font-medium"
                    : "bg-white text-gray-700 border-gray-200 hover:border-gray-300"
                }`}
              >
                {tab.label}{" "}
                <span className={active ? "text-gray-200" : "text-gray-400"}>
                  ({counts[tab.id]})
                </span>
              </button>
            );
          })}
        </div>

        {/* Compact Priority Feed */}
        {topVisible.length === 0 ? (
          <div className="px-4 py-6 text-center text-sm text-gray-500">
            No active alerts in this category.
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {topVisible.map((alert) => (
              <AlertFeedRow
                key={alert.id}
                alert={alert}
                onClick={() => onSelectAlert(alert.entityType, alert.entityId)}
              />
            ))}
          </div>
        )}

        {/* Compliance Payment Notices (Paid not sent / Sent awaiting approval — NOT counted in alerts) */}
        {paymentNotices.length > 0 && (
          <div className="border-t border-gray-200 bg-gray-50/70">
            <div className="px-4 py-2 border-b border-gray-200 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-gray-700">
                Compliance Payment Notices ({paymentNotices.length})
              </span>
              <span className="text-[11px] text-gray-500">
                Not counted in alert total
              </span>
            </div>
            <div className="divide-y divide-gray-200">
              {paymentNotices.map((notice) => (
                <div
                  key={notice.id}
                  className="px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs bg-white"
                >
                  <button
                    type="button"
                    onClick={() => onSelectAlert("CourtCase", notice.caseId)}
                    className="text-left min-w-0 flex-1"
                  >
                    <span className="font-medium text-navy hover:underline">
                      {notice.caseNumber}
                    </span>
                    <span className="text-gray-500 ml-1.5">
                      ({formatAmountINR(notice.complianceAmount)})
                    </span>
                    <span className="block text-[11px] text-gray-600">
                      {notice.kind === "PAID_NOT_SENT"
                        ? `Paid (Ref: ${notice.paymentReference || "-"}) — report ready to send`
                        : "Awaiting advocate approval"}
                    </span>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    {notice.reportDownloadUrl && (
                      <a
                        href={notice.reportDownloadUrl}
                        className="text-navy font-medium hover:underline"
                      >
                        Report
                      </a>
                    )}
                    {notice.kind === "PAID_NOT_SENT" ? (
                      <button
                        type="button"
                        disabled={sendingCaseId === notice.caseId}
                        onClick={() => onSendReport(notice.caseId)}
                        className="bg-navy hover:bg-navyHover text-white px-2.5 py-0.5 rounded-sm font-medium disabled:opacity-60"
                      >
                        {sendingCaseId === notice.caseId ? "Sending..." : "Send"}
                      </button>
                    ) : (
                      <StatusBadge tone="amber">
                        Awaiting advocate approval
                      </StatusBadge>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="px-4 py-2 border-t border-gray-100 bg-gray-50/50 flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-500 rounded-b">
          <span>
            Order: Payment pending / Overdue &gt; Hearing (
            {thresholds.hearingDays}d) &gt; Meeting ({thresholds.meetingHours}h)
            &gt; File pending (&gt;{thresholds.filePendingDays}d)
          </span>
          {filtered.length > INITIAL_VISIBLE_ALERTS && (
            <button
              type="button"
              onClick={() => onToggleAllAlerts(true)}
              className="font-medium text-navy hover:underline"
            >
              +{filtered.length - INITIAL_VISIBLE_ALERTS} more alerts &rarr;
            </button>
          )}
        </div>
      </section>

      {/* Dedicated Expanded All Alerts Modal */}
      {allAlertsOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 flex items-start justify-center p-4 overflow-y-auto"
          onClick={() => onToggleAllAlerts(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="all-alerts-modal-title"
        >
          <div
            className="w-full max-w-3xl bg-white border border-gray-300 rounded shadow-sm my-6 overflow-hidden flex flex-col max-h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-navy text-white px-4 py-3 flex items-center justify-between gap-3 shrink-0">
              <div>
                <h2
                  id="all-alerts-modal-title"
                  className="text-sm font-semibold"
                >
                  All Priority Alerts ({filtered.length})
                </h2>
                <p className="text-xs text-gray-200">
                  Pending payments and deadline alerts sorted by severity
                </p>
              </div>
              <button
                type="button"
                onClick={() => onToggleAllAlerts(false)}
                className="border border-white/30 px-2.5 py-1 text-xs rounded hover:bg-navyHover"
              >
                Close
              </button>
            </div>

            <div className="px-4 py-2.5 border-b border-gray-200 bg-gray-50 flex flex-wrap items-center gap-1.5 shrink-0">
              {FILTER_TABS.map((tab) => {
                const active = selectedFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => onSelectFilter(tab.id)}
                    className={`px-2.5 py-1 text-xs rounded border ${
                      active
                        ? "bg-navy text-white border-navy font-medium"
                        : "bg-white text-gray-700 border-gray-200 hover:border-gray-300"
                    }`}
                  >
                    {tab.label} ({counts[tab.id]})
                  </button>
                );
              })}
            </div>

            <div className="overflow-y-auto overscroll-contain divide-y divide-gray-100 flex-1">
              {filtered.length === 0 ? (
                <p className="p-6 text-center text-sm text-gray-500">
                  No alerts match the selected filter.
                </p>
              ) : (
                filtered.map((alert) => (
                  <AlertFeedRow
                    key={alert.id}
                    alert={alert}
                    onClick={() => {
                      onSelectAlert(alert.entityType, alert.entityId);
                    }}
                  />
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
