export const IST_TIMEZONE = "Asia/Kolkata";
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MS_PER_HOUR = 60 * 60 * 1000;

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidISTDateString(value: string): boolean {
  if (!DATE_REGEX.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000+05:30`);
  if (Number.isNaN(parsed.getTime())) return false;
  return toISTDateString(parsed) === value;
}

export function isValidISTTimeString(value: string): boolean {
  return TIME_REGEX.test(value);
}

export function toISTDateString(input: Date | string): string {
  const date = typeof input === "string" ? new Date(input) : input;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;
  return `${year}-${month}-${day}`;
}

export function toISTTimeString(input: Date | string): string {
  const date = typeof input === "string" ? new Date(input) : input;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: IST_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const hour = parts.find((p) => p.type === "hour")?.value ?? "00";
  const minute = parts.find((p) => p.type === "minute")?.value ?? "00";
  return `${hour === "24" ? "00" : hour}:${minute}`;
}

export function getTodayISTDateString(now: Date = new Date()): string {
  return toISTDateString(now);
}

export function parseISTDate(dateStr: string): Date {
  if (!isValidISTDateString(dateStr)) {
    throw new Error(`Invalid IST date: ${dateStr}`);
  }
  return new Date(`${dateStr}T00:00:00.000+05:30`);
}

export function parseISTDateTime(dateStr: string, timeStr: string): Date {
  if (!isValidISTDateString(dateStr) || !isValidISTTimeString(timeStr)) {
    throw new Error(`Invalid IST date/time: ${dateStr} ${timeStr}`);
  }
  return new Date(`${dateStr}T${timeStr}:00.000+05:30`);
}

export function addDaysToISTDateString(dateStr: string, days: number): string {
  const base = parseISTDate(dateStr);
  return toISTDateString(new Date(base.getTime() + days * MS_PER_DAY));
}

// Signed calendar day difference in IST (positive when `to` is after `from`).
export function diffISTCalendarDays(
  from: Date | string,
  to: Date | string
): number {
  const fromStart = parseISTDate(toISTDateString(from));
  const toStart = parseISTDate(toISTDateString(to));
  return Math.round((toStart.getTime() - fromStart.getTime()) / MS_PER_DAY);
}

export function diffHours(from: Date | string, to: Date | string): number {
  const a = typeof from === "string" ? new Date(from) : from;
  const b = typeof to === "string" ? new Date(to) : to;
  return (b.getTime() - a.getTime()) / MS_PER_HOUR;
}

// Monday through Sunday bounds in IST for the week containing `now`.
export function getISTCurrentWeekBounds(now: Date = new Date()): {
  startDateStr: string;
  endDateStr: string;
} {
  const todayStr = getTodayISTDateString(now);
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: IST_TIMEZONE,
    weekday: "short",
  }).format(parseISTDate(todayStr));

  const offsetMap: Record<string, number> = {
    Mon: 0,
    Tue: 1,
    Wed: 2,
    Thu: 3,
    Fri: 4,
    Sat: 5,
    Sun: 6,
  };
  const startDateStr = addDaysToISTDateString(
    todayStr,
    -(offsetMap[weekday] ?? 0)
  );
  return {
    startDateStr,
    endDateStr: addDaysToISTDateString(startDateStr, 6),
  };
}

export function formatDateIST(input: Date | string): string {
  const date = typeof input === "string" ? new Date(input) : input;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

export function formatDateTimeIST(input: Date | string): string {
  const date = typeof input === "string" ? new Date(input) : input;
  const formatted = new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
  return `${formatted} IST`;
}

export function formatTime12hIST(time24: string): string {
  if (!isValidISTTimeString(time24)) return time24;
  const [hStr, mStr] = time24.split(":");
  const h = Number(hStr);
  const suffix = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(hour12).padStart(2, "0")}:${mStr} ${suffix} IST`;
}
