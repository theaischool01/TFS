import { getConfig } from "./config";
import { formatAmountINR, SECRETARIAT_STAGES } from "./constants";
import {
  addDaysToISTDateString,
  diffHours,
  diffISTCalendarDays,
  formatDateIST,
  formatDateTimeIST,
  formatTime12hIST,
  getTodayISTDateString,
  isValidISTDateString,
  parseISTDateTime,
  toISTDateString,
  toISTTimeString,
} from "./datetime";
import { buildCompliancePaymentUrl } from "./storage";

export const DUE_SOON_WINDOW_DAYS = 3;

export type AlertRule =
  | "OVERDUE"
  | "HEARING_SOON"
  | "MEETING_SOON"
  | "FILE_PENDING_LONG"
  | "COMPLIANCE_PAYMENT_PENDING";

export type AlertEntity = "CourtCase" | "FileRecord" | "Meeting" | "WorkItem";

export type ExecutiveModuleKey =
  | "courtCases"
  | "meetings"
  | "files"
  | "workItems";

export type CourtCaseBucket =
  | "disposed"
  | "overdue"
  | "hearing_today"
  | "hearing_next_7d"
  | "other_pending";

export type TodayMeetingBucket =
  | "completed"
  | "upcoming"
  | "time_passed_unmarked";

export type DueStatusBucket = "overdue" | "due_soon" | "on_track";

export interface SystemAlert {
  id: string;
  rule: AlertRule;
  severityRank: 1 | 2 | 3 | 4;
  tone: "red" | "amber";
  entityType: AlertEntity;
  entityId: string;
  title: string;
  message: string;
  meta: string;
  deadlineLabel: string;
  urgencyScore: number;
  paymentUrl?: string;
  complianceAmount?: number | null;
}

export interface PaymentNotice {
  id: string;
  kind: "PAID_NOT_SENT" | "SENT_AWAITING_APPROVAL";
  caseId: string;
  caseNumber: string;
  courtNumber: string;
  complianceAmount: number | null;
  paymentReference: string | null;
  paidOnIST: string | null;
  paidByName: string | null;
  sentOnIST: string | null;
  sentByName: string | null;
  reportDocumentId: string | null;
  reportNumber: string | null;
  reportDownloadUrl: string | null;
}

export interface PeriodSummaryItem {
  id: string;
  entityType: AlertEntity;
  entityId: string;
  title: string;
  detail: string;
  tag: string;
  tone: "red" | "amber" | "neutral";
}

export interface PeriodSummaryBlock {
  label: string;
  dateRangeText: string;
  counts: {
    meetings: number;
    courtCases: number;
    files: number;
    workItems: number;
    total: number;
  };
  meetings: PeriodSummaryItem[];
  courtCases: PeriodSummaryItem[];
  files: PeriodSummaryItem[];
  workItems: PeriodSummaryItem[];
}

export interface DistributionSlice {
  key: string;
  label: string;
  value: number;
  color: string;
  href: string;
  description: string;
}

export interface ModuleDistribution {
  id: "all" | ExecutiveModuleKey;
  title: string;
  subtitle: string;
  inclusionNote: string;
  total: number;
  slices: DistributionSlice[];
  supplementary?: Array<{
    label: string;
    value: number;
    tone: "red" | "amber" | "neutral" | "green";
    href: string;
  }>;
}

export interface NeedYouTodayItem {
  id: string;
  entityType: AlertEntity;
  entityId: string;
  group: "today_schedule" | "critical_overdue" | "completed_today";
  timeLabel: string;
  title: string;
  subtitle: string;
  categoryLabel: string;
  statusTag?: string;
  tone: "red" | "amber" | "green" | "neutral";
  sortOrder: number;
}

export interface DashboardCourtCaseDocumentInput {
  id: string;
  kind: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  version: number;
  isCurrent: boolean;
  reportNumber: string | null;
  uploadedAt: Date;
  uploadedBy?: { name: string } | null;
}

export interface DashboardCourtCaseInput {
  id: string;
  courtNumber: string;
  caseNumber: string;
  contemptNumber?: string | null;
  ritNumber?: string | null;
  token?: string | null;
  status: string;
  hearingDate: Date;
  complianceAmount?: number | null;
  paymentStatus?: string;
  paymentReference?: string | null;
  paidOn?: Date | null;
  paidBy?: { name: string } | null;
  sentOn?: Date | null;
  sentBy?: { name: string } | null;
  approvedOn?: Date | null;
  approvedBy?: { name: string } | null;
  rejectionRemark?: string | null;
  rejectedOn?: Date | null;
  rejectedBy?: { name: string } | null;
  sourceChannel?: string;
  documents?: DashboardCourtCaseDocumentInput[];
  active: boolean;
}

export interface DashboardRecordsInput {
  courtCases: DashboardCourtCaseInput[];
  files: Array<{
    id: string;
    fileNumber: string;
    subject: string;
    currentStage: string;
    stageEnteredAt: Date;
    urgent: boolean;
    dueDate: Date;
    remarks: string;
    active: boolean;
    department: { name: string; code: string };
  }>;
  meetings: Array<{
    id: string;
    title: string;
    date: string;
    time: string;
    scheduledAt: Date;
    location: string;
    attendees: string;
    priority: string;
    notes: string;
    status: string;
    active: boolean;
  }>;
  workItems: Array<{
    id: string;
    title: string;
    owner: string;
    status: string;
    dueDate: Date;
    active: boolean;
    department: { name: string };
  }>;
  now?: Date;
}

// Dev-only ?asOf=YYYY-MM-DD override. Ignored when APP_ENV is not development.
export function resolveAsOfDate(asOfParam: string | null): {
  now: Date;
  asOfOverride: string | null;
} {
  const config = getConfig();
  if (
    config.appEnv === "development" &&
    asOfParam &&
    isValidISTDateString(asOfParam)
  ) {
    const timeNowIST = toISTTimeString(new Date());
    return {
      now: parseISTDateTime(asOfParam, timeNowIST),
      asOfOverride: asOfParam,
    };
  }
  return { now: new Date(), asOfOverride: null };
}

export function isCourtCasePending(c: {
  status: string;
  active: boolean;
}): boolean {
  return c.active && c.status !== "Disposed";
}

export function isCourtCaseOverdue(
  c: { status: string; hearingDate: Date; active: boolean },
  now: Date = new Date()
): boolean {
  return isCourtCasePending(c) && diffISTCalendarDays(now, c.hearingDate) < 0;
}

export function isHearingInNext7Days(
  c: { status: string; hearingDate: Date; active: boolean },
  now: Date = new Date()
): boolean {
  if (!isCourtCasePending(c)) return false;
  const days = diffISTCalendarDays(now, c.hearingDate);
  return days >= 0 && days <= 7;
}

