"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { SECRETARIAT_STAGES } from "@/lib/constants";
import { StatusBadge } from "@/components/StatusBadge";
import {
  DetailHistoryDrawer,
  type DetailDrawerItem,
} from "@/components/DetailHistoryDrawer";
import {
  FilterToolbarCard,
  ModuleSummaryStrip,
  PaginationBar,
} from "./SharedFilterToolbar";
import {
  buildFileDetail,
  formatDaysLeftLabel,
  type DueStatusBucket,
  type SecretaryFileRow,
} from "./types";

const PAGE_SIZE = 15;

interface DeptOption {
  id: string;
  name: string;
  code: string;
}

interface ApiFileRow extends SecretaryFileRow {
  department_id: string;
  days_in_stage: number;
}

type SortField =
  | "due_date"
  | "daysPending"
  | "file_number"
  | "department_name"
  | "current_stage";

export function SecretaryFilesView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const asOfParam = searchParams.get("asOf");
  const search = searchParams.get("search") ?? "";
  const departmentId = searchParams.get("departmentId") ?? "ALL";
  const stage = searchParams.get("stage") ?? "ALL";
  const urgentOnly = searchParams.get("urgent") === "true";
  const overdueParam = searchParams.get("overdue") === "true";
  const dueTodayOnly = searchParams.get("dueToday") === "true";
  const dueBucket =
    (searchParams.get("dueBucket") as DueStatusBucket | "ALL") ||
    (overdueParam ? "overdue" : "ALL");
  const pendingMode =
    searchParams.get("pendingLong") === "true"
      ? "over_limit"
      : searchParams.get("pendingMode") || "ALL";
  const fromDate = searchParams.get("from") ?? "";
  const toDate = searchParams.get("to") ?? "";

  const [files, setFiles] = useState<ApiFileRow[]>([]);
  const [departments, setDepartments] = useState<DeptOption[]>([]);
  const [pendingThreshold, setPendingThreshold] = useState(5);
  const [dueSoonDays, setDueSoonDays] = useState(3);
  const [asOfIST, setAsOfIST] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [sortField, setSortField] = useState<SortField>("due_date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [selectedDetail, setSelectedDetail] =
    useState<DetailDrawerItem | null>(null);

  const updateParams = useCallback(
    (updates: Record<string, string | null>) => {
      const next = new URLSearchParams(searchParams.toString());
      next.delete("overdue"); // normalize into dueBucket
      for (const [k, v] of Object.entries(updates)) {
        if (!v || v === "ALL") next.delete(k);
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

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    const query = asOfParam ? `?asOf=${encodeURIComponent(asOfParam)}` : "";
    Promise.all([
      fetch(`/api/files${query}`, {
        cache: "no-store",
        signal: controller.signal,
      }),
      fetch("/api/departments", {
        cache: "no-store",
        signal: controller.signal,
      }),
    ])
      .then(async ([filesRes, deptRes]) => {
        const [filesJson, deptJson] = await Promise.all([
          filesRes.json(),
          deptRes.json(),
        ]);
        if (!filesRes.ok)
          throw new Error(filesJson.error || "Failed to load files");
        setFiles(
          (filesJson.files ?? []).map((f: ApiFileRow) => ({
            ...f,
            daysPending: f.days_in_stage,
          }))
        );
        setDepartments(deptJson.departments ?? []);
        if (filesJson.filePendingThresholdDays) {
          setPendingThreshold(filesJson.filePendingThresholdDays);
        }
        if (filesJson.dueSoonWindowDays) {
          setDueSoonDays(filesJson.dueSoonWindowDays);
        }
        setAsOfIST(filesJson.asOfIST ?? "");
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Failed to load files");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [asOfParam]);

  const summary = useMemo(() => {
    let atSecretary = 0;
    let urgent = 0;
    let overdue = 0;
    let pendingLong = 0;
    let onTrack = 0;
    for (const f of files) {
      if (f.isAtSecretary || f.current_stage === "Secretary") atSecretary += 1;
      if (f.urgent) urgent += 1;
      if (f.isOverdue) overdue += 1;
      if (f.isPendingTooLong) pendingLong += 1;
      if (f.dueBucket === "on_track") onTrack += 1;
    }
    return { atSecretary, urgent, overdue, pendingLong, onTrack };
  }, [files]);

  const stageCounts = useMemo(() => {
    return SECRETARIAT_STAGES.map((st) => {
      const inStage = files.filter((f) => f.current_stage === st);
      return {
        stage: st,
        count: inStage.length,
        urgentCount: inStage.filter((f) => f.urgent).length,
        delayedCount: inStage.filter((f) => f.isPendingTooLong).length,
      };
    });
  }, [files]);

  const filteredFiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return files.filter((f) => {
      if (departmentId !== "ALL" && f.department_id !== departmentId)
        return false;
      if (stage !== "ALL" && f.current_stage !== stage) return false;
      if (urgentOnly && !f.urgent) return false;
      if (dueTodayOnly && !f.isDueToday) return false;
      if (dueBucket !== "ALL" && f.dueBucket !== dueBucket) return false;
      if (pendingMode === "over_limit" && !f.isPendingTooLong) return false;
      if (pendingMode === "within_limit" && f.isPendingTooLong) return false;
      if (fromDate && f.due_date < fromDate) return false;
      if (toDate && f.due_date > toDate) return false;

      if (
        q &&
        !f.file_number.toLowerCase().includes(q) &&
        !f.subject.toLowerCase().includes(q) &&
        !f.department_name.toLowerCase().includes(q) &&
        !f.remarks.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [
    departmentId,
    dueBucket,
    dueTodayOnly,
    files,
    fromDate,
    pendingMode,
    search,
    stage,
    toDate,
    urgentOnly,
  ]);

  const sortedFiles = useMemo(() => {
    const copy = [...filteredFiles];
    copy.sort((a, b) => {
      let cmp = 0;
      if (sortField === "due_date") cmp = a.due_date.localeCompare(b.due_date);
      else if (sortField === "daysPending")
        cmp = a.daysPending - b.daysPending;
      else if (sortField === "file_number")
        cmp = a.file_number.localeCompare(b.file_number);
      else if (sortField === "department_name")
        cmp = a.department_name.localeCompare(b.department_name);
      else
        cmp =
          SECRETARIAT_STAGES.indexOf(
            a.current_stage as (typeof SECRETARIAT_STAGES)[number]
          ) -
          SECRETARIAT_STAGES.indexOf(
            b.current_stage as (typeof SECRETARIAT_STAGES)[number]
          );
      return sortDir === "asc" ? cmp : -cmp;
    });
    return copy;
  }, [filteredFiles, sortDir, sortField]);

  const totalPages = Math.max(1, Math.ceil(sortedFiles.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = sortedFiles.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  function toggleSort(field: SortField) {
    if (sortField === field) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir(field === "daysPending" ? "desc" : "asc");
    }
  }

  const hasActiveFilters = Boolean(
    search.trim() ||
      departmentId !== "ALL" ||
      stage !== "ALL" ||
      urgentOnly ||
      dueTodayOnly ||
      dueBucket !== "ALL" ||
      pendingMode !== "ALL" ||
      fromDate ||
      toDate
  );

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-gray-900">File Tracking</h2>
        <p className="text-xs text-gray-500">
          Read-only Secretariat file movement across all Finance divisions (
          {asOfIST || "IST"}). Click any file for complete stage movement and
          audit history.
        </p>
      </div>

      {/* Compact Executive File Statistics */}
      <ModuleSummaryStrip
        items={[
          {
            id: "active",
            label: "Active files",
            value: files.length,
            active: !hasActiveFilters,
            onClick: clearFilters,
          },
          {
            id: "atSecretary",
            label: "At Secretary stage",
            value: summary.atSecretary,
            active: stage === "Secretary",
            onClick: () =>
              updateParams({
                stage: stage === "Secretary" ? null : "Secretary",
              }),
          },
          {
            id: "urgent",
            label: "Urgent files",
            value: summary.urgent,
            tone: summary.urgent > 0 ? "red" : "neutral",
            active: urgentOnly,
            onClick: () =>
              updateParams({ urgent: urgentOnly ? null : "true" }),
          },
          {
            id: "overdue",
            label: "Overdue files",
            value: summary.overdue,
            tone: summary.overdue > 0 ? "red" : "neutral",
            active: dueBucket === "overdue",
            onClick: () =>
              updateParams({
                dueBucket: dueBucket === "overdue" ? null : "overdue",
                dueToday: null,
              }),
          },
          {
            id: "pendingLong",
            label: `Pending >${pendingThreshold}d`,
            value: summary.pendingLong,
            tone: summary.pendingLong > 0 ? "amber" : "neutral",
            active: pendingMode === "over_limit",
            onClick: () =>
              updateParams({
                pendingLong: pendingMode === "over_limit" ? null : "true",
                pendingMode: null,
              }),
          },
          {
            id: "onTrack",
            label: "On track",
            value: summary.onTrack,
            tone: "green",
            active: dueBucket === "on_track",
            onClick: () =>
              updateParams({
                dueBucket: dueBucket === "on_track" ? null : "on_track",
                dueToday: null,
              }),
          },
        ]}
      />

      {/* Horizontal 8-Stage Secretariat Workflow Strip */}
      <section
        aria-label="Secretariat 8-stage workflow distribution"
        className="bg-white border border-gray-200 rounded shadow-sm p-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-600">
            Secretariat Workflow Stages (Click to Filter)
          </h3>
          {stage !== "ALL" && (
            <button
              type="button"
              onClick={() => updateParams({ stage: null })}
              className="text-xs font-medium text-navy hover:underline"
            >
              Show all stages
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
          {stageCounts.map((s, idx) => {
            const selected = stage === s.stage;
            return (
              <button
                key={s.stage}
                type="button"
                onClick={() =>
                  updateParams({ stage: selected ? null : s.stage })
                }
                aria-pressed={selected}
                className={`text-left border rounded p-2.5 transition-colors ${
                  selected
                    ? "bg-navy text-white border-navy shadow-sm"
                    : "bg-gray-50/70 text-gray-800 border-gray-200 hover:border-navy hover:bg-white"
                }`}
              >
                <div className="flex items-center justify-between text-[10px] mb-0.5">
                  <span className={selected ? "text-gray-300" : "text-gray-400"}>
                    Stage {idx + 1}
                  </span>
                </div>
                <p className="text-xs font-medium leading-tight min-h-[2rem]">
                  {s.stage}
                </p>
                <p className="text-lg font-semibold tabular-nums mt-1">
                  {s.count}
                </p>
                <p
                  className={`text-[11px] mt-0.5 truncate ${
                    selected ? "text-gray-200" : "text-gray-500"
                  }`}
                >
                  {s.urgentCount > 0 ? `${s.urgentCount} urgent` : ""}
                  {s.urgentCount > 0 && s.delayedCount > 0 ? " · " : ""}
                  {s.delayedCount > 0 ? `${s.delayedCount} delayed` : ""}
                  {s.urgentCount === 0 && s.delayedCount === 0 ? "None flagged" : ""}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Quick Filters + Detailed Filter Toolbar */}
      <FilterToolbarCard
        resultCount={sortedFiles.length}
        totalCount={files.length}
        hasActiveFilters={hasActiveFilters}
        onClear={clearFilters}
      >
        {/* Quick filter buttons */}
        <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-gray-100">
          <span className="text-xs text-gray-500 mr-1">Quick filters:</span>
          <button
            type="button"
            onClick={clearFilters}
            className={`px-2.5 py-1 text-xs rounded border ${
              !hasActiveFilters
                ? "bg-navy text-white border-navy font-medium"
                : "bg-gray-50 text-gray-700 border-gray-200 hover:border-gray-300"
            }`}
          >
            All active files
          </button>
          <button
            type="button"
            onClick={() =>
              updateParams({
                stage: stage === "Secretary" ? null : "Secretary",
              })
            }
            className={`px-2.5 py-1 text-xs rounded border ${
              stage === "Secretary"
                ? "bg-navy text-white border-navy font-medium"
                : "bg-gray-50 text-gray-700 border-gray-200 hover:border-gray-300"
            }`}
          >
            At Secretary ({summary.atSecretary})
          </button>
          <button
            type="button"
            onClick={() => updateParams({ urgent: urgentOnly ? null : "true" })}
            className={`px-2.5 py-1 text-xs rounded border ${
              urgentOnly
                ? "bg-red-700 text-white border-red-700 font-medium"
                : "bg-gray-50 text-gray-700 border-gray-200 hover:border-gray-300"
            }`}
          >
            Urgent files ({summary.urgent})
          </button>
          <button
            type="button"
            onClick={() =>
              updateParams({
                dueBucket: dueBucket === "overdue" ? null : "overdue",
                dueToday: null,
              })
            }
            className={`px-2.5 py-1 text-xs rounded border ${
              dueBucket === "overdue"
                ? "bg-red-700 text-white border-red-700 font-medium"
                : "bg-gray-50 text-gray-700 border-gray-200 hover:border-gray-300"
            }`}
          >
            Overdue files ({summary.overdue})
          </button>
          <button
            type="button"
            onClick={() =>
              updateParams({
                pendingLong: pendingMode === "over_limit" ? null : "true",
                pendingMode: null,
              })
            }
            className={`px-2.5 py-1 text-xs rounded border ${
              pendingMode === "over_limit"
                ? "bg-amber-700 text-white border-amber-700 font-medium"
                : "bg-gray-50 text-gray-700 border-gray-200 hover:border-gray-300"
            }`}
          >
            Pending too long ({summary.pendingLong})
          </button>
        </div>

        {/* Granular controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <input
            type="search"
            aria-label="Search by file number or subject"
            placeholder="Search file number or subject..."
            value={search}
            onChange={(e) => updateParams({ search: e.target.value })}
            className="lg:col-span-2 border border-gray-300 rounded px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
          />

          <select
            aria-label="Filter by department"
            value={departmentId}
            onChange={(e) => updateParams({ departmentId: e.target.value })}
            className="border border-gray-300 rounded px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
          >
            <option value="ALL">All departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Secretariat stage"
            value={stage}
            onChange={(e) => updateParams({ stage: e.target.value })}
            className="border border-gray-300 rounded px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
          >
            <option value="ALL">All stages</option>
            {SECRETARIAT_STAGES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by due status"
            value={dueTodayOnly ? "due_today" : dueBucket}
            onChange={(e) => {
              const val = e.target.value;
              if (val === "due_today") {
                updateParams({ dueToday: "true", dueBucket: null });
              } else {
                updateParams({ dueToday: null, dueBucket: val });
              }
            }}
            className="border border-gray-300 rounded px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
          >
            <option value="ALL">All due statuses</option>
            <option value="overdue">Overdue</option>
            <option value="due_today">Due today</option>
            <option value="due_soon">Due within {dueSoonDays} days</option>
            <option value="on_track">On track</option>
          </select>

          <select
            aria-label="Filter by pending duration"
            value={pendingMode}
            onChange={(e) =>
              updateParams({
                pendingMode: e.target.value,
                pendingLong: null,
              })
            }
            className="border border-gray-300 rounded px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
          >
            <option value="ALL">Any stage duration</option>
            <option value="over_limit">
              Pending &gt;{pendingThreshold} days
            </option>
            <option value="within_limit">
              Pending &le;{pendingThreshold} days
            </option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-gray-500">Due date range:</span>
          <label className="text-gray-500 flex items-center gap-1">
            From
            <input
              type="date"
              value={fromDate}
              onChange={(e) => updateParams({ from: e.target.value })}
              className="border border-gray-300 rounded px-2 py-1 text-xs text-gray-800 bg-white"
            />
          </label>
          <label className="text-gray-500 flex items-center gap-1">
            To
            <input
              type="date"
              value={toDate}
              onChange={(e) => updateParams({ to: e.target.value })}
              className="border border-gray-300 rounded px-2 py-1 text-xs text-gray-800 bg-white"
            />
          </label>
        </div>
      </FilterToolbarCard>

      {error && (
        <div className="bg-white border border-red-200 rounded p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Read-Only File Table */}
      <div className="bg-white border border-gray-200 rounded shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-xs text-gray-600">
                <th className="px-4 py-2.5 font-semibold">
                  <button
                    type="button"
                    onClick={() => toggleSort("file_number")}
                    className="hover:text-navy"
                  >
                    File Number{" "}
                    {sortField === "file_number"
                      ? sortDir === "asc"
                        ? "↑"
                        : "↓"
                      : ""}
                  </button>
                </th>
                <th className="px-4 py-2.5 font-semibold">Subject</th>
                <th className="px-4 py-2.5 font-semibold">
                  <button
                    type="button"
                    onClick={() => toggleSort("department_name")}
                    className="hover:text-navy"
                  >
                    Department{" "}
                    {sortField === "department_name"
                      ? sortDir === "asc"
                        ? "↑"
                        : "↓"
                      : ""}
                  </button>
                </th>
                <th className="px-4 py-2.5 font-semibold">
                  <button
                    type="button"
                    onClick={() => toggleSort("current_stage")}
                    className="hover:text-navy"
                  >
                    Stage{" "}
                    {sortField === "current_stage"
                      ? sortDir === "asc"
                        ? "↑"
                        : "↓"
                      : ""}
                  </button>
                </th>
                <th className="px-4 py-2.5 font-semibold">
                  <button
                    type="button"
                    onClick={() => toggleSort("daysPending")}
                    className="hover:text-navy"
                  >
                    Days at Stage{" "}
                    {sortField === "daysPending"
                      ? sortDir === "asc"
                        ? "↑"
                        : "↓"
                      : ""}
                  </button>
                </th>
                <th className="px-4 py-2.5 font-semibold">
                  <button
                    type="button"
                    onClick={() => toggleSort("due_date")}
                    className="hover:text-navy"
                  >
                    Due Date (IST){" "}
                    {sortField === "due_date"
                      ? sortDir === "asc"
                        ? "↑"
                        : "↓"
                      : ""}
                  </button>
                </th>
                <th className="px-4 py-2.5 font-semibold">Indicators</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-gray-500">
                    Loading files...
                  </td>
                </tr>
              ) : pageItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-gray-500">
                    No files match the selected filters.
                  </td>
                </tr>
              ) : (
                pageItems.map((f) => (
                  <tr
                    key={f.id}
                    onClick={() => setSelectedDetail(buildFileDetail(f))}
                    className="hover:bg-gray-50 cursor-pointer transition-colors"
                  >
                    <td className="px-4 py-2.5 font-medium text-navy whitespace-nowrap">
                      {f.file_number}
                    </td>
                    <td className="px-4 py-2.5 text-gray-800 max-w-md">
                      <div className="font-medium text-gray-900">
                        {f.subject}
                      </div>
                      {f.remarks && (
                        <div className="text-xs text-gray-500 truncate mt-0.5">
                          {f.remarks}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-xs text-gray-600">
                      {f.department_name}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-xs font-medium text-gray-800">
                      {f.current_stage}
                    </td>
                    <td
                      className={`px-4 py-2.5 whitespace-nowrap text-xs tabular-nums ${
                        f.isPendingTooLong
                          ? "text-amber-700 font-semibold"
                          : "text-gray-700"
                      }`}
                    >
                      {f.daysPending}d
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-xs">
                      <div className="font-medium text-gray-800">
                        {f.dueDateFormattedIST}
                      </div>
                      <div
                        className={
                          f.isOverdue
                            ? "text-red-700 font-medium"
                            : f.dueBucket === "due_soon"
                              ? "text-amber-700 font-medium"
                              : "text-gray-500"
                        }
                      >
                        {formatDaysLeftLabel(f.daysLeft)}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <div className="flex flex-wrap gap-1">
                        {f.urgent && <StatusBadge tone="red">Urgent</StatusBadge>}
                        {f.isOverdue && (
                          <StatusBadge tone="red">Overdue</StatusBadge>
                        )}
                        {f.isPendingTooLong && (
                          <StatusBadge tone="amber">Pending long</StatusBadge>
                        )}
                        {!f.urgent && !f.isOverdue && !f.isPendingTooLong && (
                          <StatusBadge tone="neutral">Normal</StatusBadge>
                        )}
                      </div>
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
          totalItems={sortedFiles.length}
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
