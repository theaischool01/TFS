"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  COURT_CASE_STATUSES,
  PAYMENT_STATUSES,
  formatAmountINR,
} from "@/lib/constants";
import { addDaysToISTDateString } from "@/lib/datetime";
import {
  StatusBadge,
  getCaseStatusTone,
  getPaymentStatusTone,
} from "@/components/StatusBadge";
import {
  DetailHistoryDrawer,
  type DetailDrawerItem,
} from "@/components/DetailHistoryDrawer";
import {
  COURT_CASE_SYNC_STORAGE_KEY,
  notifyCourtCaseDataChanged,
} from "@/components/ComplianceApprovalModals";
import {
  FilterToolbarCard,
  ModuleSummaryStrip,
  PaginationBar,
} from "./SharedFilterToolbar";
import {
  buildCourtCaseDetail,
  formatDaysLeftLabel,
  type SecretaryCourtCaseRow,
} from "./types";

const PAGE_SIZE = 15;

type ScopeOption = "all" | "pending" | "disposed";
type DatePreset =
  | "all"
  | "today"
  | "tomorrow"
  | "next7"
  | "next7_excl_today"
  | "next30";
type SortField = "hearing_date" | "case_number" | "court_number" | "status";

interface ApiCaseRow extends SecretaryCourtCaseRow {
  daysUntilHearing: number;
}