export function classifyCourtCase(
  c: { status: string; hearingDate: Date; active: boolean },
  now: Date = new Date()
) {
  const isPending = isCourtCasePending(c);
  const daysLeft = diffISTCalendarDays(now, c.hearingDate);
  const isOverdue = isPending && daysLeft < 0;
  const isHearingToday = isPending && daysLeft === 0;
  const isHearingNext7Days = isPending && daysLeft >= 0 && daysLeft <= 7;
  const isHearingNext7ExclToday = isPending && daysLeft >= 1 && daysLeft <= 7;

  let bucket: CourtCaseBucket;
  if (!isPending) bucket = "disposed";
  else if (daysLeft < 0) bucket = "overdue";
  else if (daysLeft === 0) bucket = "hearing_today";
  else if (daysLeft <= 7) bucket = "hearing_next_7d";
  else bucket = "other_pending";

  return {
    daysLeft,
    isPending,
    isOverdue,
    isHearingToday,
    isHearingNext7Days,
    isHearingNext7ExclToday,
    bucket,
  };
}

export function getFileDaysInStageIST(
  stageEnteredAt: Date | string,
  now: Date = new Date()
): number {
  return Math.max(0, diffISTCalendarDays(stageEnteredAt, now));
}

export function isFileOverdue(
  f: { dueDate: Date; active: boolean },
  now: Date = new Date()
): boolean {
  return f.active && diffISTCalendarDays(now, f.dueDate) < 0;
}

export function isFilePendingTooLong(
  f: { stageEnteredAt: Date; active: boolean },
  now: Date = new Date()
): boolean {
  if (!f.active) return false;
  const { alerts } = getConfig();
  return getFileDaysInStageIST(f.stageEnteredAt, now) > alerts.filePendingDays;
}

export function classifyFileRecord(
  f: {
    dueDate: Date;
    stageEnteredAt: Date;
    currentStage: string;
    urgent: boolean;
    active: boolean;
  },
  now: Date = new Date()
) {
  const daysLeft = diffISTCalendarDays(now, f.dueDate);
  const daysPending = getFileDaysInStageIST(f.stageEnteredAt, now);
  const isOverdue = f.active && daysLeft < 0;
  const isDueToday = f.active && daysLeft === 0;
  const isPendingTooLong = isFilePendingTooLong(f, now);
  const isAtSecretary = f.active && f.currentStage === "Secretary";

  let dueBucket: DueStatusBucket;
  if (daysLeft < 0) dueBucket = "overdue";
  else if (daysLeft <= DUE_SOON_WINDOW_DAYS) dueBucket = "due_soon";
  else dueBucket = "on_track";

  return {
    daysLeft,
    daysPending,
    isOverdue,
    isDueToday,
    isPendingTooLong,
    isAtSecretary,
    dueBucket,
  };
}

export function isWorkItemOpen(w: { status: string; active: boolean }): boolean {
  return w.active && w.status !== "Completed";
}

export function isWorkItemOverdue(
  w: { status: string; dueDate: Date; active: boolean },
  now: Date = new Date()
): boolean {
  return isWorkItemOpen(w) && diffISTCalendarDays(now, w.dueDate) < 0;
}

export function classifyWorkItem(
  w: { status: string; dueDate: Date; active: boolean },
  now: Date = new Date()
) {
  const isOpen = isWorkItemOpen(w);
  const daysLeft = diffISTCalendarDays(now, w.dueDate);
  const isOverdue = isOpen && daysLeft < 0;
  const isDueToday = isOpen && daysLeft === 0;

  let dueBucket: DueStatusBucket | "completed";
  if (!isOpen) dueBucket = "completed";
  else if (daysLeft < 0) dueBucket = "overdue";
  else if (daysLeft <= DUE_SOON_WINDOW_DAYS) dueBucket = "due_soon";
  else dueBucket = "on_track";

  return {
    isOpen,
    daysLeft,
    isOverdue,
    isDueToday,
    dueBucket,
  };
}

export function isMeetingTodayIST(
  m: { date: string; status: string; active: boolean },
  now: Date = new Date()
): boolean {
  return (
    m.active && m.status !== "Cancelled" && m.date === getTodayISTDateString(now)
  );
}

export function classifyMeeting(
  m: { date: string; scheduledAt: Date; status: string; active: boolean },
  now: Date = new Date()
) {
  const todayIST = getTodayISTDateString(now);
  const isToday = m.active && m.date === todayIST;
  const isNonCancelledToday = isToday && m.status !== "Cancelled";

  let todayBucket: TodayMeetingBucket | null = null;
  if (isNonCancelledToday) {
    if (m.status === "Completed") {
      todayBucket = "completed";
    } else if (m.scheduledAt.getTime() >= now.getTime()) {
      todayBucket = "upcoming";
    } else {
      todayBucket = "time_passed_unmarked";
    }
  }

  const isRemainingToday = isNonCancelledToday && m.status === "Scheduled";
  const isFutureScheduled =
    m.active &&
    m.status === "Scheduled" &&
    m.scheduledAt.getTime() >= now.getTime();

  return {
    isToday,
    isNonCancelledToday,
    todayBucket,
    isRemainingToday,
    isFutureScheduled,
  };
}

