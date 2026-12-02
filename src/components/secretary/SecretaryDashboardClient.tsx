"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  DetailHistoryDrawer,
  type DetailDrawerItem,
} from "@/components/DetailHistoryDrawer";
import {
  COURT_CASE_SYNC_STORAGE_KEY,
  notifyCourtCaseDataChanged,
} from "@/components/ComplianceApprovalModals";
import { DashboardFreshness } from "./DashboardFreshness";
import { ExecutiveOverviewCards } from "./ExecutiveOverviewCards";
import { OperationalStatusChart } from "./OperationalStatusChart";
import {
  PriorityAlertsPanel,
  type AlertFilterKey,
} from "./PriorityAlertsPanel";
import { NeedYouTodayPanel } from "./NeedYouTodayPanel";
import {
  buildCourtCaseDetail,
  buildFileDetail,
  buildMeetingDetail,
  buildWorkItemDetail,
  type ExecutiveModuleKey,
  type SecretaryDashboardPayload,
} from "./types";

const AUTO_REFRESH_MS = 5 * 60 * 1000;

function DashboardSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading dashboard">
      <div className="h-7 w-64 bg-gray-200/80 rounded" />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-44 bg-white border border-gray-200 rounded shadow-sm p-4 space-y-3"
          >
            <div className="h-3 w-24 bg-gray-200/80 rounded" />
            <div className="h-7 w-16 bg-gray-200/80 rounded" />
            <div className="space-y-2 pt-2 border-t border-gray-100">
              <div className="h-3 w-full bg-gray-100 rounded" />
              <div className="h-3 w-4/5 bg-gray-100 rounded" />
            </div>
          </div>
        ))}
      </div>
      <div className="h-52 bg-white border border-gray-200 rounded shadow-sm p-4" />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 h-72 bg-white border border-gray-200 rounded shadow-sm" />
        <div className="lg:col-span-5 h-72 bg-white border border-gray-200 rounded shadow-sm" />
      </div>
    </div>
  );
}

