"use client";

import { StatusBadge } from "@/components/StatusBadge";

interface Props {
  asOfIST: string;
  asOfOverride: string | null;
  generatedAtIST: string;
  refreshing: boolean;
  refreshError: string | null;
  onRefresh: () => void;
}

export function DashboardFreshness({
  asOfIST,
  asOfOverride,
  generatedAtIST,
  refreshing,
  refreshError,
  onRefresh,
}: Props) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="text-lg font-semibold text-gray-900">
            Executive Overview
          </h2>
          <span className="text-xs text-gray-500">
            {asOfIST} (IST)
          </span>
          {asOfOverride && (
            <StatusBadge tone="amber">
              Dev date simulation: {asOfOverride}
            </StatusBadge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs text-gray-500">
          <span>Updated {generatedAtIST}</span>
          <span className="hidden sm:inline text-gray-300">|</span>
          <span className="hidden sm:inline">Auto-refresh 5m</span>
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 font-medium px-2.5 py-1 rounded shadow-sm disabled:opacity-60"
          >
            {refreshing ? "Refreshing..." : "Refresh"}
          </button>
        </div>
      </div>

      {refreshError && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 bg-amber-50 border border-amber-200 text-amber-900 text-xs px-3 py-2 rounded"
        >
          <span>
            Background refresh failed ({refreshError}). Displaying last loaded
            data from {generatedAtIST}.
          </span>
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="font-medium text-navy hover:underline"
          >
            Retry now
          </button>
        </div>
      )}
    </div>
  );
}