// Order: 1 Overdue / Compliance Payment Pending, 2 Hearing within ALERT_HEARING_DAYS, 3 Meeting within ALERT_MEETING_HOURS, 4 File pending > ALERT_FILE_PENDING_DAYS.
// Paid (not sent) and Sent payment items are surfaced separately as notices and are NOT counted in alert totals.
export function evaluateAlerts(input: DashboardRecordsInput): SystemAlert[] {
  const { alerts: rules } = getConfig();
  const now = input.now ?? new Date();
  const list: SystemAlert[] = [];

  for (const c of input.courtCases) {
    if (!c.active) continue;

    // Pending compliance payments always appear in Secretary's alerts
    if (c.paymentStatus === "Pending") {
      list.push({
        id: `alert-payment-${c.id}`,
        rule: "COMPLIANCE_PAYMENT_PENDING",
        severityRank: 1,
        tone: "red",
        entityType: "CourtCase",
        entityId: c.id,
        title: c.caseNumber,
        message: `Compliance payment of ${formatAmountINR(c.complianceAmount)} pending (${c.courtNumber}).`,
        meta: c.rejectionRemark
          ? `Returned by advocate: ${c.rejectionRemark}`
          : "Compliance payment pending",
        deadlineLabel: "Payment pending",
        urgencyScore: 1500,
        paymentUrl: buildCompliancePaymentUrl(c.id),
        complianceAmount: c.complianceAmount ?? null,
      });
    }

    if (!isCourtCasePending(c)) continue;
    const daysLeft = diffISTCalendarDays(now, c.hearingDate);
    if (daysLeft < 0) {
      const overdue = Math.abs(daysLeft);
      list.push({
        id: `alert-case-${c.id}`,
        rule: "OVERDUE",
        severityRank: 1,
        tone: "red",
        entityType: "CourtCase",
        entityId: c.id,
        title: c.caseNumber,
        message: `Hearing date ${formatDateIST(c.hearingDate)} passed ${overdue} day(s) ago (${c.status}).`,
        meta: c.courtNumber,
        deadlineLabel: `Overdue ${overdue}d`,
        urgencyScore: 1000 + overdue,
      });
    } else if (daysLeft <= rules.hearingDays) {
      list.push({
        id: `alert-case-${c.id}`,
        rule: "HEARING_SOON",
        severityRank: 2,
        tone: "amber",
        entityType: "CourtCase",
        entityId: c.id,
        title: c.caseNumber,
        message:
          daysLeft === 0
            ? `Hearing today (${formatDateIST(c.hearingDate)}) in ${c.courtNumber}.`
            : `Hearing in ${daysLeft} day(s) (${formatDateIST(c.hearingDate)}) in ${c.courtNumber}.`,
        meta: c.status,
        deadlineLabel: daysLeft === 0 ? "Today" : `In ${daysLeft}d`,
        urgencyScore: 500 - daysLeft,
      });
    }
  }

  for (const f of input.files) {
    if (!f.active) continue;
    const daysLeft = diffISTCalendarDays(now, f.dueDate);
    const daysPending = getFileDaysInStageIST(f.stageEnteredAt, now);

    if (daysLeft < 0) {
      const overdue = Math.abs(daysLeft);
      list.push({
        id: `alert-file-${f.id}`,
        rule: "OVERDUE",
        severityRank: 1,
        tone: "red",
        entityType: "FileRecord",
        entityId: f.id,
        title: `${f.fileNumber} — ${f.subject}`,
        message: `Overdue by ${overdue} day(s); at ${f.currentStage} (${daysPending}d).`,
        meta: f.urgent ? `${f.department.name} | Urgent` : f.department.name,
        deadlineLabel: `Overdue ${overdue}d`,
        urgencyScore: 1000 + overdue + (f.urgent ? 50 : 0),
      });
    } else if (daysPending > rules.filePendingDays) {
      list.push({
        id: `alert-file-${f.id}`,
        rule: "FILE_PENDING_LONG",
        severityRank: 4,
        tone: "amber",
        entityType: "FileRecord",
        entityId: f.id,
        title: `${f.fileNumber} — ${f.subject}`,
        message: `Pending ${daysPending} days at ${f.currentStage} (threshold ${rules.filePendingDays} days).`,
        meta: f.urgent ? `${f.department.name} | Urgent` : f.department.name,
        deadlineLabel: `Pending ${daysPending}d`,
        urgencyScore: 100 + daysPending + (f.urgent ? 50 : 0),
      });
    }
  }

  for (const m of input.meetings) {
    if (!m.active || m.status !== "Scheduled") continue;
    const hoursUntil = diffHours(now, m.scheduledAt);
    if (hoursUntil >= 0 && hoursUntil <= rules.meetingHours) {
      const timeText =
        hoursUntil < 1
          ? `in ${Math.max(1, Math.round(hoursUntil * 60))} min`
          : `in ${Math.max(1, Math.round(hoursUntil))} hr(s)`;
      list.push({
        id: `alert-meeting-${m.id}`,
        rule: "MEETING_SOON",
        severityRank: 3,
        tone: "amber",
        entityType: "Meeting",
        entityId: m.id,
        title: m.title,
        message: `Starts ${timeText} (${m.date}, ${formatTime12hIST(m.time)}) at ${m.location}.`,
        meta: `Priority: ${m.priority}`,
        deadlineLabel:
          hoursUntil < 1
            ? `In ${Math.max(1, Math.round(hoursUntil * 60))}m`
            : `In ${Math.max(1, Math.round(hoursUntil))}h`,
        urgencyScore: 300 - hoursUntil + (m.priority === "High" ? 50 : 0),
      });
    }
  }

  for (const w of input.workItems) {
    if (!isWorkItemOpen(w)) continue;
    const daysLeft = diffISTCalendarDays(now, w.dueDate);
    if (daysLeft < 0) {
      const overdue = Math.abs(daysLeft);
      list.push({
        id: `alert-work-${w.id}`,
        rule: "OVERDUE",
        severityRank: 1,
        tone: "red",
        entityType: "WorkItem",
        entityId: w.id,
        title: w.title,
        message: `Overdue by ${overdue} day(s); owner ${w.owner} (${w.status}).`,
        meta: w.department.name,
        deadlineLabel: `Overdue ${overdue}d`,
        urgencyScore: 1000 + overdue,
      });
    }
  }

  list.sort((a, b) => {
    if (a.severityRank !== b.severityRank) {
      return a.severityRank - b.severityRank;
    }
    return b.urgencyScore - a.urgencyScore;
  });

  return list;
}

export function buildPaymentNotices(
  courtCases: DashboardCourtCaseInput[]
): PaymentNotice[] {
  const notices: PaymentNotice[] = [];

  for (const c of courtCases) {
    if (!c.active) continue;
    if (c.paymentStatus !== "Paid" && c.paymentStatus !== "Sent") continue;

    const currentReport =
      c.documents?.find(
        (d) => d.kind === "COMPLIANCE_REPORT" && d.isCurrent
      ) ?? null;

    notices.push({
      id: `notice-payment-${c.id}`,
      kind:
        c.paymentStatus === "Paid" ? "PAID_NOT_SENT" : "SENT_AWAITING_APPROVAL",
      caseId: c.id,
      caseNumber: c.caseNumber,
      courtNumber: c.courtNumber,
      complianceAmount: c.complianceAmount ?? null,
      paymentReference: c.paymentReference ?? null,
      paidOnIST: c.paidOn ? formatDateTimeIST(c.paidOn) : null,
      paidByName: c.paidBy?.name ?? null,
      sentOnIST: c.sentOn ? formatDateTimeIST(c.sentOn) : null,
      sentByName: c.sentBy?.name ?? null,
      reportDocumentId: currentReport?.id ?? null,
      reportNumber: currentReport?.reportNumber ?? null,
      reportDownloadUrl: currentReport
        ? `/api/documents/${currentReport.id}/download`
        : null,
    });
  }

  // Show Paid (action needed: Send) before Sent (awaiting advocate approval)
  notices.sort((a, b) => {
    if (a.kind !== b.kind) {
      return a.kind === "PAID_NOT_SENT" ? -1 : 1;
    }
    return a.caseNumber.localeCompare(b.caseNumber);
  });

  return notices;
}

function buildPieStatus(input: DashboardRecordsInput, now: Date) {
  let overdue = 0;
  let dueSoon = 0;
  let onTrack = 0;

  function classify(daysLeft: number) {
    if (daysLeft < 0) overdue += 1;
    else if (daysLeft <= DUE_SOON_WINDOW_DAYS) dueSoon += 1;
    else onTrack += 1;
  }

  for (const c of input.courtCases) {
    if (!isCourtCasePending(c)) continue;
    classify(diffISTCalendarDays(now, c.hearingDate));
  }

  for (const f of input.files) {
    if (!f.active) continue;
    classify(diffISTCalendarDays(now, f.dueDate));
  }

  for (const w of input.workItems) {
    if (!isWorkItemOpen(w)) continue;
    classify(diffISTCalendarDays(now, w.dueDate));
  }

  const total = overdue + dueSoon + onTrack;
  return {
    overdue,
    dueSoon,
    onTrack,
    total,
    summaryLine: `${overdue} of ${total} active items are overdue.`,
  };
}

function priorityRank(priority: string): number {
  if (priority === "High") return 0;
  if (priority === "Medium") return 1;
  return 2;
}

function caseStatusRank(status: string): number {
  if (status === "Compliance") return 0;
  if (status === "Conditional Appearance") return 1;
  if (status === "Counter-affidavit") return 2;
  return 3;
}

