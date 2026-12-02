"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { MEETING_PRIORITIES, MEETING_STATUSES } from "@/lib/constants";
import { addDaysToISTDateString, formatTime12hIST } from "@/lib/datetime";
import {
  StatusBadge,
  getMeetingStatusTone,
  getPriorityTone,
} from "@/components/StatusBadge";
import {
  DetailHistoryDrawer,
  type DetailDrawerItem,
} from "@/components/DetailHistoryDrawer";
import { FilterToolbarCard, ModuleSummaryStrip } from "./SharedFilterToolbar";
import { buildMeetingDetail, type SecretaryMeetingRow } from "./types";

type RangeOption = "today" | "tomorrow" | "week" | "upcoming" | "all" | "custom";

export function SecretaryMeetingsView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const asOfParam = searchParams.get("asOf");
  const viewMode =
    searchParams.get("view") === "calendar" ? "calendar" : "list";
  const range = (searchParams.get("range") as RangeOption) || "all";
  const priority = searchParams.get("priority") ?? "ALL";
  // By default hide Cancelled meetings unless explicitly selected
  const status = searchParams.get("status") ?? "NON_CANCELLED";
  const timeBucket = searchParams.get("timeBucket") ?? "";
  const fromDate = searchParams.get("from") ?? "";
  const toDate = searchParams.get("to") ?? "";
  const search = searchParams.get("search") ?? "";

  const [meetings, setMeetings] = useState<SecretaryMeetingRow[]>([]);
  const [todayIST, setTodayIST] = useState("");
  const [asOfIST, setAsOfIST] = useState("");
  const [weekBounds, setWeekBounds] = useState<{
    startDateStr: string;
    endDateStr: string;
  } | null>(null);
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] =
    useState<DetailDrawerItem | null>(null);

  const updateParams = useCallback(
    (updates: Record<string, string | null>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(updates)) {
        if (!v || v === "ALL" || (k === "status" && v === "NON_CANCELLED")) {
          next.delete(k);
        } else {
          next.set(k, v);
        }
      }
      if (asOfParam) next.set("asOf", asOfParam);
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [asOfParam, pathname, router, searchParams]
  );

  const clearFilters = useCallback(() => {
    const next = new URLSearchParams();
    if (asOfParam) next.set("asOf", asOfParam);
    if (viewMode === "calendar") next.set("view", "calendar");
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [asOfParam, pathname, router, viewMode]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    const params = new URLSearchParams({ range: "all" });
    if (asOfParam) params.set("asOf", asOfParam);

    fetch(`/api/meetings?${params.toString()}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Failed to load meetings");
        setMeetings(json.meetings ?? []);
        if (json.todayIST) {
          setTodayIST(json.todayIST);
          const [y, m] = String(json.todayIST).split("-").map(Number);
          if (y && m) setCalendarMonth({ year: y, month: m });
        }
        setAsOfIST(json.asOfIST ?? "");
        setWeekBounds(json.weekBounds ?? null);
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === "AbortError") return;
        setError(
          err instanceof Error ? err.message : "Failed to load meetings"
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [asOfParam]);

  const summary = useMemo(() => {
    let todayTotal = 0;
    let remainingToday = 0;
    let completedToday = 0;
    let upcoming = 0;
    let cancelled = 0;

    for (const m of meetings) {
      if (m.status === "Cancelled") {
        cancelled += 1;
        continue;
      }
      if (m.isToday) {
        todayTotal += 1;
        if (m.status === "Completed") completedToday += 1;
        else if (m.status === "Scheduled") remainingToday += 1;
      }
      if (m.isFutureScheduled) upcoming += 1;
    }
    return { todayTotal, remainingToday, completedToday, upcoming, cancelled };
  }, [meetings]);

  const filteredMeetings = useMemo(() => {
    const q = search.trim().toLowerCase();
    const tomorrowStr = todayIST ? addDaysToISTDateString(todayIST, 1) : "";

    return meetings.filter((m) => {
      if (status === "NON_CANCELLED" && m.status === "Cancelled") return false;
      if (
        status !== "NON_CANCELLED" &&
        status !== "ALL_STATUS" &&
        m.status !== status
      ) {
        return false;
      }
      if (priority !== "ALL" && m.priority !== priority) return false;
      if (timeBucket && m.todayBucket !== timeBucket) return false;

      if (viewMode === "list" && todayIST) {
        if (range === "today" && m.date !== todayIST) return false;
        if (range === "tomorrow" && m.date !== tomorrowStr) return false;
        if (
          range === "week" &&
          weekBounds &&
          (m.date < weekBounds.startDateStr || m.date > weekBounds.endDateStr)
        ) {
          return false;
        }
        if (range === "upcoming" && !m.isFutureScheduled) return false;
        if (range === "custom") {
          if (fromDate && m.date < fromDate) return false;
          if (toDate && m.date > toDate) return false;
        }
      }

      if (fromDate && range !== "custom" && m.date < fromDate) return false;
      if (toDate && range !== "custom" && m.date > toDate) return false;

      if (
        q &&
        !m.title.toLowerCase().includes(q) &&
        !m.location.toLowerCase().includes(q) &&
        !m.attendees.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [
    fromDate,
    meetings,
    priority,
    range,
    search,
    status,
    timeBucket,
    toDate,
    todayIST,
    viewMode,
    weekBounds,
  ]);

  // Calendar grid (reusing IST monthly layout pattern from MeetingsDashboardClient, read-only)
  const calendarDays = useMemo(() => {
    const { year, month } = calendarMonth;
    const first = new Date(
      `${year}-${String(month).padStart(2, "0")}-01T00:00:00+05:30`
    );
    const weekday = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Kolkata",
      weekday: "short",
    }).format(first);
    const offset: Record<string, number> = {
      Sun: 0,
      Mon: 1,
      Tue: 2,
      Wed: 3,
      Thu: 4,
      Fri: 5,
      Sat: 6,
    };
    const blanks = offset[weekday] ?? 0;
    const daysInMonth = new Date(year, month, 0).getDate();

    const cells: Array<{ dateStr: string | null; dayNum: number | null }> = [];
    for (let i = 0; i < blanks; i++) cells.push({ dateStr: null, dayNum: null });
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        dateStr: `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
        dayNum: d,
      });
    }
    while (cells.length % 7 !== 0) cells.push({ dateStr: null, dayNum: null });
    return cells;
  }, [calendarMonth]);

  const meetingsByDate = useMemo(() => {
    const map = new Map<string, SecretaryMeetingRow[]>();
    for (const m of filteredMeetings) {
      const list = map.get(m.date) ?? [];
      list.push(m);
      map.set(m.date, list);
    }
    return map;
  }, [filteredMeetings]);

  const monthLabel = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    month: "long",
    year: "numeric",
  }).format(
    new Date(
      `${calendarMonth.year}-${String(calendarMonth.month).padStart(2, "0")}-01T00:00:00+05:30`
    )
  );

  function shiftMonth(delta: number) {
    setCalendarMonth((prev) => {
      let m = prev.month + delta;
      let y = prev.year;
      if (m < 1) {
        m = 12;
        y -= 1;
      } else if (m > 12) {
        m = 1;
        y += 1;
      }
      return { year: y, month: m };
    });
  }

  const hasActiveFilters = Boolean(
    range !== "all" ||
      priority !== "ALL" ||
      status !== "NON_CANCELLED" ||
      timeBucket ||
      fromDate ||
      toDate ||
      search.trim()
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Meetings</h2>
          <p className="text-xs text-gray-500">
            Read-only executive schedule ({asOfIST || "IST"}). Cancelled
            meetings are hidden unless selected.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 bg-white border border-gray-200 rounded p-0.5 shadow-sm">
          <button
            type="button"
            onClick={() => updateParams({ view: null })}
            className={`px-3 py-1 text-xs font-medium rounded ${
              viewMode === "list"
                ? "bg-navy text-white"
                : "text-gray-700 hover:bg-gray-100"
            }`}
          >
            List
          </button>
          <button
            type="button"
            onClick={() => updateParams({ view: "calendar" })}
            className={`px-3 py-1 text-xs font-medium rounded ${
              viewMode === "calendar"
                ? "bg-navy text-white"
                : "text-gray-700 hover:bg-gray-100"
            }`}
          >
            Calendar
          </button>
        </div>
      </div>

      {/* Compact Summary Strip */}
      <ModuleSummaryStrip
        items={[
          {
            id: "today",
            label: "Today (non-cancelled)",
            value: summary.todayTotal,
            active:
              range === "today" &&
              status === "NON_CANCELLED" &&
              !timeBucket,
            onClick: () =>
              updateParams({
                range: "today",
                status: "NON_CANCELLED",
                timeBucket: null,
                from: null,
                to: null,
              }),
          },
          {
            id: "remaining",
            label: "Remaining today",
            value: summary.remainingToday,
            tone: summary.remainingToday > 0 ? "amber" : "neutral",
            active: range === "today" && status === "Scheduled" && !timeBucket,
            onClick: () =>
              updateParams({
                range: "today",
                status: "Scheduled",
                timeBucket: null,
                from: null,
                to: null,
              }),
          },
          {
            id: "completed",
            label: "Completed today",
            value: summary.completedToday,
            tone: "green",
            active: range === "today" && status === "Completed",
            onClick: () =>
              updateParams({
                range: "today",
                status: "Completed",
                timeBucket: null,
                from: null,
                to: null,
              }),
          },
          {
            id: "upcoming",
            label: "All upcoming",
            value: summary.upcoming,
            active: range === "upcoming" && status === "Scheduled",
            onClick: () =>
              updateParams({
                range: "upcoming",
                status: "Scheduled",
                timeBucket: null,
                from: null,
                to: null,
              }),
          },
          {
            id: "cancelled",
            label: "Cancelled",
            value: summary.cancelled,
            tone: summary.cancelled > 0 ? "red" : "neutral",
            active: status === "Cancelled",
            onClick: () =>
              updateParams({
                range: "all",
                status: "Cancelled",
                timeBucket: null,
                from: null,
                to: null,
              }),
          },
          {
            id: "all",
            label: "All active (excl. cancelled)",
            value: meetings.length - summary.cancelled,
            active: !hasActiveFilters,
            onClick: clearFilters,
          },
        ]}
      />

      {/* Filter Toolbar */}
      <FilterToolbarCard
        resultCount={filteredMeetings.length}
        totalCount={meetings.length}
        hasActiveFilters={hasActiveFilters}
        onClear={clearFilters}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <input
            type="search"
            aria-label="Search by title, location, or attendees"
            placeholder="Search title, location, or attendees..."
            value={search}
            onChange={(e) => updateParams({ search: e.target.value })}
            className="lg:col-span-2 border border-gray-300 rounded px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
          />

          <select
            aria-label="Filter by priority"
            value={priority}
            onChange={(e) => updateParams({ priority: e.target.value })}
            className="border border-gray-300 rounded px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
          >
            <option value="ALL">All priorities</option>
            {MEETING_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p} priority
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by meeting status"
            value={status}
            onChange={(e) =>
              updateParams({ status: e.target.value, timeBucket: null })
            }
            className="border border-gray-300 rounded px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
          >
            <option value="NON_CANCELLED">Active (excl. Cancelled)</option>
            <option value="ALL_STATUS">All statuses (incl. Cancelled)</option>
            {MEETING_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          {timeBucket && (
            <div className="flex items-center justify-between gap-2 border border-amber-200 bg-amber-50 rounded px-2.5 py-1 text-xs text-amber-800">
              <span className="truncate">
                {timeBucket === "upcoming"
                  ? "Upcoming today"
                  : "Time passed (unmarked)"}
              </span>
              <button
                type="button"
                onClick={() => updateParams({ timeBucket: null })}
                className="font-semibold hover:underline"
              >
                &times;
              </button>
            </div>
          )}
        </div>

        {viewMode === "list" && (
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-gray-500 mr-1">Schedule:</span>
              {(
                [
                  { id: "today", label: "Today" },
                  { id: "tomorrow", label: "Tomorrow" },
                  { id: "week", label: "This Week" },
                  { id: "upcoming", label: "Upcoming" },
                  { id: "all", label: "All" },
                ] as const
              ).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() =>
                    updateParams({
                      range: r.id === "all" ? null : r.id,
                      from: null,
                      to: null,
                      timeBucket: null,
                    })
                  }
                  className={`px-2.5 py-1 text-xs rounded border ${
                    range === r.id
                      ? "bg-navy text-white border-navy font-medium"
                      : "bg-gray-50 text-gray-700 border-gray-200 hover:border-gray-300"
                  }`}
                >
                  {r.label}
                </button>
              ))}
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
                      range: "custom",
                      timeBucket: null,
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
                      range: "custom",
                      timeBucket: null,
                    })
                  }
                  className="border border-gray-300 rounded px-2 py-1 text-xs text-gray-800 bg-white"
                />
              </label>
            </div>
          </div>
        )}
      </FilterToolbarCard>

      {error && (
        <div className="bg-white border border-red-200 rounded p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* List View */}
      {viewMode === "list" ? (
        <div className="bg-white border border-gray-200 rounded shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200 text-xs text-gray-600">
                  <th className="px-4 py-2.5 font-semibold">Date / Time (IST)</th>
                  <th className="px-4 py-2.5 font-semibold">Meeting &amp; Notes</th>
                  <th className="px-4 py-2.5 font-semibold">Location &amp; Attendees</th>
                  <th className="px-4 py-2.5 font-semibold">Priority</th>
                  <th className="px-4 py-2.5 font-semibold">Status</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-gray-500">
                      Loading meetings...
                    </td>
                  </tr>
                ) : filteredMeetings.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-gray-500">
                      No meetings match the selected filters.
                    </td>
                  </tr>
                ) : (
                  filteredMeetings.map((m) => {
                    const highlightToday = m.isRemainingToday;
                    return (
                      <tr
                        key={m.id}
                        onClick={() => setSelectedDetail(buildMeetingDetail(m))}
                        className={`hover:bg-gray-50 cursor-pointer transition-colors ${
                          highlightToday
                            ? "bg-blue-50/25 border-l-2 border-l-navy"
                            : ""
                        }`}
                      >
                        <td className="px-4 py-2.5 whitespace-nowrap text-xs align-top">
                          <div className="font-semibold text-gray-900">
                            {m.date}
                            {m.isToday && (
                              <span className="ml-1.5 text-navy font-semibold">
                                (Today)
                              </span>
                            )}
                          </div>
                          <div className="text-gray-600 mt-0.5">
                            {formatTime12hIST(m.time)}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 align-top">
                          <div className="font-medium text-navy">{m.title}</div>
                          {m.notes && (
                            <p className="text-xs text-gray-500 mt-0.5 line-clamp-2">
                              {m.notes}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-xs align-top">
                          <div className="text-gray-800">{m.location}</div>
                          <div className="text-gray-500 mt-0.5 line-clamp-1">
                            {m.attendees}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap align-top">
                          <StatusBadge tone={getPriorityTone(m.priority)}>
                            {m.priority}
                          </StatusBadge>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap align-top">
                          <div className="flex flex-col items-start gap-1">
                            <StatusBadge tone={getMeetingStatusTone(m.status)}>
                              {m.status}
                            </StatusBadge>
                            {m.todayBucket === "time_passed_unmarked" && (
                              <span className="text-[11px] text-amber-700">
                                Time passed
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap align-top">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedDetail(buildMeetingDetail(m));
                            }}
                            className="text-xs font-medium text-navy hover:underline"
                          >
                            Inspect &rsaquo;
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Read-Only Calendar View */
        <div className="bg-white border border-gray-200 rounded shadow-sm overflow-hidden">
          <div className="px-4 py-2.5 border-b border-gray-200 bg-gray-50 flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="border border-gray-300 bg-white hover:bg-gray-50 px-2.5 py-1 rounded"
            >
              &larr; Prev
            </button>
            <span className="font-semibold text-sm text-gray-900">
              {monthLabel}
            </span>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="border border-gray-300 bg-white hover:bg-gray-50 px-2.5 py-1 rounded"
            >
              Next &rarr;
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse table-fixed min-w-[680px]">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200 text-xs text-gray-600">
                  {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                    <th
                      key={d}
                      className="border-r last:border-r-0 border-gray-200 py-2 text-center font-semibold"
                    >
                      {d}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Array.from(
                  { length: calendarDays.length / 7 },
                  (_, weekIdx) => (
                    <tr key={weekIdx} className="border-b border-gray-200">
                      {calendarDays
                        .slice(weekIdx * 7, weekIdx * 7 + 7)
                        .map((cell, dayIdx) => {
                          const list = cell.dateStr
                            ? (meetingsByDate.get(cell.dateStr) ?? [])
                            : [];
                          const isToday = cell.dateStr === todayIST;
                          return (
                            <td
                              key={dayIdx}
                              className={`border-r last:border-r-0 border-gray-200 p-1.5 align-top h-28 ${
                                !cell.dateStr
                                  ? "bg-gray-50/70"
                                  : isToday
                                    ? "bg-blue-50/40"
                                    : "bg-white"
                              }`}
                            >
                              {cell.dateStr && (
                                <>
                                  <div className="text-xs mb-1">
                                    <span
                                      className={
                                        isToday
                                          ? "font-semibold text-navy underline"
                                          : "text-gray-600"
                                      }
                                    >
                                      {cell.dayNum}
                                      {isToday ? " (Today)" : ""}
                                    </span>
                                  </div>
                                  <ul className="space-y-1">
                                    {list.map((m) => (
                                      <li key={m.id}>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setSelectedDetail(
                                              buildMeetingDetail(m)
                                            )
                                          }
                                          className={`w-full text-left text-xs border px-1.5 py-0.5 rounded truncate hover:border-navy ${
                                            m.status === "Cancelled"
                                              ? "line-through text-gray-400 border-gray-200 bg-gray-50"
                                              : m.status === "Completed"
                                                ? "text-green-800 border-green-200 bg-green-50/50"
                                                : "text-gray-800 border-gray-200 bg-white"
                                          }`}
                                        >
                                          {m.time} {m.title}
                                        </button>
                                      </li>
                                    ))}
                                  </ul>
                                </>
                              )}
                            </td>
                          );
                        })}
                    </tr>
                  )
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <DetailHistoryDrawer
        item={selectedDetail}
        asOfParam={asOfParam}
        onClose={() => setSelectedDetail(null)}
      />
    </div>
  );
}