export function SecretaryDashboardClient({
  asOfParam,
}: {
  asOfParam: string | null;
}) {
  const [data, setData] = useState<SecretaryDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [initialError, setInitialError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  // Interactive UI state preserved across background 5-minute refreshes
  const [expandedModule, setExpandedModule] =
    useState<ExecutiveModuleKey | null>(null);
  const [selectedChartModule, setSelectedChartModule] = useState<
    "all" | ExecutiveModuleKey
  >("all");
  const [alertFilter, setAlertFilter] = useState<AlertFilterKey>("ALL");
  const [allAlertsOpen, setAllAlertsOpen] = useState(false);
  const [sendingCaseId, setSendingCaseId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);
  const [selectedDetail, setSelectedDetail] =
    useState<DetailDrawerItem | null>(null);

  const hasDataRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  const loadDashboard = useCallback(
    async (silent = false) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (silent || hasDataRef.current) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        const query = asOfParam
          ? `?asOf=${encodeURIComponent(asOfParam)}`
          : "";
        const res = await fetch(`/api/dashboard/secretary${query}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Failed to load dashboard");

        setData(json as SecretaryDashboardPayload);
        hasDataRef.current = true;
        setInitialError(null);
        setRefreshError(null);
      } catch (err: unknown) {
        if (err instanceof Error && err.name === "AbortError") return;
        const msg =
          err instanceof Error ? err.message : "Unable to load dashboard";
        if (hasDataRef.current) {
          // Preserve existing data and interactive state; show non-blocking stale-data banner
          setRefreshError(msg);
        } else {
          setInitialError(msg);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [asOfParam]
  );

  useEffect(() => {
    void loadDashboard(false);
    const timer = window.setInterval(() => {
      void loadDashboard(true);
    }, AUTO_REFRESH_MS);
    function handleStorage(e: StorageEvent) {
      if (e.key === COURT_CASE_SYNC_STORAGE_KEY) {
        void loadDashboard(true);
      }
    }
    window.addEventListener("storage", handleStorage);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("storage", handleStorage);
      abortRef.current?.abort();
    };
  }, [loadDashboard]);

  const openEntityById = useCallback(
    (
      entityType: "CourtCase" | "FileRecord" | "Meeting" | "WorkItem",
      entityId: string
    ) => {
      if (!data) return;
      if (entityType === "CourtCase") {
        const found = data.courtCases.find((c) => c.id === entityId);
        if (found) setSelectedDetail(buildCourtCaseDetail(found));
      } else if (entityType === "Meeting") {
        const found = data.meetings.find((m) => m.id === entityId);
        if (found) setSelectedDetail(buildMeetingDetail(found));
      } else if (entityType === "FileRecord") {
        const found = data.files.find((f) => f.id === entityId);
        if (found) setSelectedDetail(buildFileDetail(found));
      } else if (entityType === "WorkItem") {
        const found = data.workItems.find((w) => w.id === entityId);
        if (found) setSelectedDetail(buildWorkItemDetail(found));
      }
    },
    [data]
  );

  function handleToggleExpand(moduleKey: ExecutiveModuleKey) {
    setExpandedModule((prev) => (prev === moduleKey ? null : moduleKey));
  }

  function handleSelectCardChart(moduleKey: ExecutiveModuleKey) {
    setSelectedChartModule((prev) => (prev === moduleKey ? "all" : moduleKey));
  }

  async function handleSendReport(caseId: string) {
    if (sendingCaseId) return;
    setSendingCaseId(caseId);
    setActionNotice(null);
    try {
      const res = await fetch(`/api/court-cases/${caseId}/send-report`, {
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Failed to send compliance report");
      }
      setActionNotice({
        kind: "ok",
        text: `Compliance report sent to advocate for ${json.courtCase.case_number}. Awaiting advocate approval.`,
      });
      notifyCourtCaseDataChanged();
      await loadDashboard(true);
    } catch (err: unknown) {
      setActionNotice({
        kind: "err",
        text:
          err instanceof Error
            ? err.message
            : "Failed to send compliance report",
      });
    } finally {
      setSendingCaseId(null);
    }
  }

  if (loading && !data) {
    return <DashboardSkeleton />;
  }

  if (!data) {
    return (
      <div className="bg-white border border-red-200 rounded shadow-sm p-5 space-y-3">
        <p className="text-sm font-medium text-red-700">
          {initialError || "Unable to load executive dashboard."}
        </p>
        <button
          type="button"
          onClick={() => void loadDashboard(false)}
          className="bg-navy hover:bg-navyHover text-white text-xs font-medium px-3.5 py-1.5 rounded"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* A & F: Compact Executive Header + Minimal Data Freshness */}
      <DashboardFreshness
        asOfIST={data.asOfIST}
        asOfOverride={data.asOfOverride}
        generatedAtIST={data.generatedAtIST}
        refreshing={refreshing}
        refreshError={refreshError}
        onRefresh={() => void loadDashboard(true)}
      />

      {actionNotice && (
        <div
          role="status"
          className={`border rounded px-3 py-2 text-xs bg-white flex items-center justify-between gap-2 ${
            actionNotice.kind === "ok"
              ? "border-green-300 text-green-700"
              : "border-red-300 text-red-700"
          }`}
        >
          <span>{actionNotice.text}</span>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            className="text-gray-500 hover:text-gray-800"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* B: Four Interactive Executive Module Cards + Shared Compact Breakdown */}
      <ExecutiveOverviewCards
        cards={data.cards}
        filePendingDays={data.thresholds.filePendingDays}
        asOfParam={asOfParam}
        expandedModule={expandedModule}
        selectedChartModule={selectedChartModule}
        onToggleExpand={handleToggleExpand}
        onSelectChartModule={handleSelectCardChart}
      />

      {/* C: Interactive Module-Aware Operational Status Distribution Donut */}
      <OperationalStatusChart
        distributions={data.distributions}
        selectedMode={selectedChartModule}
        asOfParam={asOfParam}
        onSelectMode={setSelectedChartModule}
      />

      {/* D & E: Priority Alerts (~60%) & Need You Today (~40%) Side by Side */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-7">
          <PriorityAlertsPanel
            alerts={data.alerts}
            paymentNotices={data.paymentNotices ?? []}
            thresholds={data.thresholds}
            selectedFilter={alertFilter}
            allAlertsOpen={allAlertsOpen}
            sendingCaseId={sendingCaseId}
            onSelectFilter={setAlertFilter}
            onToggleAllAlerts={setAllAlertsOpen}
            onSelectAlert={openEntityById}
            onSendReport={(caseId) => void handleSendReport(caseId)}
          />
        </div>

        <div className="lg:col-span-5">
          <NeedYouTodayPanel
            asOfIST={data.asOfIST}
            todayItems={data.needYouToday.todayItems}
            overdueItems={data.needYouToday.overdueItems}
            completedToday={data.needYouToday.completedToday}
            onSelectItem={openEntityById}
          />
        </div>
      </div>

      {/* Record Details, Secretariat Stage History & Audit Log Modal */}
      <DetailHistoryDrawer
        item={selectedDetail}
        asOfParam={asOfParam}
        onClose={() => setSelectedDetail(null)}
      />
    </div>
  );
}