function buildPeriodSummary(
  input: DashboardRecordsInput,
  now: Date,
  period: "today" | "tomorrow" | "week"
): PeriodSummaryBlock {
  const { alerts: rules } = getConfig();
  const todayStr = getTodayISTDateString(now);
  const tomorrowStr = addDaysToISTDateString(todayStr, 1);
  const weekEndStr = addDaysToISTDateString(todayStr, 6);

  const startStr = period === "tomorrow" ? tomorrowStr : todayStr;
  const endStr =
    period === "today"
      ? todayStr
      : period === "tomorrow"
        ? tomorrowStr
        : weekEndStr;

  const inRange = (dateStr: string) => dateStr >= startStr && dateStr <= endStr;

  const label =
    period === "today"
      ? "Today"
      : period === "tomorrow"
        ? "Tomorrow"
        : "This week";
  const dateRangeText =
    startStr === endStr ? startStr : `${startStr} to ${endStr}`;

  const meetings = input.meetings
    .filter((m) => m.active && m.status !== "Cancelled" && inRange(m.date))
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      if (a.time !== b.time) return a.time.localeCompare(b.time);
      return priorityRank(a.priority) - priorityRank(b.priority);
    })
    .map<PeriodSummaryItem>((m) => ({
      id: `sum-m-${period}-${m.id}`,
      entityType: "Meeting",
      entityId: m.id,
      title: m.title,
      detail: `${period === "week" ? `${m.date} ` : ""}${formatTime12hIST(m.time)} - ${m.location}`,
      tag: m.priority,
      tone:
        m.priority === "High"
          ? "red"
          : m.priority === "Medium"
            ? "amber"
            : "neutral",
    }));

  const courtCases = input.courtCases
    .filter(
      (c) => isCourtCasePending(c) && inRange(toISTDateString(c.hearingDate))
    )
    .sort((a, b) => {
      const da = toISTDateString(a.hearingDate);
      const db = toISTDateString(b.hearingDate);
      if (da !== db) return da.localeCompare(db);
      return caseStatusRank(a.status) - caseStatusRank(b.status);
    })
    .map<PeriodSummaryItem>((c) => {
      const dateStr = toISTDateString(c.hearingDate);
      return {
        id: `sum-c-${period}-${c.id}`,
        entityType: "CourtCase",
        entityId: c.id,
        title: c.caseNumber,
        detail: `${c.courtNumber}${period === "week" ? ` (${formatDateIST(c.hearingDate)})` : ""}`,
        tag: dateStr === todayStr ? "Today" : c.status,
        tone:
          c.status === "Compliance" || dateStr === todayStr ? "red" : "amber",
      };
    });

  const dayOffsetForPending = period === "tomorrow" ? 1 : 0;
  const files = input.files
    .filter((f) => {
      if (!f.active) return false;
      const dueStr = toISTDateString(f.dueDate);
      const pendingDays =
        getFileDaysInStageIST(f.stageEnteredAt, now) + dayOffsetForPending;
      return inRange(dueStr) || pendingDays > rules.filePendingDays;
    })
    .sort((a, b) => {
      const aDueIn = inRange(toISTDateString(a.dueDate)) ? 0 : 1;
      const bDueIn = inRange(toISTDateString(b.dueDate)) ? 0 : 1;
      if (aDueIn !== bDueIn) return aDueIn - bDueIn;
      if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
      return (
        getFileDaysInStageIST(b.stageEnteredAt, now) -
        getFileDaysInStageIST(a.stageEnteredAt, now)
      );
    })
    .map<PeriodSummaryItem>((f) => {
      const dueStr = toISTDateString(f.dueDate);
      const pendingDays =
        getFileDaysInStageIST(f.stageEnteredAt, now) + dayOffsetForPending;
      const dueInPeriod = inRange(dueStr);
      const tag = dueInPeriod
        ? dueStr === todayStr
          ? "Due today"
          : dueStr === tomorrowStr
            ? "Due tomorrow"
            : `Due ${formatDateIST(f.dueDate)}`
        : `Pending ${pendingDays}d`;
      return {
        id: `sum-f-${period}-${f.id}`,
        entityType: "FileRecord",
        entityId: f.id,
        title: `${f.fileNumber} - ${f.subject}`,
        detail: `${f.department.name} | ${f.currentStage}`,
        tag,
        tone: f.urgent || dueStr === todayStr ? "red" : "amber",
      };
    });

  const workItems = input.workItems
    .filter((w) => isWorkItemOpen(w) && inRange(toISTDateString(w.dueDate)))
    .sort((a, b) =>
      toISTDateString(a.dueDate).localeCompare(toISTDateString(b.dueDate))
    )
    .map<PeriodSummaryItem>((w) => {
      const dueStr = toISTDateString(w.dueDate);
      return {
        id: `sum-w-${period}-${w.id}`,
        entityType: "WorkItem",
        entityId: w.id,
        title: w.title,
        detail: `${w.department.name} - ${w.owner}`,
        tag: dueStr === todayStr ? "Due today" : formatDateIST(w.dueDate),
        tone: dueStr === todayStr ? "red" : "amber",
      };
    });

  return {
    label,
    dateRangeText,
    counts: {
      meetings: meetings.length,
      courtCases: courtCases.length,
      files: files.length,
      workItems: workItems.length,
      total:
        meetings.length + courtCases.length + files.length + workItems.length,
    },
    meetings,
    courtCases,
    files,
    workItems,
  };
}

