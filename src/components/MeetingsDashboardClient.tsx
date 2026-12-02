"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  MEETING_PRIORITIES,
  MEETING_STATUSES,
  type MeetingPriority,
  type MeetingStatus,
} from "@/lib/constants";
import {
  StatusBadge,
  getMeetingStatusTone,
  getPriorityTone,
} from "./StatusBadge";
import {
  DetailHistoryDrawer,
  type DetailDrawerItem,
} from "./DetailHistoryDrawer";
import { formatTime12hIST, getTodayISTDateString } from "@/lib/datetime";

interface MeetingRow {
  id: string;
  title: string;
  date: string;
  time: string;
  location: string;
  attendees: string;
  priority: MeetingPriority;
  notes: string;
  status: MeetingStatus;
}

export function MeetingsDashboardClient() {
  const [meetings, setMeetings] = useState<MeetingRow[]>([]);
  const [todayIST, setTodayIST] = useState(() => getTodayISTDateString());
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<"list" | "calendar">("list");
  const [range, setRange] = useState<"all" | "today" | "week">("all");
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const [y, m] = getTodayISTDateString().split("-").map(Number);
    return { year: y, month: m };
  });

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(() => getTodayISTDateString());
  const [time, setTime] = useState("11:00");
  const [location, setLocation] = useState("");
  const [attendees, setAttendees] = useState("");
  const [priority, setPriority] = useState<MeetingPriority>("Medium");
  const [notes, setNotes] = useState("");
  const [status, setStatus] = useState<MeetingStatus>("Scheduled");

  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);
  const [historyItem, setHistoryItem] = useState<DetailDrawerItem | null>(null);

  const fetchMeetings = useCallback(async () => {
    setLoading(true);
    try {
      const effectiveRange = viewMode === "calendar" ? "all" : range;
      const res = await fetch(`/api/meetings?range=${effectiveRange}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load meetings");
      setMeetings(json.meetings ?? []);
      if (json.todayIST) setTodayIST(json.todayIST);
    } catch (err: unknown) {
      setMessage({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to load meetings",
      });
    } finally {
      setLoading(false);
    }
  }, [range, viewMode]);

  useEffect(() => {
    void fetchMeetings();
  }, [fetchMeetings]);

  function openNewModal(defaultDate?: string) {
    setEditingId(null);
    setTitle("");
    setDate(defaultDate ?? todayIST);
    setTime("11:00");
    setLocation("Finance Secretary's Chambers, Secretariat");
    setAttendees("");
    setPriority("Medium");
    setNotes("");
    setStatus("Scheduled");
    setModalOpen(true);
  }

  function openEditModal(m: MeetingRow) {
    setEditingId(m.id);
    setTitle(m.title);
    setDate(m.date);
    setTime(m.time);
    setLocation(m.location);
    setAttendees(m.attendees);
    setPriority(m.priority);
    setNotes(m.notes);
    setStatus(m.status);
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const payload = {
        title,
        date,
        time,
        location,
        attendees,
        priority,
        notes,
        status,
      };
      const res = await fetch(
        editingId ? `/api/meetings/${editingId}` : "/api/meetings",
        {
          method: editingId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save meeting");
      setModalOpen(false);
      setMessage({
        kind: "ok",
        text: editingId ? `Updated "${title}".` : `Added "${title}".`,
      });
      await fetchMeetings();
    } catch (err: unknown) {
      setMessage({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to save meeting",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleCancel(m: MeetingRow) {
    if (m.status === "Cancelled") return;
    if (!window.confirm(`Cancel meeting "${m.title}"?`)) return;
    try {
      const res = await fetch(`/api/meetings/${m.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "Cancelled" }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to cancel meeting");
      setMessage({ kind: "ok", text: `Cancelled "${m.title}".` });
      await fetchMeetings();
    } catch (err: unknown) {
      setMessage({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to cancel meeting",
      });
    }
  }

  async function handleArchive(m: MeetingRow) {
    if (!window.confirm(`Archive meeting "${m.title}"?`)) return;
    try {
      const res = await fetch(`/api/meetings/${m.id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to archive meeting");
      setMessage({ kind: "ok", text: `Archived "${m.title}".` });
      await fetchMeetings();
    } catch (err: unknown) {
      setMessage({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to archive meeting",
      });
    }
  }

  function openHistory(m: MeetingRow) {
    setHistoryItem({
      entityType: "Meeting",
      entityId: m.id,
      title: m.title,
      subtitle: `${m.date} | ${formatTime12hIST(m.time)}`,
      fields: [
        { label: "Date (IST)", value: m.date },
        { label: "Time (IST)", value: formatTime12hIST(m.time) },
        { label: "Location", value: m.location },
        { label: "Attendees", value: m.attendees },
        { label: "Priority", value: m.priority },
        { label: "Status", value: m.status },
        { label: "Notes", value: m.notes || "-" },
      ],
    });
  }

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
    const map = new Map<string, MeetingRow[]>();
    for (const m of meetings) {
      const list = map.get(m.date) ?? [];
      list.push(m);
      map.set(m.date, list);
    }
    return map;
  }, [meetings]);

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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-300 pb-2">
        <div>
          <h2 className="text-lg font-semibold text-gray-800">Meetings</h2>
          <p className="text-xs text-gray-600">
            Schedule, edit, cancel, or archive meetings (IST). Changes appear on
            the Finance Secretary&apos;s Dashboard.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openNewModal()}
          className="bg-navy hover:bg-navyHover text-white text-xs font-medium px-3.5 py-1.5 rounded-sm"
        >
          Add Meeting
        </button>
      </div>

      {message && (
        <div
          className={`border rounded-sm px-3 py-2 text-sm ${
            message.kind === "ok"
              ? "border-green-300 text-green-700"
              : "border-red-300 text-red-700"
          }`}
        >
          {message.text}
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-gray-100 border border-gray-300 rounded-sm p-2.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setViewMode("list")}
            className={`px-3 py-1 text-xs rounded-sm border ${
              viewMode === "list"
                ? "bg-navy text-white border-navy"
                : "bg-white text-gray-800 border-gray-300 hover:bg-gray-50"
            }`}
          >
            List
          </button>
          <button
            type="button"
            onClick={() => setViewMode("calendar")}
            className={`px-3 py-1 text-xs rounded-sm border ${
              viewMode === "calendar"
                ? "bg-navy text-white border-navy"
                : "bg-white text-gray-800 border-gray-300 hover:bg-gray-50"
            }`}
          >
            Calendar
          </button>
        </div>

        {viewMode === "list" ? (
          <div className="flex items-center gap-1">
            {(
              [
                { id: "today", label: "Today" },
                { id: "week", label: "This Week" },
                { id: "all", label: "All" },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setRange(t.id)}
                className={`px-3 py-1 text-xs rounded-sm border ${
                  range === t.id
                    ? "bg-navy text-white border-navy"
                    : "bg-white text-gray-800 border-gray-300 hover:bg-gray-50"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        ) : (
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="border border-gray-400 bg-white hover:bg-gray-50 px-2 py-1 rounded-sm"
            >
              Prev
            </button>
            <span className="font-semibold min-w-[120px] text-center">
              {monthLabel}
            </span>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="border border-gray-400 bg-white hover:bg-gray-50 px-2 py-1 rounded-sm"
            >
              Next
            </button>
          </div>
        )}
      </div>

      {/* List View */}
      {viewMode === "list" && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse border border-gray-300 text-sm">
            <thead>
              <tr className="bg-gray-100 text-xs">
                <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                  Date / Time (IST)
                </th>
                <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                  Title &amp; Notes
                </th>
                <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                  Location
                </th>
                <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                  Attendees
                </th>
                <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                  Priority
                </th>
                <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                  Status
                </th>
                <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td
                    colSpan={7}
                    className="border border-gray-300 px-3 py-4 text-center text-gray-600"
                  >
                    Loading...
                  </td>
                </tr>
              ) : meetings.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="border border-gray-300 px-3 py-4 text-center text-gray-600"
                  >
                    No meetings for this period.
                  </td>
                </tr>
              ) : (
                meetings.map((m) => (
                  <tr key={m.id} className="hover:bg-gray-50">
                    <td className="border border-gray-300 px-3 py-2 whitespace-nowrap text-xs align-top">
                      <div className="font-medium">
                        {m.date}
                        {m.date === todayIST ? " (Today)" : ""}
                      </div>
                      <div className="text-gray-600">
                        {formatTime12hIST(m.time)}
                      </div>
                    </td>
                    <td className="border border-gray-300 px-3 py-2 align-top">
                      <div className="font-medium text-gray-800">{m.title}</div>
                      {m.notes && (
                        <div className="text-xs text-gray-600 mt-0.5">
                          {m.notes}
                        </div>
                      )}
                    </td>
                    <td className="border border-gray-300 px-3 py-2 text-xs align-top">
                      {m.location}
                    </td>
                    <td className="border border-gray-300 px-3 py-2 text-xs align-top">
                      {m.attendees}
                    </td>
                    <td className="border border-gray-300 px-3 py-2 whitespace-nowrap align-top">
                      <StatusBadge tone={getPriorityTone(m.priority)}>
                        {m.priority}
                      </StatusBadge>
                    </td>
                    <td className="border border-gray-300 px-3 py-2 whitespace-nowrap align-top">
                      <StatusBadge tone={getMeetingStatusTone(m.status)}>
                        {m.status}
                      </StatusBadge>
                    </td>
                    <td className="border border-gray-300 px-3 py-2 whitespace-nowrap align-top space-x-2 text-xs">
                      <button
                        type="button"
                        onClick={() => openEditModal(m)}
                        className="text-navy hover:underline"
                      >
                        Edit
                      </button>
                      {m.status !== "Cancelled" && (
                        <button
                          type="button"
                          onClick={() => void handleCancel(m)}
                          className="text-amber-700 hover:underline"
                        >
                          Cancel
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openHistory(m)}
                        className="text-navy hover:underline"
                      >
                        History
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleArchive(m)}
                        className="text-red-700 hover:underline"
                      >
                        Archive
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Calendar View */}
      {viewMode === "calendar" && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse border border-gray-300 table-fixed min-w-[680px]">
            <thead>
              <tr className="bg-gray-100 text-xs">
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                  <th
                    key={d}
                    className="border border-gray-300 py-1.5 text-center font-semibold"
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
                  <tr key={weekIdx}>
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
                            className={`border border-gray-300 p-1.5 align-top h-28 ${
                              !cell.dateStr
                                ? "bg-gray-50"
                                : isToday
                                  ? "bg-gray-100"
                                  : "bg-white"
                            }`}
                          >
                            {cell.dateStr && (
                              <>
                                <div className="flex items-center justify-between text-xs mb-1">
                                  <span
                                    className={
                                      isToday
                                        ? "font-semibold text-navy underline"
                                        : "text-gray-700"
                                    }
                                  >
                                    {cell.dayNum}
                                    {isToday ? " (Today)" : ""}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => openNewModal(cell.dateStr!)}
                                    className="text-navy hover:underline"
                                  >
                                    + Add
                                  </button>
                                </div>
                                <ul className="space-y-1">
                                  {list.map((m) => (
                                    <li key={m.id}>
                                      <button
                                        type="button"
                                        onClick={() => openEditModal(m)}
                                        className={`w-full text-left text-xs border border-gray-300 bg-white px-1.5 py-0.5 rounded-sm truncate hover:bg-gray-50 ${
                                          m.status === "Cancelled"
                                            ? "line-through text-gray-500"
                                            : "text-gray-800"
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
      )}

      {/* Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-4 overflow-y-auto"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-white border border-gray-400 rounded-sm my-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-navy text-white px-4 py-2.5 flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                {editingId ? "Edit Meeting" : "Add Meeting"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="border border-gray-300 px-2 py-0.5 text-xs rounded-sm hover:bg-navyHover"
              >
                Close
              </button>
            </div>
            <form onSubmit={handleSave} className="p-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Title
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Date (IST)
                  </label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Time (24h IST)
                  </label>
                  <input
                    type="time"
                    required
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                    className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Location
                </label>
                <input
                  type="text"
                  required
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Attendees
                </label>
                <input
                  type="text"
                  required
                  value={attendees}
                  onChange={(e) => setAttendees(e.target.value)}
                  className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Priority
                  </label>
                  <select
                    value={priority}
                    onChange={(e) =>
                      setPriority(e.target.value as MeetingPriority)
                    }
                    className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                  >
                    {MEETING_PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Status
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as MeetingStatus)}
                    className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                  >
                    {MEETING_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Notes
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-gray-200">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="border border-gray-400 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs px-3 py-1.5 rounded-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="bg-navy hover:bg-navyHover text-white text-xs font-medium px-4 py-1.5 rounded-sm disabled:opacity-60"
                >
                  {saving ? "Saving..." : "Save"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <DetailHistoryDrawer
        item={historyItem}
        onClose={() => setHistoryItem(null)}
      />
    </div>
  );
}
