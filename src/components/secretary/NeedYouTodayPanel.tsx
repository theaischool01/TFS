"use client";

import { useState } from "react";
import type { NeedYouTodayItem } from "./types";

interface Props {
  asOfIST: string;
  todayItems: NeedYouTodayItem[];
  overdueItems: NeedYouTodayItem[];
  completedToday: NeedYouTodayItem[];
  onSelectItem: (
    entityType: NeedYouTodayItem["entityType"],
    entityId: string
  ) => void;
}

function AttentionRow({
  item,
  onClick,
}: {
  item: NeedYouTodayItem;
  onClick: () => void;
}) {
  const isOverdue = item.group === "critical_overdue";
  const isCompleted = item.group === "completed_today";

  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full text-left px-3.5 py-2 hover:bg-gray-50 focus:outline-none focus:bg-gray-50 transition-colors flex items-start justify-between gap-2.5"
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-xs">
          <span
            className={`font-semibold tabular-nums shrink-0 ${
              isOverdue
                ? "text-red-700"
                : isCompleted
                  ? "text-green-700"
                  : item.tone === "amber"
                    ? "text-amber-700"
                    : "text-navy"
            }`}
          >
            {item.timeLabel}
          </span>
          <span className="text-gray-300" aria-hidden="true">
            &middot;
          </span>
          <span className="text-gray-500 truncate">{item.categoryLabel}</span>
          {item.statusTag && (
            <span
              className={`text-[11px] font-medium px-1.5 py-0 rounded border shrink-0 ${
                item.tone === "red"
                  ? "text-red-700 border-red-200 bg-red-50/60"
                  : item.tone === "amber"
                    ? "text-amber-700 border-amber-200 bg-amber-50/60"
                    : item.tone === "green"
                      ? "text-green-700 border-green-200 bg-green-50/60"
                      : "text-gray-600 border-gray-200 bg-gray-50"
              }`}
            >
              {item.statusTag}
            </span>
          )}
        </div>
        <p
          className={`text-sm font-medium mt-0.5 truncate ${
            isCompleted ? "text-gray-500 line-through" : "text-gray-900"
          }`}
        >
          {item.title}
        </p>
        <p className="text-xs text-gray-500 truncate">{item.subtitle}</p>
      </div>

      <span className="text-xs text-gray-400 pt-1 shrink-0" aria-hidden="true">
        &rsaquo;
      </span>
    </button>
  );
}

export function NeedYouTodayPanel({
  asOfIST,
  todayItems,
  overdueItems,
  completedToday,
  onSelectItem,
}: Props) {
  const [showCompleted, setShowCompleted] = useState(false);

  const hasUrgentContent = todayItems.length > 0 || overdueItems.length > 0;

  return (
    <section
      aria-label="Need You Today"
      className="bg-white border border-gray-200 rounded shadow-sm flex flex-col"
    >
      {/* Fixed/Visible Panel Header */}
      <div className="px-4 py-3 border-b border-gray-200 flex items-center justify-between gap-2 shrink-0">
        <div>
          <h3 className="text-sm font-semibold text-gray-900">
            Need You Today
          </h3>
          <p className="text-xs text-gray-500">{asOfIST} (IST)</p>
        </div>

        <div className="text-right text-xs tabular-nums">
          <span className="font-semibold text-navy">
            {todayItems.length} today
          </span>
          {overdueItems.length > 0 && (
            <span className="text-red-700 font-semibold ml-2">
              {overdueItems.length} overdue
            </span>
          )}
        </div>
      </div>

      {/* Internally Scrollable List Container (280-360px controlled desktop max-height) */}
      <div
        tabIndex={0}
        aria-label="Daily obligations and overdue items list"
        className="max-h-[330px] overflow-y-auto overflow-x-hidden overscroll-contain focus:outline-none focus:ring-1 focus:ring-inset focus:ring-navy/30"
      >
        {!hasUrgentContent && completedToday.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-gray-500">
            No scheduled obligations or overdue items require attention today.
          </div>
        ) : (
          <div>
            {/* Group 1: Today's Schedule & Deadlines */}
            <div className="sticky top-0 z-10 bg-gray-50 border-b border-gray-200 px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-600 flex items-center justify-between">
              <span>Today&apos;s Schedule &amp; Deadlines</span>
              <span className="tabular-nums">{todayItems.length}</span>
            </div>

            {todayItems.length === 0 ? (
              <p className="px-3.5 py-3 text-xs text-gray-500 border-b border-gray-100">
                No remaining meetings or deadlines due today.
              </p>
            ) : (
              <div className="divide-y divide-gray-100 border-b border-gray-200">
                {todayItems.map((item) => (
                  <AttentionRow
                    key={item.id}
                    item={item}
                    onClick={() => onSelectItem(item.entityType, item.entityId)}
                  />
                ))}
              </div>
            )}

            {/* Group 2: Critical Overdue (Clearly Distinguished) */}
            {overdueItems.length > 0 && (
              <div>
                <div className="sticky top-0 z-10 bg-red-50/95 border-b border-red-200 px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-red-800 flex items-center justify-between">
                  <span>Critical Overdue</span>
                  <span className="tabular-nums">{overdueItems.length}</span>
                </div>
                <div className="divide-y divide-gray-100">
                  {overdueItems.map((item) => (
                    <AttentionRow
                      key={item.id}
                      item={item}
                      onClick={() =>
                        onSelectItem(item.entityType, item.entityId)
                      }
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Collapsed Completed Today Footer */}
            {completedToday.length > 0 && (
              <div className="border-t border-gray-200 bg-gray-50/60">
                <button
                  type="button"
                  onClick={() => setShowCompleted((v) => !v)}
                  aria-expanded={showCompleted}
                  className="w-full px-3.5 py-2 text-left text-xs text-gray-600 hover:text-navy flex items-center justify-between"
                >
                  <span>Completed today ({completedToday.length})</span>
                  <span>{showCompleted ? "Hide" : "Show"}</span>
                </button>

                {showCompleted && (
                  <div className="divide-y divide-gray-100 border-t border-gray-200 bg-white">
                    {completedToday.map((item) => (
                      <AttentionRow
                        key={item.id}
                        item={item}
                        onClick={() =>
                          onSelectItem(item.entityType, item.entityId)
                        }
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