function buildNeedYouToday(
  input: DashboardRecordsInput,
  now: Date
): {
  todayItems: NeedYouTodayItem[];
  overdueItems: NeedYouTodayItem[];
  completedToday: NeedYouTodayItem[];
} {
  const todayMeetings: NeedYouTodayItem[] = [];
  const todayDeadlines: NeedYouTodayItem[] = [];
  const overdueItems: NeedYouTodayItem[] = [];
  const completedToday: NeedYouTodayItem[] = [];

  for (const m of input.meetings) {
    const cls = classifyMeeting(m, now);
    if (!cls.isNonCancelledToday) continue;

    if (cls.todayBucket === "completed") {
      completedToday.push({
        id: `nyt-m-done-${m.id}`,
        entityType: "Meeting",
        entityId: m.id,
        group: "completed_today",
        timeLabel: formatTime12hIST(m.time).replace(" IST", ""),
        title: m.title,
        subtitle: m.location,
        categoryLabel: "Meeting",
        statusTag: "Completed",
        tone: "green",
        sortOrder: m.scheduledAt.getTime(),
      });
    } else {
      todayMeetings.push({
        id: `nyt-m-${m.id}`,
        entityType: "Meeting",
        entityId: m.id,
        group: "today_schedule",
        timeLabel: formatTime12hIST(m.time).replace(" IST", ""),
        title: m.title,
        subtitle: m.location,
        categoryLabel: "Meeting",
        statusTag:
          cls.todayBucket === "time_passed_unmarked"
            ? "Time passed"
            : m.priority === "High"
              ? "High priority"
              : undefined,
        tone:
          cls.todayBucket === "time_passed_unmarked"
            ? "amber"
            : m.priority === "High"
              ? "red"
              : "neutral",
        sortOrder: m.scheduledAt.getTime(),
      });
    }
  }

  todayMeetings.sort((a, b) => a.sortOrder - b.sortOrder);
  completedToday.sort((a, b) => a.sortOrder - b.sortOrder);

  for (const c of input.courtCases) {
    const cls = classifyCourtCase(c, now);
    if (!cls.isPending) continue;

    if (cls.isHearingToday) {
      todayDeadlines.push({
        id: `nyt-c-today-${c.id}`,
        entityType: "CourtCase",
        entityId: c.id,
        group: "today_schedule",
        timeLabel: "Today",
        title: c.caseNumber,
        subtitle: `${c.courtNumber} · ${c.status}`,
        categoryLabel:
          c.status === "Compliance" ? "Compliance due" : "Court hearing",
        statusTag:
          c.paymentStatus === "Pending"
            ? "Pay due"
            : c.status === "Compliance"
              ? "Compliance"
              : undefined,
        tone: c.status === "Compliance" ? "red" : "amber",
        sortOrder: 100 + caseStatusRank(c.status),
      });
    } else if (cls.isOverdue) {
      const daysOverdue = Math.abs(cls.daysLeft);
      overdueItems.push({
        id: `nyt-c-over-${c.id}`,
        entityType: "CourtCase",
        entityId: c.id,
        group: "critical_overdue",
        timeLabel: `Overdue ${daysOverdue}d`,
        title: c.caseNumber,
        subtitle: `${c.courtNumber} · ${c.status}`,
        categoryLabel:
          c.status === "Compliance" ? "Compliance" : "Court case",
        statusTag: c.paymentStatus === "Pending" ? "Pay due" : c.status,
        tone: "red",
        sortOrder: -(
          1000 +
          daysOverdue * 10 +
          (c.status === "Compliance" ? 50 : 0)
        ),
      });
    }
  }

  for (const f of input.files) {
    if (!f.active) continue;
    const cls = classifyFileRecord(f, now);

    if (cls.isDueToday) {
      todayDeadlines.push({
        id: `nyt-f-today-${f.id}`,
        entityType: "FileRecord",
        entityId: f.id,
        group: "today_schedule",
        timeLabel: "Today",
        title: f.subject,
        subtitle: `${f.fileNumber} · ${f.currentStage}`,
        categoryLabel: "File due",
        statusTag: f.urgent ? "Urgent" : undefined,
        tone: f.urgent ? "red" : "amber",
        sortOrder: 200 + (f.urgent ? 0 : 10),
      });
    } else if (cls.isOverdue) {
      const daysOverdue = Math.abs(cls.daysLeft);
      overdueItems.push({
        id: `nyt-f-over-${f.id}`,
        entityType: "FileRecord",
        entityId: f.id,
        group: "critical_overdue",
        timeLabel: `Overdue ${daysOverdue}d`,
        title: f.subject,
        subtitle: `${f.fileNumber} · ${f.currentStage}`,
        categoryLabel: "File",
        statusTag: f.urgent ? "Urgent" : undefined,
        tone: "red",
        sortOrder: -(1000 + daysOverdue * 10 + (f.urgent ? 80 : 0)),
      });
    }
  }

  for (const w of input.workItems) {
    const cls = classifyWorkItem(w, now);
    if (!cls.isOpen) continue;

    if (cls.isDueToday) {
      todayDeadlines.push({
        id: `nyt-w-today-${w.id}`,
        entityType: "WorkItem",
        entityId: w.id,
        group: "today_schedule",
        timeLabel: "Today",
        title: w.title,
        subtitle: `${w.department.name} · ${w.owner}`,
        categoryLabel: "Work item",
        statusTag: w.status === "Pending Approval" ? "Approval" : undefined,
        tone: w.status === "Pending Approval" ? "amber" : "neutral",
        sortOrder: 300,
      });
    } else if (cls.isOverdue) {
      const daysOverdue = Math.abs(cls.daysLeft);
      overdueItems.push({
        id: `nyt-w-over-${w.id}`,
        entityType: "WorkItem",
        entityId: w.id,
        group: "critical_overdue",
        timeLabel: `Overdue ${daysOverdue}d`,
        title: w.title,
        subtitle: `${w.department.name} · ${w.owner}`,
        categoryLabel: "Work item",
        statusTag: w.status === "Pending Approval" ? "Approval" : undefined,
        tone: "red",
        sortOrder: -(1000 + daysOverdue * 10),
      });
    }
  }

  todayDeadlines.sort((a, b) => a.sortOrder - b.sortOrder);
  overdueItems.sort((a, b) => a.sortOrder - b.sortOrder);

  return {
    todayItems: [...todayMeetings, ...todayDeadlines],
    overdueItems,
    completedToday,
  };
}

