"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { WORK_ITEM_STATUSES } from "@/lib/constants";
import { StatusBadge, getWorkStatusTone } from "@/components/StatusBadge";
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
  buildWorkItemDetail,
  formatDaysLeftLabel,
  type DueStatusBucket,
  type SecretaryWorkItemRow,
} from "./types";

const PAGE_SIZE = 15;

type ScopeOption = "open" | "completed" | "all";
type SortField = "due_date" | "title" | "department_name" | "owner" | "status";

interface DeptOption {
  id: string;
  name: string;
  code: string;
}

interface ApiWorkItemRow extends SecretaryWorkItemRow {
  department_id: string;
}

export function SecretaryWorkItemsView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const asOfParam = searchParams.get("asOf");
  // Default to Open items so Completed records do not clutter the active work list
  const scope = (searchParams.get("scope") as ScopeOption) || "open";
  const departmentId = searchParams.get("departmentId") ?? "ALL";
  const owner = searchParams.get("owner") ?? "ALL";
  const status = searchParams.get("status") ?? "ALL";
  const overdueParam = searchParams.get("overdue") === "true";
  const dueTodayOnly = searchParams.get("dueToday") === "true";
  const dueBucket =
    (searchParams.get("dueBucket") as DueStatusBucket | "ALL") ||
    (overdueParam ? "overdue" : "ALL");
  const fromDate = searchParams.get("from") ?? "";
  const toDate = searchParams.get("to") ?? "";
  const search = searchParams.get("search") ?? "";

  const [workItems, setWorkItems] = useState<ApiWorkItemRow[]>([]);
  const [departments, setDepartments] = useState<DeptOption[]>([]);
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
      next.delete("overdue");
      for (const [k, v] of Object.entries(updates)) {
        if (!v || v === "ALL" || (k === "scope" && v === "open")) {
          next.delete(k);
        } else {
          next.set(k, v);
        }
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
      fetch(`/api/work-items${query}`, {
        cache: "no-store",
        signal: controller.signal,
      }),
      fetch("/api/departments", {
        cache: "no-store",
        signal: controller.signal,
      }),
    ])
      .then(async ([workRes, deptRes]) => {
        const [workJson, deptJson] = await Promise.all([
          workRes.json(),
          deptRes.json(),
        ]);
        if (!workRes.ok)
          throw new Error(workJson.error || "Failed to load work items");
        setWorkItems(workJson.workItems ?? []);
        setDepartments(deptJson.departments ?? []);
        if (workJson.dueSoonWindowDays) {
          setDueSoonDays(workJson.dueSoonWindowDays);
        }
        setAsOfIST(workJson.asOfIST ?? "");
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === "AbortError") return;
        setError(
          err instanceof Error ? err.message : "Failed to load work items"
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [asOfParam]);

  const ownerOptions = useMemo(() => {
    const unique = Array.from(new Set(workItems.map((w) => w.owner)));
    return unique.sort((a, b) => a.localeCompare(b));
  }, [workItems]);

  const summary = useMemo(() => {
    let open = 0;
    let dueToday = 0;
    let overdue = 0;
    let pendingApproval = 0;
    let inProgress = 0;
    let completed = 0;

    for (const w of workItems) {
      if (w.status === "Completed") {
        completed += 1;
        continue;
      }
      open += 1;
      if (w.isDueToday) dueToday += 1;
      if (w.isOverdue) overdue += 1;
      if (w.status === "Pending Approval") pendingApproval += 1;
      if (w.status === "In Progress") inProgress += 1;
    }
    return { open, dueToday, overdue, pendingApproval, inProgress, completed };
  }, [workItems]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workItems.filter((w) => {
      const isCompleted = w.status === "Completed";
      if (scope === "open" && isCompleted) return false;
      if (scope === "completed" && !isCompleted) return false;
      if (departmentId !== "ALL" && w.department_id !== departmentId)
        return false;
      if (owner !== "ALL" && w.owner !== owner) return false;
      if (status !== "ALL" && w.status !== status) return false;
      if (dueTodayOnly && !w.isDueToday) return false;
      if (dueBucket !== "ALL" && w.dueBucket !== dueBucket) return false;
      if (fromDate && w.due_date < fromDate) return false;
      if (toDate && w.due_date > toDate) return false;

      if (
        q &&
        !w.title.toLowerCase().includes(q) &&
        !w.owner.toLowerCase().includes(q) &&
        !w.department_name.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [
    departmentId,
    dueBucket,
    dueTodayOnly,
    fromDate,
    owner,
    scope,
    search,
    status,
    toDate,
    workItems,
  ]);

  const sortedItems = useMemo(() => {
    const copy = [...filteredItems];
    copy.sort((a, b) => {
      let cmp = 0;
      if (sortField === "due_date") cmp = a.due_date.localeCompare(b.due_date);
      else if (sortField === "title") cmp = a.title.localeCompare(b.title);
      else if (sortField === "department_name")
        cmp = a.department_name.localeCompare(b.department_name);
      else if (sortField === "owner") cmp = a.owner.localeCompare(b.owner);
      else cmp = a.status.localeCompare(b.status);
      return sortDir === "asc" ? cmp : -cmp;
    });
    return copy;
  }, [filteredItems, sortDir, sortField]);

  const totalPages = Math.max(1, Math.ceil(sortedItems.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = sortedItems.slice(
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
    scope !== "open" ||
      departmentId !== "ALL" ||
      owner !== "ALL" ||
      status !== "ALL" ||
      dueTodayOnly ||
      dueBucket !== "ALL" ||
      fromDate ||
      toDate ||
      search.trim()
  );

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-gray-900">Work Items</h2>
        <p className="text-xs text-gray-500">
          Read-only departmental tasks ({asOfIST || "IST"}). Defaults to open
          work items; switch scope to inspect completed tasks.
        </p>
      </div>

      {/* Compact Summary Strip */}
      <ModuleSummaryStrip
        items={[
          {
            id: "open",
            label: "Open items",
            value: summary.open,
            active: !hasActiveFilters,
            onClick: clearFilters,
          },
          {
            id: "dueToday",
            label: "Due today",
            value: summary.dueToday,
            tone: summary.dueToday > 0 ? "amber" : "neutral",
            active: dueTodayOnly,
            onClick: () =>
              updateParams({
                scope: "open",
                dueToday: dueTodayOnly ? null : "true",
                dueBucket: null,
              }),
          },
          {
            id: "overdue",
            label: "Overdue",
            value: summary.overdue,
            tone: summary.overdue > 0 ? "red" : "neutral",
            active: dueBucket === "overdue",
            onClick: () =>
              updateParams({
                scope: "open",
                dueBucket: dueBucket === "overdue" ? null : "overdue",
                dueToday: null,
              }),
          },
          {
            id: "approval",
            label: "Pending approval",
            value: summary.pendingApproval,
            tone: summary.pendingApproval > 0 ? "amber" : "neutral",
            active: status === "Pending Approval",
            onClick: () =>
              updateParams({
                scope: "open",
                status:
                  status === "Pending Approval" ? null : "Pending Approval",
              }),
          },
          {
            id: "inProgress",
            label: "In progress",
            value: summary.inProgress,
            active: status === "In Progress",
            onClick: () =>
              updateParams({
                scope: "open",
                status: status === "In Progress" ? null : "In Progress",
              }),
          },
          {
            id: "completed",
            label: "Completed",
            value: summary.completed,
            tone: "green",
            active: scope === "completed",
            onClick: () =>
              updateParams({
                scope: "completed",
                status: null,
                dueBucket: null,
                dueToday: null,
              }),
          },
        ]}
      />

      {/* Filter Toolbar */}
      <FilterToolbarCard
        resultCount={sortedItems.length}
        totalCount={workItems.length}
        hasActiveFilters={hasActiveFilters}
        onClear={clearFilters}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <input
            type="search"
            aria-label="Search work items"
            placeholder="Search task, officer, or dept..."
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
            aria-label="Filter by responsible officer"
            value={owner}
            onChange={(e) => updateParams({ owner: e.target.value })}
            className="border border-gray-300 rounded px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
          >
            <option value="ALL">All officers</option>
            {ownerOptions.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={status}
            onChange={(e) => {
              const nextStatus = e.target.value;
              updateParams({
                status: nextStatus,
                scope:
                  nextStatus === "Completed"
                    ? "completed"
                    : scope === "completed"
                      ? "all"
                      : scope,
              });
            }}
            className="border border-gray-300 rounded px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
          >
            <option value="ALL">All statuses</option>
            {WORK_ITEM_STATUSES.map((st) => (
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
                updateParams({
                  scope: "open",
                  dueToday: "true",
                  dueBucket: null,
                });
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
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-gray-500 mr-1">Scope:</span>
            {(
              [
                { id: "open", label: "Open items" },
                { id: "completed", label: "Completed" },
                { id: "all", label: "All items" },
              ] as const
            ).map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() =>
                  updateParams({
                    scope: sc.id,
                    status: sc.id === "completed" ? null : status,
                    dueBucket: sc.id === "completed" ? null : dueBucket,
                    dueToday: sc.id === "completed" ? null : dueTodayOnly ? "true" : null,
                  })
                }
                className={`px-2.5 py-1 text-xs rounded border ${
                  scope === sc.id
                    ? "bg-navy text-white border-navy font-medium"
                    : "bg-gray-50 text-gray-700 border-gray-200 hover:border-gray-300"
                }`}
              >
                {sc.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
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
        </div>
      </FilterToolbarCard>

      {error && (
        <div className="bg-white border border-red-200 rounded p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Read-Only Work Items Table */}
      <div className="bg-white border border-gray-200 rounded shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-xs text-gray-600">
                <th className="px-4 py-2.5 font-semibold">
                  <button
                    type="button"
                    onClick={() => toggleSort("title")}
                    className="hover:text-navy"
                  >
                    Task Title{" "}
                    {sortField === "title"
                      ? sortDir === "asc"
                        ? "↑"
                        : "↓"
                      : ""}
                  </button>
                </th>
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
                    onClick={() => toggleSort("owner")}
                    className="hover:text-navy"
                  >
                    Responsible Officer{" "}
                    {sortField === "owner"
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
                <th className="px-4 py-2.5 font-semibold text-right">
                  Details
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-gray-500">
                    Loading work items...
                  </td>
                </tr>
              ) : pageItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-gray-500">
                    No work items match the selected filters.
                  </td>
                </tr>
              ) : (
                pageItems.map((w) => (
                  <tr
                    key={w.id}
                    onClick={() => setSelectedDetail(buildWorkItemDetail(w))}
                    className="hover:bg-gray-50 cursor-pointer transition-colors"
                  >
                    <td className="px-4 py-2.5 font-medium text-navy">
                      {w.title}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-xs text-gray-600">
                      {w.department_name}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-xs text-gray-700">
                      {w.owner}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <StatusBadge tone={getWorkStatusTone(w.status)}>
                        {w.status}
                      </StatusBadge>
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-xs">
                      <div className="font-medium text-gray-800">
                        {w.dueDateFormattedIST}
                      </div>
                      <div
                        className={
                          w.status === "Completed"
                            ? "text-green-700"
                            : w.isOverdue
                              ? "text-red-700 font-medium"
                              : w.dueBucket === "due_soon"
                                ? "text-amber-700 font-medium"
                                : "text-gray-500"
                        }
                      >
                        {formatDaysLeftLabel(
                          w.daysLeft,
                          w.status === "Completed" ? "Completed" : undefined
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedDetail(buildWorkItemDetail(w));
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
          totalItems={sortedItems.length}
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
