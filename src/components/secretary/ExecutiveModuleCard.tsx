"use client";

import Link from "next/link";

export interface SecondaryMetric {
  label: string;
  value: string | number;
  tone?: "red" | "amber" | "green" | "neutral";
  href: string;
}

interface Props {
  title: string;
  primaryValue: number;
  primaryLabel: string;
  primaryHref: string;
  primarySubtext?: string;
  metrics: SecondaryMetric[];
  actionLabel: string;
  actionHref: string;
  isExpanded: boolean;
  isChartSelected: boolean;
  onToggleExpand: () => void;
  onSelectChart: () => void;
}

const VALUE_TONE_CLASS: Record<NonNullable<SecondaryMetric["tone"]>, string> = {
  red: "text-red-700 font-semibold",
  amber: "text-amber-700 font-semibold",
  green: "text-green-700 font-semibold",
  neutral: "text-gray-800 font-semibold",
};

export function ExecutiveModuleCard({
  title,
  primaryValue,
  primaryLabel,
  primaryHref,
  primarySubtext,
  metrics,
  actionLabel,
  actionHref,
  isExpanded,
  isChartSelected,
  onToggleExpand,
  onSelectChart,
}: Props) {
  return (
    <div
      className={`bg-white border rounded shadow-sm flex flex-col justify-between transition-colors ${
        isChartSelected
          ? "border-navy border-t-2"
          : isExpanded
            ? "border-gray-400"
            : "border-gray-200"
      }`}
    >
      <div className="p-3.5 pb-2.5">
        {/* Card header */}
        <div className="flex items-center justify-between gap-2 mb-2">
          <button
            type="button"
            onClick={onSelectChart}
            title={`Show ${title} in status distribution chart`}
            className="text-left text-xs font-semibold uppercase tracking-wide text-gray-600 hover:text-navy"
          >
            {title}
          </button>

          <button
            type="button"
            onClick={onToggleExpand}
            aria-expanded={isExpanded}
            className={`text-[11px] px-2 py-0.5 rounded border ${
              isExpanded
                ? "bg-navy text-white border-navy"
                : "bg-gray-50 text-gray-600 border-gray-200 hover:border-gray-300 hover:text-navy"
            }`}
          >
            {isExpanded ? "Hide" : "Details"}
          </button>
        </div>

        {/* Dominant primary metric */}
        <div className="mb-3">
          <Link
            href={primaryHref}
            className="group inline-flex items-baseline gap-2"
          >
            <span className="text-2xl font-semibold text-gray-900 tabular-nums group-hover:text-navy">
              {primaryValue}
            </span>
            <span className="text-xs text-gray-500 group-hover:underline">
              {primaryLabel}
            </span>
          </Link>
          {primarySubtext && (
            <p className="text-xs text-gray-500 mt-0.5 truncate">
              {primarySubtext}
            </p>
          )}
        </div>

        {/* Concise secondary indicators */}
        <div className="space-y-1 border-t border-gray-100 pt-2">
          {metrics.map((m) => (
            <Link
              key={m.label}
              href={m.href}
              className="flex items-center justify-between gap-2 text-xs py-0.5 rounded hover:bg-gray-50 px-1 -mx-1"
            >
              <span className="text-gray-600 truncate">{m.label}</span>
              <span
                className={`tabular-nums shrink-0 ${VALUE_TONE_CLASS[m.tone ?? "neutral"]}`}
              >
                {m.value}
              </span>
            </Link>
          ))}
        </div>
      </div>

      {/* Footer action */}
      <div className="px-3.5 py-2 border-t border-gray-100 bg-gray-50/60 flex items-center justify-between rounded-b">
        <Link
          href={actionHref}
          className="text-xs font-medium text-navy hover:underline"
        >
          {actionLabel} &rarr;
        </Link>
        <button
          type="button"
          onClick={onSelectChart}
          className={`text-[11px] ${
            isChartSelected
              ? "text-navy font-medium"
              : "text-gray-500 hover:text-navy"
          }`}
        >
          {isChartSelected ? "In chart" : "View in chart"}
        </button>
      </div>
    </div>
  );
}