export function buildSecretaryDashboardData(
  input: DashboardRecordsInput,
  asOfOverride: string | null = null
) {
  const now = input.now ?? new Date();
  const todayIST = getTodayISTDateString(now);
  const config = getConfig();

  const pie = buildPieStatus(input, now);
  const alerts = evaluateAlerts({ ...input, now });
  const paymentNotices = buildPaymentNotices(input.courtCases);

  // Court cases metrics (mutually exclusive buckets over pending cases; Disposed excluded)
  const activeCases = input.courtCases.filter((c) => c.active);
  let pendingCourtCases = 0;
  let disposedCourtCases = 0;
  let hearingsToday = 0;
  let hearingsNext7ExclToday = 0;
  let overdueCasesCount = 0;
  let otherPendingCases = 0;
  let complianceCases = 0;

  let pendingPaymentCount = 0;
  let paidNotSentCount = 0;
  let sentAwaitingApprovalCount = 0;
  let approvedPaymentCount = 0;

  for (const c of activeCases) {
    if (c.paymentStatus === "Pending") pendingPaymentCount += 1;
    else if (c.paymentStatus === "Paid") paidNotSentCount += 1;
    else if (c.paymentStatus === "Sent") sentAwaitingApprovalCount += 1;
    else if (c.paymentStatus === "Approved") approvedPaymentCount += 1;

    const cls = classifyCourtCase(c, now);
    if (!cls.isPending) {
      disposedCourtCases += 1;
      continue;
    }
    pendingCourtCases += 1;
    if (c.status === "Compliance") complianceCases += 1;
    if (cls.bucket === "overdue") overdueCasesCount += 1;
    else if (cls.bucket === "hearing_today") hearingsToday += 1;
    else if (cls.bucket === "hearing_next_7d") hearingsNext7ExclToday += 1;
    else if (cls.bucket === "other_pending") otherPendingCases += 1;
  }
  const hearingsNext7Days = hearingsToday + hearingsNext7ExclToday;

  // Meetings metrics (today's non-cancelled mutually exclusive buckets)
  const activeMeetings = input.meetings.filter((m) => m.active);
  let meetingsTodayCompleted = 0;
  let meetingsTodayUpcoming = 0;
  let meetingsTodayTimePassed = 0;
  let meetingsTodayHighPriority = 0;
  let upcomingTotalScheduled = 0;
  let cancelledMeetingsTotal = 0;

  const futureTodayMeetings: DashboardRecordsInput["meetings"] = [];
  const futureAllMeetings: DashboardRecordsInput["meetings"] = [];

  for (const m of activeMeetings) {
    if (m.status === "Cancelled") {
      cancelledMeetingsTotal += 1;
      continue;
    }
    const cls = classifyMeeting(m, now);
    if (cls.isNonCancelledToday) {
      if (m.priority === "High") meetingsTodayHighPriority += 1;
      if (cls.todayBucket === "completed") meetingsTodayCompleted += 1;
      else if (cls.todayBucket === "upcoming") {
        meetingsTodayUpcoming += 1;
        futureTodayMeetings.push(m);
      } else if (cls.todayBucket === "time_passed_unmarked") {
        meetingsTodayTimePassed += 1;
      }
    }
    if (cls.isFutureScheduled) {
      upcomingTotalScheduled += 1;
      futureAllMeetings.push(m);
    }
  }

  futureTodayMeetings.sort(
    (a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime()
  );
  futureAllMeetings.sort(
    (a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime()
  );
  const nextMeetingRaw = futureTodayMeetings[0] ?? futureAllMeetings[0] ?? null;
  const meetingsTodayCount =
    meetingsTodayCompleted + meetingsTodayUpcoming + meetingsTodayTimePassed;
  const meetingsTodayRemaining =
    meetingsTodayUpcoming + meetingsTodayTimePassed;

  // File tracking metrics
  const activeFiles = input.files.filter((f) => f.active);
  let overdueFilesCount = 0;
  let dueSoonFilesCount = 0;
  let onTrackFilesCount = 0;
  let dueTodayFilesCount = 0;
  let urgentFilesCount = 0;
  let stalledFilesCount = 0;
  let atSecretaryFilesCount = 0;

  for (const f of activeFiles) {
    const cls = classifyFileRecord(f, now);
    if (cls.dueBucket === "overdue") overdueFilesCount += 1;
    else if (cls.dueBucket === "due_soon") dueSoonFilesCount += 1;
    else onTrackFilesCount += 1;

    if (cls.isDueToday) dueTodayFilesCount += 1;
    if (f.urgent) urgentFilesCount += 1;
    if (cls.isPendingTooLong) stalledFilesCount += 1;
    if (cls.isAtSecretary) atSecretaryFilesCount += 1;
  }

  // Work items metrics
  const activeWorkItems = input.workItems.filter((w) => w.active);
  let openWorkItemsCount = 0;
  let completedWorkItemsCount = 0;
  let overdueWorkCount = 0;
  let dueSoonWorkCount = 0;
  let onTrackWorkCount = 0;
  let dueTodayWorkCount = 0;
  let pendingApprovalWorkCount = 0;
  let inProgressWorkCount = 0;
  let notStartedWorkCount = 0;

  for (const w of activeWorkItems) {
    const cls = classifyWorkItem(w, now);
    if (!cls.isOpen) {
      completedWorkItemsCount += 1;
      continue;
    }
    openWorkItemsCount += 1;
    if (cls.dueBucket === "overdue") overdueWorkCount += 1;
    else if (cls.dueBucket === "due_soon") dueSoonWorkCount += 1;
    else if (cls.dueBucket === "on_track") onTrackWorkCount += 1;

    if (cls.isDueToday) dueTodayWorkCount += 1;
    if (w.status === "Pending Approval") pendingApprovalWorkCount += 1;
    else if (w.status === "In Progress") inProgressWorkCount += 1;
    else if (w.status === "Not Started") notStartedWorkCount += 1;
  }

  const overdueItemsCount =
    overdueCasesCount + overdueFilesCount + overdueWorkCount;

  const alertGroups = {
    courtCases: alerts.filter((a) => a.entityType === "CourtCase"),
    files: alerts.filter((a) => a.entityType === "FileRecord"),
    meetings: alerts.filter((a) => a.entityType === "Meeting"),
    workItems: alerts.filter((a) => a.entityType === "WorkItem"),
  };

  const filesByStage = SECRETARIAT_STAGES.map((stage) => {
    const inStage = activeFiles.filter((f) => f.currentStage === stage);
    return {
      stage,
      count: inStage.length,
      urgentCount: inStage.filter((f) => f.urgent).length,
      pendingTooLongCount: inStage.filter((f) => isFilePendingTooLong(f, now))
        .length,
    };
  });

  const periodSummary = {
    today: buildPeriodSummary(input, now, "today"),
    tomorrow: buildPeriodSummary(input, now, "tomorrow"),
    week: buildPeriodSummary(input, now, "week"),
  };

  const needYouToday = buildNeedYouToday(input, now);

  const allModulesTotal =
    pendingCourtCases +
    meetingsTodayRemaining +
    activeFiles.length +
    openWorkItemsCount;

  const distributions: Record<"all" | ExecutiveModuleKey, ModuleDistribution> = {
    all: {
      id: "all",
      title: "All Modules",
      subtitle: "Uniquely counted open operational items across modules",
      inclusionNote:
        "Counts pending court cases, today's remaining (scheduled) meetings, active files, and open work items. Excludes disposed cases, completed/cancelled meetings, and completed work items.",
      total: allModulesTotal,
      slices: [
        {
          key: "files",
          label: "Active files",
          value: activeFiles.length,
          color: "#1b365d",
          href: "/dashboard/secretary/files",
          description: "All active Secretariat files currently in movement",
        },
        {
          key: "courtCases",
          label: "Pending court cases",
          value: pendingCourtCases,
          color: "#475569",
          href: "/dashboard/secretary/court-cases?scope=pending",
          description: "Active court cases with status other than Disposed",
        },
        {
          key: "workItems",
          label: "Open work items",
          value: openWorkItemsCount,
          color: "#0f766e",
          href: "/dashboard/secretary/work-items?scope=open",
          description: "Active work items not yet marked Completed",
        },
        {
          key: "meetings",
          label: "Today's remaining meetings",
          value: meetingsTodayRemaining,
          color: "#b45309",
          href: "/dashboard/secretary/meetings?range=today&status=Scheduled",
          description: `Scheduled non-cancelled meetings on ${formatDateIST(now)} (IST)`,
        },
      ],
    },
    courtCases: {
      id: "courtCases",
      title: "Court Cases",
      subtitle: "Pending court cases by hearing schedule (excludes disposed)",
      inclusionNote: `${pendingCourtCases} pending case(s) split into mutually exclusive hearing buckets. ${disposedCourtCases} disposed case(s) excluded.`,
      total: pendingCourtCases,
      slices: [
        {
          key: "overdue",
          label: "Overdue",
          value: overdueCasesCount,
          color: "#b91c1c",
          href: "/dashboard/secretary/court-cases?scope=pending&overdue=true",
          description: "Pending cases whose hearing date has passed (IST)",
        },
        {
          key: "hearing_today",
          label: "Hearing today",
          value: hearingsToday,
          color: "#b45309",
          href: "/dashboard/secretary/court-cases?scope=pending&datePreset=today",
          description: "Pending cases scheduled for hearing today (IST)",
        },
        {
          key: "hearing_next_7d",
          label: "Next 7 days (excl. today)",
          value: hearingsNext7ExclToday,
          color: "#1b365d",
          href: "/dashboard/secretary/court-cases?scope=pending&datePreset=next7_excl_today",
          description: "Pending cases with hearings in 1 to 7 days",
        },
        {
          key: "other_pending",
          label: "Other pending",
          value: otherPendingCases,
          color: "#15803d",
          href: "/dashboard/secretary/court-cases?scope=pending&bucket=other_pending",
          description: "Pending cases with hearings more than 7 days away",
        },
      ],
      supplementary: [
        {
          label: "Compliance",
          value: complianceCases,
          tone: complianceCases > 0 ? "red" : "neutral",
          href: "/dashboard/secretary/court-cases?scope=pending&status=Compliance",
        },
        {
          label: "Pending payment",
          value: pendingPaymentCount,
          tone: pendingPaymentCount > 0 ? "red" : "neutral",
          href: "/dashboard/payments?paymentStatus=Pending",
        },
        {
          label: "Disposed cases",
          value: disposedCourtCases,
          tone: "green",
          href: "/dashboard/secretary/court-cases?scope=disposed",
        },
      ],
    },
    meetings: {
      id: "meetings",
      title: "Meetings",
      subtitle: `Today's non-cancelled meetings (${formatDateIST(now)} IST)`,
      inclusionNote:
        "Categorizes today's non-cancelled meetings by completion and scheduled IST time. Cancelled meetings are excluded.",
      total: meetingsTodayCount,
      slices: [
        {
          key: "upcoming",
          label: "Upcoming today",
          value: meetingsTodayUpcoming,
          color: "#1b365d",
          href: "/dashboard/secretary/meetings?range=today&timeBucket=upcoming",
          description: "Scheduled meetings later today (IST)",
        },
        {
          key: "time_passed_unmarked",
          label: "Scheduled time passed (unmarked)",
          value: meetingsTodayTimePassed,
          color: "#b45309",
          href: "/dashboard/secretary/meetings?range=today&timeBucket=time_passed_unmarked",
          description:
            "Scheduled today with start time passed but not yet marked Completed",
        },
        {
          key: "completed",
          label: "Completed today",
          value: meetingsTodayCompleted,
          color: "#15803d",
          href: "/dashboard/secretary/meetings?range=today&status=Completed",
          description: "Meetings marked Completed today",
        },
      ],
      supplementary: [
        {
          label: "High priority today",
          value: meetingsTodayHighPriority,
          tone: meetingsTodayHighPriority > 0 ? "red" : "neutral",
          href: "/dashboard/secretary/meetings?range=today&priority=High",
        },
        {
          label: "All upcoming",
          value: upcomingTotalScheduled,
          tone: "neutral",
          href: "/dashboard/secretary/meetings?range=upcoming&status=Scheduled",
        },
      ],
    },
    files: {
      id: "files",
      title: "File Tracking",
      subtitle: "Active files by due-date status (mutually exclusive)",
      inclusionNote:
        "Every active file is counted exactly once by due date. Urgency and prolonged stage pendency overlap with these buckets and are shown separately.",
      total: activeFiles.length,
      slices: [
        {
          key: "overdue",
          label: "Overdue",
          value: overdueFilesCount,
          color: "#b91c1c",
          href: "/dashboard/secretary/files?dueBucket=overdue",
          description: "Active files past their IST due date",
        },
        {
          key: "due_soon",
          label: `Due within ${DUE_SOON_WINDOW_DAYS} days`,
          value: dueSoonFilesCount,
          color: "#b45309",
          href: "/dashboard/secretary/files?dueBucket=due_soon",
          description: `Active files due today through +${DUE_SOON_WINDOW_DAYS} days`,
        },
        {
          key: "on_track",
          label: "On track",
          value: onTrackFilesCount,
          color: "#15803d",
          href: "/dashboard/secretary/files?dueBucket=on_track",
          description: `Active files due in more than ${DUE_SOON_WINDOW_DAYS} days`,
        },
      ],
      supplementary: [
        {
          label: "Urgent (overlapping)",
          value: urgentFilesCount,
          tone: urgentFilesCount > 0 ? "red" : "neutral",
          href: "/dashboard/secretary/files?urgent=true",
        },
        {
          label: `Pending >${config.alerts.filePendingDays}d (overlapping)`,
          value: stalledFilesCount,
          tone: stalledFilesCount > 0 ? "amber" : "neutral",
          href: "/dashboard/secretary/files?pendingLong=true",
        },
        {
          label: "At Secretary stage",
          value: atSecretaryFilesCount,
          tone: "neutral",
          href: "/dashboard/secretary/files?stage=Secretary",
        },
      ],
    },
    workItems: {
      id: "workItems",
      title: "Work Items",
      subtitle: "Open departmental work items by due date (excludes completed)",
      inclusionNote: `${openWorkItemsCount} open work item(s) counted once by due date. ${completedWorkItemsCount} completed item(s) excluded.`,
      total: openWorkItemsCount,
      slices: [
        {
          key: "overdue",
          label: "Overdue",
          value: overdueWorkCount,
          color: "#b91c1c",
          href: "/dashboard/secretary/work-items?scope=open&dueBucket=overdue",
          description: "Open work items past their IST due date",
        },
        {
          key: "due_soon",
          label: `Due within ${DUE_SOON_WINDOW_DAYS} days`,
          value: dueSoonWorkCount,
          color: "#b45309",
          href: "/dashboard/secretary/work-items?scope=open&dueBucket=due_soon",
          description: `Open work items due today through +${DUE_SOON_WINDOW_DAYS} days`,
        },
        {
          key: "on_track",
          label: "On track",
          value: onTrackWorkCount,
          color: "#15803d",
          href: "/dashboard/secretary/work-items?scope=open&dueBucket=on_track",
          description: `Open work items due in more than ${DUE_SOON_WINDOW_DAYS} days`,
        },
      ],
      supplementary: [
        {
          label: "Pending approval",
          value: pendingApprovalWorkCount,
          tone: pendingApprovalWorkCount > 0 ? "amber" : "neutral",
          href: "/dashboard/secretary/work-items?scope=open&status=Pending%20Approval",
        },
        {
          label: "Completed",
          value: completedWorkItemsCount,
          tone: "green",
          href: "/dashboard/secretary/work-items?scope=completed",
        },
      ],
    },
  };

  const upcomingMeetings = input.meetings.filter(
    (m) => m.active && m.date >= todayIST && m.status !== "Cancelled"
  );

  return {
    asOfIST: formatDateIST(now),
    todayIST,
    asOfOverride,
    generatedAtIST: formatDateTimeIST(new Date()),
    thresholds: config.alerts,
    dueSoonWindowDays: DUE_SOON_WINDOW_DAYS,
    paymentLinkBaseUrl: config.paymentLinkBaseUrl,
    pie,
    summary: {
      pendingCourtCases,
      hearingsNext7Days,
      meetingsToday: meetingsTodayCount,
      urgentFiles: urgentFilesCount,
      overdueItems: overdueItemsCount,
      overdueBreakdown: {
        courtCases: overdueCasesCount,
        files: overdueFilesCount,
        workItems: overdueWorkCount,
      },
    },
    cards: {
      courtCases: {
        pending: pendingCourtCases,
        hearingsToday,
        hearingsNext7Days,
        hearingsNext7ExclToday,
        overdue: overdueCasesCount,
        compliance: complianceCases,
        otherPending: otherPendingCases,
        disposed: disposedCourtCases,
        pendingPayment: pendingPaymentCount,
        paidNotSent: paidNotSentCount,
        sentAwaitingApproval: sentAwaitingApprovalCount,
        approvedPayment: approvedPaymentCount,
      },
      meetings: {
        todayTotal: meetingsTodayCount,
        completedToday: meetingsTodayCompleted,
        remainingToday: meetingsTodayRemaining,
        upcomingToday: meetingsTodayUpcoming,
        timePassedUnmarkedToday: meetingsTodayTimePassed,
        highPriorityToday: meetingsTodayHighPriority,
        upcomingTotal: upcomingTotalScheduled,
        cancelledTotal: cancelledMeetingsTotal,
        nextMeeting: nextMeetingRaw
          ? {
              id: nextMeetingRaw.id,
              title: nextMeetingRaw.title,
              date: nextMeetingRaw.date,
              time: nextMeetingRaw.time,
              timeFormatted: formatTime12hIST(nextMeetingRaw.time).replace(
                " IST",
                ""
              ),
              location: nextMeetingRaw.location,
              priority: nextMeetingRaw.priority,
              isToday: nextMeetingRaw.date === todayIST,
            }
          : null,
      },
      files: {
        activeTotal: activeFiles.length,
        urgent: urgentFilesCount,
        overdue: overdueFilesCount,
        pendingTooLong: stalledFilesCount,
        atSecretary: atSecretaryFilesCount,
        dueToday: dueTodayFilesCount,
        dueSoon: dueSoonFilesCount,
        onTrack: onTrackFilesCount,
      },
      workItems: {
        openTotal: openWorkItemsCount,
        dueToday: dueTodayWorkCount,
        overdue: overdueWorkCount,
        dueSoon: dueSoonWorkCount,
        onTrack: onTrackWorkCount,
        pendingApproval: pendingApprovalWorkCount,
        inProgress: inProgressWorkCount,
        notStarted: notStartedWorkCount,
        completed: completedWorkItemsCount,
      },
    },
    distributions,
    needYouToday,
    alerts,
    paymentNotices,
    alertGroups,
    totalAlerts: alerts.length,
    periodSummary,
    filesByStage,
    courtCases: activeCases.map((c) => {
      const cls = classifyCourtCase(c, now);
      const docs = (c.documents ?? []).map((d) => ({
        id: d.id,
        kind: d.kind,
        originalName: d.originalName,
        mimeType: d.mimeType,
        sizeBytes: d.sizeBytes,
        version: d.version,
        isCurrent: d.isCurrent,
        reportNumber: d.reportNumber,
        uploadedByName: d.uploadedBy?.name ?? "-",
        uploadedAt: d.uploadedAt.toISOString(),
        uploadedAtIST: formatDateTimeIST(d.uploadedAt),
        downloadUrl: `/api/documents/${d.id}/download`,
      }));
      const currentDoc =
        docs.find((d) => d.kind === "CASE_DOCUMENT" && d.isCurrent) ?? null;
      const currentReport =
        docs.find((d) => d.kind === "COMPLIANCE_REPORT" && d.isCurrent) ?? null;

      return {
        id: c.id,
        court_number: c.courtNumber,
        case_number: c.caseNumber,
        contempt_number: c.contemptNumber ?? "",
        rit_number: c.ritNumber ?? "",
        token: c.token ?? "",
        status: c.status,
        hearing_date: toISTDateString(c.hearingDate),
        hearingDateFormattedIST: formatDateIST(c.hearingDate),
        date: toISTDateString(c.hearingDate),
        dateFormattedIST: formatDateIST(c.hearingDate),
        compliance_amount: c.complianceAmount ?? null,
        payment_status: c.paymentStatus ?? "Not due",
        payment_reference: c.paymentReference ?? null,
        paid_on: c.paidOn ? c.paidOn.toISOString() : null,
        paid_on_ist: c.paidOn ? formatDateTimeIST(c.paidOn) : null,
        paid_by_name: c.paidBy?.name ?? null,
        sent_on: c.sentOn ? c.sentOn.toISOString() : null,
        sent_on_ist: c.sentOn ? formatDateTimeIST(c.sentOn) : null,
        sent_by_name: c.sentBy?.name ?? null,
        approved_on: c.approvedOn ? c.approvedOn.toISOString() : null,
        approved_on_ist: c.approvedOn ? formatDateTimeIST(c.approvedOn) : null,
        approved_by_name: c.approvedBy?.name ?? null,
        rejection_remark: c.rejectionRemark ?? null,
        rejected_on_ist: c.rejectedOn ? formatDateTimeIST(c.rejectedOn) : null,
        rejected_by_name: c.rejectedBy?.name ?? null,
        source_channel: c.sourceChannel ?? "web_portal",
        source_label:
          c.sourceChannel === "google_forms"
            ? "Received via Google Form"
            : null,
        payment_url:
          c.paymentStatus === "Pending"
            ? buildCompliancePaymentUrl(c.id)
            : null,
        current_document: currentDoc,
        current_compliance_report: currentReport,
        documents: docs,
        isPending: cls.isPending,
        isOverdue: cls.isOverdue,
        isHearingToday: cls.isHearingToday,
        isHearingNext7Days: cls.isHearingNext7Days,
        isHearingNext7ExclToday: cls.isHearingNext7ExclToday,
        daysLeft: cls.daysLeft,
        bucket: cls.bucket,
      };
    }),
    meetings: upcomingMeetings.map((m) => ({
      id: m.id,
      title: m.title,
      date: m.date,
      time: m.time,
      location: m.location,
      attendees: m.attendees,
      priority: m.priority,
      notes: m.notes,
      status: m.status,
      isToday: m.date === todayIST,
      todayBucket: classifyMeeting(m, now).todayBucket,
    })),
    files: activeFiles.map((f) => {
      const cls = classifyFileRecord(f, now);
      return {
        id: f.id,
        file_number: f.fileNumber,
        subject: f.subject,
        department_name: f.department.name,
        department_code: f.department.code,
        current_stage: f.currentStage,
        daysPending: cls.daysPending,
        daysLeft: cls.daysLeft,
        urgent: f.urgent,
        due_date: toISTDateString(f.dueDate),
        dueDateFormattedIST: formatDateIST(f.dueDate),
        remarks: f.remarks,
        isPendingTooLong: cls.isPendingTooLong,
        isOverdue: cls.isOverdue,
        dueBucket: cls.dueBucket,
      };
    }),
    workItems: activeWorkItems.map((w) => {
      const cls = classifyWorkItem(w, now);
      return {
        id: w.id,
        title: w.title,
        department_name: w.department.name,
        owner: w.owner,
        status: w.status,
        due_date: toISTDateString(w.dueDate),
        dueDateFormattedIST: formatDateIST(w.dueDate),
        daysLeft: cls.daysLeft,
        isOverdue: cls.isOverdue,
        dueBucket: cls.dueBucket,
      };
    }),
  };
}
