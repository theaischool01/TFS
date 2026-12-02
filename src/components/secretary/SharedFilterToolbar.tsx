"use client";

import type { ReactNode } from "react";

export interface SummaryStatItem {
  id: string;
  label: string;
  value: number;
  tone?: "red" | "amber" | "green" | "neutral";
  active?: boolean;
  onClick: () => void;
}

const STAT_VALUE_CLASS: Record<
  NonNullable<SummaryStatItem["tone"]>,
  string
> = {
  red: "text-red-700",
  amber: "text-amber-700",
  green: "text-green-700",
  neutral: "text-gray-900",
};

export function ModuleSummaryStrip({ items }: { items: SummaryStatItem[] }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={item.onClick}
          className={`text-left rounded border p-3 transition-colors shadow-sm ${
            item.active
              ? "bg-navy text-white border-navy"
              : "bg-white text-gray-800 border-gray-200 hover:border-navy/60"
          }`}
        >
          <p
            className={`text-xs truncate ${
              item.active ? "text-gray-200" : "text-gray-500"
            }`}
          >
            {item.label}
          </p>
          <p
            className={`text-xl font-semibold tabular-nums mt-1 ${
              item.active ? "text-white" : STAT_VALUE_CLASS[item.tone ?? "neutral"]
            }`}
          >
            {item.value}
          </p>
        </button>
      ))}
    </div>
  );
}

export function FilterToolbarCard({
  children,
  resultCount,
  totalCount,
  hasActiveFilters,
  onClear,
}: {
  children: ReactNode;
  resultCount: number;
  totalCount: number;
  hasActiveFilters: boolean;
  onClear: () => void;
}) {
  return (
    <div className="bg-white border border-gray-200 rounded shadow-sm p-3.5 space-y-3">
      {children}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-100 text-xs text-gray-500">
        <span>
          Showing <strong className="text-gray-800">{resultCount}</strong> of{" "}
          <strong className="text-gray-800">{totalCount}</strong> record(s)
        </span>
        {hasActiveFilters && (
          <button
            type="button"
            onClick={onClear}
            className="font-medium text-navy hover:underline"
          >
            Reset all filters
          </button>
        )}
      </div>
    </div>
  );
}

export function PaginationBar({
  page,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
}) {
  if (totalItems <= pageSize) return null;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(totalItems, page * pageSize);

  return (
    <div className="px-4 py-2.5 border-t border-gray-200 bg-gray-50/60 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
      <span>
        Records {start}–{end} of {totalItems}
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="border border-gray-300 bg-white hover:bg-gray-50 px-2.5 py-1 rounded disabled:opacity-50"
        >
          Previous
        </button>
        <span className="tabular-nums">
          Page {page} of {totalPages}
        </span>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="border border-gray-300 bg-white hover:bg-gray-50 px-2.5 py-1 rounded disabled:opacity-50"
        >
          Next
        </button>
      </div>
    </div>
  );
}
