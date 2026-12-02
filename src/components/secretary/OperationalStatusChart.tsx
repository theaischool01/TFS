"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { StatusBadge } from "@/components/StatusBadge";
import type {
  ExecutiveModuleKey,
  ModuleDistribution,
  DistributionSlice,
} from "./types";
import { withAsOf } from "./types";

type ChartMode = "all" | ExecutiveModuleKey;

const MODE_OPTIONS: Array<{ id: ChartMode; label: string }> = [
  { id: "all", label: "All Modules" },
  { id: "courtCases", label: "Court Cases" },
  { id: "meetings", label: "Meetings" },
  { id: "files", label: "File Tracking" },
  { id: "workItems", label: "Work Items" },
];

const CENTER_LABELS: Record<ChartMode, string> = {
  all: "Open items",
  courtCases: "Pending",
  meetings: "Today",
  files: "Active files",
  workItems: "Open items",
};

interface Props {
  distributions: Record<ChartMode, ModuleDistribution>;
  selectedMode: ChartMode;
  asOfParam: string | null;
  onSelectMode: (mode: ChartMode) => void;
}

function buildDonutArc(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startDeg: number,
  endDeg: number
): string {
  const startRad = (startDeg * Math.PI) / 180;
  const endRad = (endDeg * Math.PI) / 180;
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;

  const x1 = cx + outerR * Math.cos(startRad);
  const y1 = cy + outerR * Math.sin(startRad);
  const x2 = cx + outerR * Math.cos(endRad);
  const y2 = cy + outerR * Math.sin(endRad);

  const x3 = cx + innerR * Math.cos(endRad);
  const y3 = cy + innerR * Math.sin(endRad);
  const x4 = cx + innerR * Math.cos(startRad);
  const y4 = cy + innerR * Math.sin(startRad);

  return [
    `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
    "Z",
  ].join(" ");
}

export function OperationalStatusChart({
  distributions,
  selectedMode,
  asOfParam,
  onSelectMode,
}: Props) {
  const router = useRouter();
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const current = distributions[selectedMode];
  const activeSlices = current.slices.filter((s) => s.value > 0);
  const hoveredSlice: DistributionSlice | null =
    current.slices.find((s) => s.key === hoveredKey) ?? null;

  const size = 152;
  const cx = size / 2;
  const cy = size / 2;
  const outerR = 66;
  const innerR = 42;

  const computedArcs = (() => {
    if (current.total === 0 || activeSlices.length <= 1) return [];
    let angle = -90;
    return activeSlices.map((slice) => {
      const sweep = (slice.value / current.total) * 360;
      const d = buildDonutArc(cx, cy, outerR, innerR, angle, angle + sweep);
      angle += sweep;
      return { ...slice, d };
    });
  })();

  function navigateSlice(slice: DistributionSlice) {
    router.push(withAsOf(slice.href, asOfParam));
  }

  return (
    <section
      aria-label="Operational Status Distribution"
      className="bg-white border border-gray-200 rounded shadow-sm p-4"
    >
      {/* Header + Segmented Mode Selector */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-gray-100">
        <div>
          <h3 className="text-sm font-semibold text-gray-900">
            Operational Status Distribution
          </h3>
          <p className="text-xs text-gray-500 mt-0.5">{current.subtitle}</p>
        </div>

        <div
          role="tablist"
          aria-label="Select module distribution"
          className="inline-flex flex-wrap items-center gap-1 bg-gray-100 p-1 rounded border border-gray-200"
        >
          {MODE_OPTIONS.map((opt) => {
            const active = selectedMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  onSelectMode(opt.id);
                  setHoveredKey(null);
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                  active
                    ? "bg-navy text-white shadow-sm"
                    : "text-gray-700 hover:text-navy hover:bg-white/70"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Chart + Interactive Legend Body */}
      <div className="pt-3.5 grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
        {/* Donut SVG */}
        <div className="md:col-span-4 lg:col-span-3 flex flex-col items-center justify-center">
          <div className="relative flex items-center justify-center">
            <svg
              width={size}
              height={size}
              viewBox={`0 0 ${size} ${size}`}
              role="img"
              aria-label={`${current.title} operational distribution: ${current.total} total`}
              className="overflow-visible"
            >
              {current.total === 0 ? (
                <circle
                  cx={cx}
                  cy={cy}
                  r={(outerR + innerR) / 2}
                  fill="none"
                  stroke="#e5e7eb"
                  strokeWidth={outerR - innerR}
                />
              ) : activeSlices.length === 1 ? (
                <g
                  role="button"
                  tabIndex={0}
                  aria-label={`${activeSlices[0].label}: ${activeSlices[0].value} (100%). Click to view records.`}
                  onClick={() => navigateSlice(activeSlices[0])}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      navigateSlice(activeSlices[0]);
                    }
                  }}
                  onMouseEnter={() => setHoveredKey(activeSlices[0].key)}
                  onMouseLeave={() => setHoveredKey(null)}
                  onFocus={() => setHoveredKey(activeSlices[0].key)}
                  onBlur={() => setHoveredKey(null)}
                  className="cursor-pointer focus:outline-none"
                >
                  <circle
                    cx={cx}
                    cy={cy}
                    r={(outerR + innerR) / 2}
                    fill="none"
                    stroke={activeSlices[0].color}
                    strokeWidth={outerR - innerR}
                  />
                </g>
              ) : (
                computedArcs.map((arc) => {
                  const pct = Math.round((arc.value / current.total) * 100);
                  const isHovered = hoveredKey === arc.key;
                  const dimmed = hoveredKey !== null && !isHovered;
                  return (
                    <path
                      key={arc.key}
                      d={arc.d}
                      fill={arc.color}
                      stroke="#ffffff"
                      strokeWidth={isHovered ? 2.5 : 1.5}
                      opacity={dimmed ? 0.55 : 1}
                      role="button"
                      tabIndex={0}
                      aria-label={`${arc.label}: ${arc.value} (${pct}%). Click to view records.`}
                      onClick={() => navigateSlice(arc)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          navigateSlice(arc);
                        }
                      }}
                      onMouseEnter={() => setHoveredKey(arc.key)}
                      onMouseLeave={() => setHoveredKey(null)}
                      onFocus={() => setHoveredKey(arc.key)}
                      onBlur={() => setHoveredKey(null)}
                      className="cursor-pointer focus:outline-none"
                    />
                  );
                })
              )}
            </svg>

            {/* Center Donut Metric */}
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-2">
              <span className="text-2xl font-semibold text-gray-900 tabular-nums leading-none">
                {hoveredSlice ? hoveredSlice.value : current.total}
              </span>
              <span className="text-[11px] text-gray-500 mt-1 max-w-[78px] leading-tight truncate">
                {hoveredSlice
                  ? hoveredSlice.label
                  : CENTER_LABELS[selectedMode]}
              </span>
            </div>
          </div>

          {/* Accessible Live Tooltip Strip */}
          <div className="min-h-[1.25rem] mt-2 text-center" aria-live="polite">
            {hoveredSlice && current.total > 0 ? (
              <p className="text-[11px] text-gray-600">
                <span className="font-medium text-gray-900">
                  {hoveredSlice.label}
                </span>
                :{" "}
                {Math.round((hoveredSlice.value / current.total) * 100)}% —{" "}
                {hoveredSlice.description}
              </p>
            ) : (
              <p className="text-[11px] text-gray-400">
                Click any segment to view matching records
              </p>
            )}
          </div>
        </div>

        {/* Concise Interactive Segment List & Inclusion Note */}
        <div className="md:col-span-8 lg:col-span-9 space-y-3">
          {current.total === 0 ? (
            <div className="border border-gray-200 bg-gray-50 rounded p-4 text-sm text-gray-600">
              No records in this distribution for the current IST period.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {current.slices.map((slice) => {
                const pct =
                  current.total > 0
                    ? Math.round((slice.value / current.total) * 100)
                    : 0;
                const isHovered = hoveredKey === slice.key;
                return (
                  <Link
                    key={slice.key}
                    href={withAsOf(slice.href, asOfParam)}
                    onMouseEnter={() => setHoveredKey(slice.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    className={`flex items-center justify-between gap-3 px-3 py-2 rounded border transition-colors ${
                      isHovered
                        ? "border-navy bg-gray-50"
                        : "border-gray-200 hover:border-gray-300 hover:bg-gray-50/70"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: slice.color }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-gray-800 truncate">
                          {slice.label}
                        </p>
                        <p className="text-[11px] text-gray-500 truncate">
                          {slice.description}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="text-sm font-semibold text-gray-900 tabular-nums">
                        {slice.value}
                      </span>
                      <span className="text-[11px] text-gray-500 ml-1.5 tabular-nums">
                        ({pct}%)
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}

          {/* Supplementary Overlapping Indicators (kept cleanly separate from mutually exclusive slices) */}
          {current.supplementary && current.supplementary.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-[11px] font-medium text-gray-500 uppercase tracking-wide">
                Related indicators:
              </span>
              {current.supplementary.map((sup) => (
                <Link
                  key={sup.label}
                  href={withAsOf(sup.href, asOfParam)}
                  className="hover:opacity-85"
                >
                  <StatusBadge tone={sup.tone}>
                    {sup.label}: {sup.value}
                  </StatusBadge>
                </Link>
              ))}
            </div>
          )}

          <p className="text-[11px] text-gray-500 leading-relaxed">
            {current.inclusionNote}
          </p>
        </div>
      </div>
    </section>
  );
}