export function SecretaryCourtCasesView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const asOfParam = searchParams.get("asOf");
  const rawScope = searchParams.get("scope");
  const scope: ScopeOption =
    rawScope === "pending" || rawScope === "disposed" ? rawScope : "all";
  const search = searchParams.get("search") ?? "";
  const court = searchParams.get("court") ?? "ALL";
  const status = searchParams.get("status") ?? "ALL";
  const paymentStatus = searchParams.get("paymentStatus") ?? "ALL";
  const datePreset =
    (searchParams.get("datePreset") as DatePreset) || "all";
  const bucket = searchParams.get("bucket") ?? "";
  const fromDate = searchParams.get("from") ?? "";
  const toDate = searchParams.get("to") ?? "";
  const overdueOnly = searchParams.get("overdue") === "true";
  const upcomingOnly = searchParams.get("upcoming") === "true";

  const [cases, setCases] = useState<ApiCaseRow[]>([]);
  const [todayIST, setTodayIST] = useState("");
  const [asOfIST, setAsOfIST] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);
  const [sendingCaseId, setSendingCaseId] = useState<string | null>(null);

  const [sortField, setSortField] = useState<SortField>("hearing_date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [selectedDetail, setSelectedDetail] =
    useState<DetailDrawerItem | null>(null);

  const updateParams = useCallback(
    (updates: Record<string, string | null>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(updates)) {
        if (!v || v === "all" || v === "ALL") next.delete(k);
        else next.set(k, v);
      }
      if (asOfParam) next.set("asOf", asOfParam);
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
      setPage(1);
    },
    [asOfParam, pathname, router, searchParams]
  );

  const clearFilters = useCallback(() => {
    const next = new URLSearchParams();
    if (asOfParam) next.set("asOf", asOfParam);
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    setPage(1);
  }, [asOfParam, pathname, router]);

  const loadCases = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const query = asOfParam ? `?asOf=${encodeURIComponent(asOfParam)}` : "";
      const res = await fetch(`/api/court-cases${query}`, {
        cache: "no-store",
        signal,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load court cases");
      setCases(
        (json.cases ?? []).map((c: ApiCaseRow) => ({
          ...c,
          daysLeft: c.daysUntilHearing,
        }))
      );
      setTodayIST(json.todayIST ?? "");
      setAsOfIST(json.asOfIST ?? "");
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "AbortError") return;
      setError(
        err instanceof Error ? err.message : "Failed to load court cases"
      );
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [asOfParam]);

  useEffect(() => {
    const controller = new AbortController();
    void loadCases(controller.signal);
    function handleStorage(e: StorageEvent) {
      if (e.key === COURT_CASE_SYNC_STORAGE_KEY) {
        void loadCases();
      }
    }
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener("storage", handleStorage);
      controller.abort();
    };
  }, [loadCases]);

  async function handleSendReport(c: ApiCaseRow) {
    if (sendingCaseId) return;
    setSendingCaseId(c.id);
    setActionMessage(null);
    try {
      const res = await fetch(`/api/court-cases/${c.id}/send-report`, {
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok)
        throw new Error(json.error || "Failed to send compliance report");
      setActionMessage({
        kind: "ok",
        text: `Compliance report sent to advocate for ${c.case_number}. Awaiting advocate approval.`,
      });
      notifyCourtCaseDataChanged();
      await loadCases();
    } catch (err: unknown) {
      setActionMessage({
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

  const courtOptions = useMemo(() => {
    const unique = Array.from(new Set(cases.map((c) => c.court_number)));
    return unique.sort((a, b) => a.localeCompare(b));
  }, [cases]);

  const summary = useMemo(() => {
    let pending = 0;
    let hearingsToday = 0;
    let next7Days = 0;
    let overdue = 0;
    let pendingPayment = 0;
    let disposed = 0;
    for (const c of cases) {
      if (c.payment_status === "Pending") pendingPayment += 1;
      if (!c.isPending) {
        disposed += 1;
        continue;
      }
      pending += 1;
      if (c.isHearingToday) hearingsToday += 1;
      if (c.isHearingNext7Days) next7Days += 1;
      if (c.isOverdue) overdue += 1;
    }
    return { pending, hearingsToday, next7Days, overdue, pendingPayment, disposed };
  }, [cases]);

  const filteredCases = useMemo(() => {
    const q = search.trim().toLowerCase();
    const tomorrowStr = todayIST ? addDaysToISTDateString(todayIST, 1) : "";
    const plus7Str = todayIST ? addDaysToISTDateString(todayIST, 7) : "";
    const plus30Str = todayIST ? addDaysToISTDateString(todayIST, 30) : "";

    return cases.filter((c) => {
      if (scope === "pending" && !c.isPending) return false;
      if (scope === "disposed" && c.isPending) return false;
      if (court !== "ALL" && c.court_number !== court) return false;
      if (status !== "ALL" && c.status !== status) return false;
      if (paymentStatus !== "ALL" && c.payment_status !== paymentStatus)
        return false;
      if (overdueOnly && !c.isOverdue) return false;
      if (upcomingOnly && (!c.isPending || c.daysLeft < 0)) return false;
      if (bucket && c.bucket !== bucket) return false;

      const hDate = c.hearing_date || c.date;
      if (todayIST) {
        if (datePreset === "today" && hDate !== todayIST) return false;
        if (datePreset === "tomorrow" && hDate !== tomorrowStr) return false;
        if (
          datePreset === "next7" &&
          (hDate < todayIST || hDate > plus7Str)
        ) {
          return false;
        }
        if (
          datePreset === "next7_excl_today" &&
          (hDate < tomorrowStr || hDate > plus7Str)
        ) {
          return false;
        }
        if (
          datePreset === "next30" &&
          (hDate < todayIST || hDate > plus30Str)
        ) {
          return false;
        }
      }

      if (fromDate && hDate < fromDate) return false;
      if (toDate && hDate > toDate) return false;

      if (
        q &&
        !c.case_number.toLowerCase().includes(q) &&
        !c.court_number.toLowerCase().includes(q) &&
        !(c.contempt_number ?? "").toLowerCase().includes(q) &&
        !(c.rit_number ?? "").toLowerCase().includes(q) &&
        !(c.token ?? "").toLowerCase().includes(q) &&
        !c.status.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [
    bucket,
    cases,
    court,
    datePreset,
    fromDate,
    overdueOnly,
    paymentStatus,
    scope,
    search,
    status,
    toDate,
    todayIST,
    upcomingOnly,
  ]);

  const sortedCases = useMemo(() => {
    const copy = [...filteredCases];
    copy.sort((a, b) => {
      let cmp = 0;
      if (sortField === "hearing_date")
        cmp = (a.hearing_date || a.date).localeCompare(
          b.hearing_date || b.date
        );
      else if (sortField === "case_number")
        cmp = a.case_number.localeCompare(b.case_number);
      else if (sortField === "court_number")
        cmp = a.court_number.localeCompare(b.court_number);
      else cmp = a.status.localeCompare(b.status);
      return sortDir === "asc" ? cmp : -cmp;
    });
    return copy;
  }, [filteredCases, sortDir, sortField]);

  const totalPages = Math.max(1, Math.ceil(sortedCases.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = sortedCases.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  function toggleSort(field: SortField) {
    if (sortField === field) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir("asc");
    }
  }

  const hasActiveFilters = Boolean(
    scope !== "all" ||
      search.trim() ||
      court !== "ALL" ||
      status !== "ALL" ||
      paymentStatus !== "ALL" ||
      datePreset !== "all" ||
      bucket ||
      fromDate ||
      toDate ||
      overdueOnly ||
      upcomingOnly
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Court Cases</h2>
          <p className="text-xs text-gray-500">
            Executive court register ({asOfIST || "IST"}). Compliance payment
            Pay and Send actions are enabled; all other case records are
            read-only.
          </p>
        </div>
        {bucket === "other_pending" && (
          <StatusBadge tone="green">
            Filter: Other pending (&gt;7 days)
          </StatusBadge>
        )}
        {datePreset === "next7_excl_today" && (
          <StatusBadge tone="amber">
            Filter: Hearings in next 7 days (excl. today)
          </StatusBadge>
        )}
      </div>

      {actionMessage && (
        <div
          role="status"
          className={`border rounded px-3 py-2 text-xs bg-white ${
            actionMessage.kind === "ok"
              ? "border-green-300 text-green-700"
              : "border-red-300 text-red-700"
          }`}
        >
          {actionMessage.text}
        </div>
      )}

      {/* Compact Summary Strip */}
      <ModuleSummaryStrip
        items={[
          {
            id: "pending",
            label: "Pending cases",
            value: summary.pending,
            active:
              scope === "pending" &&
              datePreset === "all" &&
              !overdueOnly &&
              !bucket &&
              status === "ALL" &&
              paymentStatus === "ALL",
            onClick: () =>
              updateParams({
                scope: "pending",
                datePreset: null,
                overdue: null,
                upcoming: null,
                bucket: null,
                status: null,
                paymentStatus: null,
              }),
          },
          {
            id: "today",
            label: "Hearings today",
            value: summary.hearingsToday,
            tone: summary.hearingsToday > 0 ? "amber" : "neutral",
            active: scope === "pending" && datePreset === "today",
            onClick: () =>
              updateParams({
                scope: "pending",
                datePreset: "today",
                overdue: null,
                bucket: null,
                from: null,
                to: null,
              }),
          },
          {
            id: "next7",
            label: "Next 7 days",
            value: summary.next7Days,
            tone: summary.next7Days > 0 ? "amber" : "neutral",
            active: scope === "pending" && datePreset === "next7",
            onClick: () =>
              updateParams({
                scope: "pending",
                datePreset: "next7",
                overdue: null,
                bucket: null,
                from: null,
                to: null,
              }),
          },
          {
            id: "overdue",
            label: "Overdue cases",
            value: summary.overdue,
            tone: summary.overdue > 0 ? "red" : "neutral",
            active: overdueOnly,
            onClick: () =>
              updateParams({
                scope: "pending",
                overdue: overdueOnly ? null : "true",
                datePreset: null,
                upcoming: null,
                bucket: null,
              }),
          },
          {
            id: "pendingPayment",
            label: "Pending payment",
            value: summary.pendingPayment,
            tone: summary.pendingPayment > 0 ? "red" : "neutral",
            active: paymentStatus === "Pending",
            onClick: () =>
              updateParams({
                paymentStatus: paymentStatus === "Pending" ? null : "Pending",
                scope: null,
              }),
          },
          {
            id: "disposed",
            label: "Disposed cases",
            value: summary.disposed,
            tone: "green",
            active: scope === "disposed",
            onClick: () =>
              updateParams({
                scope: "disposed",
                overdue: null,
                datePreset: null,
                upcoming: null,
                bucket: null,
                paymentStatus: null,
              }),
          },
        ]}
      />

      {/* Filter Toolbar */}
      <FilterToolbarCard
        resultCount={sortedCases.length}
        totalCount={cases.length}
        hasActiveFilters={hasActiveFilters}
        onClear={clearFilters}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <input
            type="search"
            aria-label="Search by case number or court"
            placeholder="Search case, court, contempt, RIT..."
            value={search}
            onChange={(e) => updateParams({ search: e.target.value })}
            className="border border-gray-300 rounded px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
          />

          <select
            aria-label="Filter by court"
            value={court}
            onChange={(e) => updateParams({ court: e.target.value })}
            className="border border-gray-300 rounded px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
          >
            <option value="ALL">All courts</option>
            {courtOptions.map((ct) => (
              <option key={ct} value={ct}>
                {ct}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by case status"
            value={status}
            onChange={(e) => updateParams({ status: e.target.value })}
            className="border border-gray-300 rounded px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
          >
            <option value="ALL">All statuses</option>
            {COURT_CASE_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by payment state"
            value={paymentStatus}
            onChange={(e) => updateParams({ paymentStatus: e.target.value })}
            className="border border-gray-300 rounded px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
          >
            <option value="ALL">All payment states</option>
            {PAYMENT_STATUSES.map((ps) => (
              <option key={ps} value={ps}>
                {ps}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by pending or disposed"
            value={scope}
            onChange={(e) =>
              updateParams({ scope: e.target.value, bucket: null })
            }
            className="border border-gray-300 rounded px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
          >
            <option value="all">Pending &amp; Disposed</option>
            <option value="pending">Pending only</option>
            <option value="disposed">Disposed only</option>
          </select>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                updateParams({
                  overdue: overdueOnly ? null : "true",
                  upcoming: null,
                  bucket: null,
                })
              }
              className={`flex-1 px-2 py-1.5 text-xs rounded border ${
                overdueOnly
                  ? "bg-red-700 text-white border-red-700 font-medium"
                  : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50"
              }`}
            >
              Overdue
            </button>
            <button
              type="button"
              onClick={() =>
                updateParams({
                  upcoming: upcomingOnly ? null : "true",
                  overdue: null,
                  scope: upcomingOnly ? scope : "pending",
                  bucket: null,
                })
              }
              className={`flex-1 px-2 py-1.5 text-xs rounded border ${
                upcomingOnly
                  ? "bg-navy text-white border-navy font-medium"
                  : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50"
              }`}
            >
              Upcoming
            </button>
          </div>
        </div>

        {/* Date Presets + Custom Range */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-gray-500 mr-1">Hearing date:</span>
            {(
              [
                { id: "today", label: "Today" },
                { id: "tomorrow", label: "Tomorrow" },
                { id: "next7", label: "Next 7 Days" },
                { id: "next30", label: "Next 30 Days" },
                { id: "all", label: "All" },
              ] as const
            ).map((p) => {
              const active = datePreset === p.id && !fromDate && !toDate;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() =>
                    updateParams({
                      datePreset: p.id === "all" ? null : p.id,
                      from: null,
                      to: null,
                      bucket: null,
                    })
                  }
                  className={`px-2.5 py-1 text-xs rounded border ${
                    active
                      ? "bg-navy text-white border-navy font-medium"
                      : "bg-gray-50 text-gray-700 border-gray-200 hover:border-gray-300"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="text-gray-500 flex items-center gap-1">
              From
              <input
                type="date"
                value={fromDate}
                onChange={(e) =>
                  updateParams({
                    from: e.target.value,
                    datePreset: null,
                    bucket: null,
                  })
                }
                className="border border-gray-300 rounded px-2 py-1 text-xs text-gray-800 bg-white"
              />
            </label>
            <label className="text-gray-500 flex items-center gap-1">
              To
              <input
                type="date"
                value={toDate}
                onChange={(e) =>
                  updateParams({
                    to: e.target.value,
                    datePreset: null,
                    bucket: null,
                  })
                }
                className="border border-gray-300 rounded px-2 py-1 text-xs text-gray-800 bg-white"
              />
            </label>
          </div>
        </div>
      </FilterToolbarCard>

      {error && (
        <div className="bg-white border border-red-200 rounded p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Executive Court Cases Table */}
      <div className="bg-white border border-gray-200 rounded shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-xs text-gray-600">
                <th className="px-4 py-2.5 font-semibold">
                  <button
                    type="button"
                    onClick={() => toggleSort("case_number")}
                    className="hover:text-navy"
                  >
                    Case / Court{" "}
                    {sortField === "case_number"
                      ? sortDir === "asc"
                        ? "↑"
                        : "↓"
                      : ""}
                  </button>
                </th>
                <th className="px-4 py-2.5 font-semibold">
                  <button
                    type="button"
                    onClick={() => toggleSort("status")}
                    className="hover:text-navy"
                  >
                    Status{" "}
                    {sortField === "status"
                      ? sortDir === "asc"
                        ? "↑"
                        : "↓"
                      : ""}
                  </button>
                </th>
                <th className="px-4 py-2.5 font-semibold">
                  <button
                    type="button"
                    onClick={() => toggleSort("hearing_date")}
                    className="hover:text-navy"
                  >
                    Hearing Date (IST){" "}
                    {sortField === "hearing_date"
                      ? sortDir === "asc"
                        ? "↑"
                        : "↓"
                      : ""}
                  </button>
                </th>
                <th className="px-4 py-2.5 font-semibold">Document</th>
                <th className="px-4 py-2.5 font-semibold">
                  Compliance Payment
                </th>
                <th className="px-4 py-2.5 font-semibold text-right">
                  Details
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-gray-500"
                  >
                    Loading court cases...
                  </td>
                </tr>
              ) : pageItems.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-gray-500"
                  >
                    No court cases match the selected filters.
                  </td>
                </tr>
              ) : (
                pageItems.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => setSelectedDetail(buildCourtCaseDetail(c))}
                    className="hover:bg-gray-50 cursor-pointer transition-colors align-top"
                  >
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-navy">
                        {c.case_number}
                      </div>
                      <div className="text-xs text-gray-600">
                        {c.court_number}
                      </div>
                      {c.source_label && (
                        <span
                          className={`inline-block mt-0.5 text-[10px] font-medium px-1.5 py-0.5 rounded-sm border ${
                            c.source_channel === "whatsapp_simulator" ||
                            c.source_channel === "whatsapp_live"
                              ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                              : "border-gray-300 bg-gray-100 text-gray-700"
                          }`}
                        >
                          {c.source_label}
                        </span>
                      )}
                      {(c.contempt_number || c.rit_number || c.token) && (
                        <div className="text-[11px] text-gray-500 mt-0.5 space-x-2">
                          {c.contempt_number && (
                            <span>Contempt: {c.contempt_number}</span>
                          )}
                          {c.rit_number && <span>RIT: {c.rit_number}</span>}
                          {c.token && <span>Token: {c.token}</span>}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <StatusBadge tone={getCaseStatusTone(c.status)}>
                        {c.status}
                      </StatusBadge>
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-xs">
                      <div className="font-medium text-gray-800">
                        {c.hearingDateFormattedIST}
                      </div>
                      <div
                        className={
                          !c.isPending
                            ? "text-green-700"
                            : c.isOverdue
                              ? "text-red-700 font-medium"
                              : c.daysLeft <= 3
                                ? "text-amber-700 font-medium"
                                : "text-gray-500"
                        }
                      >
                        {formatDaysLeftLabel(
                          c.daysLeft,
                          !c.isPending ? "Disposed" : undefined
                        )}
                      </div>
                    </td>
                    <td
                      className="px-4 py-2.5 text-xs"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {c.current_document ? (
                        <a
                          href={c.current_document.downloadUrl}
                          className="text-navy hover:underline"
                        >
                          {c.current_document.originalName}
                        </a>
                      ) : (
                        <span className="text-gray-400">-</span>
                      )}
                    </td>
                    <td
                      className="px-4 py-2.5 text-xs space-y-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {c.payment_status === "Not due" ? (
                        <span className="text-gray-400">Not due</span>
                      ) : (
                        <>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge
                              tone={getPaymentStatusTone(c.payment_status)}
                            >
                              {c.payment_status}
                            </StatusBadge>
                            {c.compliance_amount !== null && (
                              <span className="font-semibold text-gray-800">
                                {formatAmountINR(c.compliance_amount)}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {c.payment_status === "Pending" &&
                              c.payment_url && (
                                <Link
                                  href={c.payment_url}
                                  className="bg-navy hover:bg-navyHover text-white px-2.5 py-0.5 rounded-sm font-medium"
                                >
                                  Pay
                                </Link>
                              )}

                            {c.payment_status === "Paid" && (
                              <>
                                <button
                                  type="button"
                                  disabled={sendingCaseId === c.id}
                                  onClick={() => void handleSendReport(c)}
                                  className="bg-navy hover:bg-navyHover text-white px-2.5 py-0.5 rounded-sm font-medium disabled:opacity-60"
                                >
                                  {sendingCaseId === c.id
                                    ? "Sending..."
                                    : "Send"}
                                </button>
                                {c.current_compliance_report && (
                                  <a
                                    href={
                                      c.current_compliance_report.downloadUrl
                                    }
                                    className="text-navy font-medium hover:underline"
                                  >
                                    Report
                                  </a>
                                )}
                              </>
                            )}

                            {c.payment_status === "Sent" && (
                              <>
                                <span className="text-amber-700 font-medium">
                                  Awaiting advocate approval
                                </span>
                                {c.current_compliance_report && (
                                  <a
                                    href={
                                      c.current_compliance_report.downloadUrl
                                    }
                                    className="text-navy font-medium hover:underline"
                                  >
                                    Report
                                  </a>
                                )}
                              </>
                            )}

                            {c.payment_status === "Approved" &&
                              c.current_compliance_report && (
                                <a
                                  href={c.current_compliance_report.downloadUrl}
                                  className="text-navy font-medium hover:underline"
                                >
                                  Download Report
                                </a>
                              )}
                          </div>
                        </>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedDetail(buildCourtCaseDetail(c));
                        }}
                        className="text-xs font-medium text-navy hover:underline"
                      >
                        Inspect &rsaquo;
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <PaginationBar
          page={safePage}
          totalPages={totalPages}
          totalItems={sortedCases.length}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
        />
      </div>

      <DetailHistoryDrawer
        item={selectedDetail}
        asOfParam={asOfParam}
        onClose={() => setSelectedDetail(null)}
      />
    </div>
  );
}
