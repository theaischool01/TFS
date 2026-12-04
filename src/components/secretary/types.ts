import type { DetailDrawerItem } from "@/components/DetailHistoryDrawer";
import { formatAmountINR, getExternalSourceLabel } from "@/lib/constants";
import { formatTime12hIST } from "@/lib/datetime";
import type {
  CourtCaseBucket,
  DistributionSlice,
  DueStatusBucket,
  ExecutiveModuleKey,
  ModuleDistribution,
  NeedYouTodayItem,
  PaymentNotice,
  SystemAlert,
  TodayMeetingBucket,
} from "@/lib/alerts";
import type { SerializedDocument } from "@/lib/courtCases";

export type {
  CourtCaseBucket,
  DistributionSlice,
  DueStatusBucket,
  ExecutiveModuleKey,
  ModuleDistribution,
  NeedYouTodayItem,
  PaymentNotice,
  SerializedDocument,
  SystemAlert,
  TodayMeetingBucket,
};

export interface SecretaryCourtCaseRow {
  id: string;
  court_number: string;
  case_number: string;
  contempt_number: string;
  rit_number: string;
  token: string;
  status: string;
  hearing_date: string;
  hearingDateFormattedIST: string;
  date: string;
  dateFormattedIST: string;
  compliance_amount: number | null;
  payment_status: string;
  payment_reference: string | null;
  paid_on: string | null;
  paid_on_ist: string | null;
  paid_by_name: string | null;
  sent_on: string | null;
  sent_on_ist: string | null;
  sent_by_name: string | null;
  approved_on: string | null;
  approved_on_ist: string | null;
  approved_by_name: string | null;
  approval_remark?: string | null;
  rejection_remark: string | null;
  rejected_on_ist: string | null;
  rejected_by_name: string | null;
  source_channel?: string;
  source_label?: string | null;
  payment_url: string | null;
  current_document: SerializedDocument | null;
  current_compliance_report: SerializedDocument | null;
  documents: SerializedDocument[];
  isPending: boolean;
  isOverdue: boolean;
  isHearingToday?: boolean;
  isHearingNext7Days?: boolean;
  isHearingNext7ExclToday?: boolean;
  daysLeft: number;
  bucket?: CourtCaseBucket;
}

export interface SecretaryMeetingRow {
  id: string;
  title: string;
  date: string;
  time: string;
  location: string;
  attendees: string;
  priority: string;
  notes: string;
  status: string;
  isToday: boolean;
  todayBucket?: TodayMeetingBucket | null;
  isRemainingToday?: boolean;
  isFutureScheduled?: boolean;
}

export interface SecretaryFileRow {
  id: string;
  file_number: string;
  subject: string;
  department_name: string;
  department_code?: string;
  current_stage: string;
  daysPending: number;
  daysLeft: number;
  urgent: boolean;
  due_date: string;
  dueDateFormattedIST: string;
  remarks: string;
  isPendingTooLong: boolean;
  isOverdue: boolean;
  isDueToday?: boolean;
  isAtSecretary?: boolean;
  dueBucket?: DueStatusBucket;
}

export interface SecretaryWorkItemRow {
  id: string;
  title: string;
  department_name: string;
  owner: string;
  status: string;
  due_date: string;
  dueDateFormattedIST: string;
  daysLeft: number;
  isOverdue: boolean;
  isOpen?: boolean;
  isDueToday?: boolean;
  dueBucket?: DueStatusBucket | "completed";
}

export interface SecretaryCardsData {
  courtCases: {
    pending: number;
    hearingsToday: number;
    hearingsNext7Days: number;
    hearingsNext7ExclToday: number;
    overdue: number;
    compliance: number;
    otherPending: number;
    disposed: number;
    pendingPayment: number;
    paidNotSent: number;
    sentAwaitingApproval: number;
    approvedPayment: number;
  };
  meetings: {
    todayTotal: number;
    completedToday: number;
    remainingToday: number;
    upcomingToday: number;
    timePassedUnmarkedToday: number;
    highPriorityToday: number;
    upcomingTotal: number;
    cancelledTotal: number;
    nextMeeting: {
      id: string;
      title: string;
      date: string;
      time: string;
      timeFormatted: string;
      location: string;
      priority: string;
      isToday: boolean;
    } | null;
  };
  files: {
    activeTotal: number;
    urgent: number;
    overdue: number;
    pendingTooLong: number;
    atSecretary: number;
    dueToday: number;
    dueSoon: number;
    onTrack: number;
  };
  workItems: {
    openTotal: number;
    dueToday: number;
    overdue: number;
    dueSoon: number;
    onTrack: number;
    pendingApproval: number;
    inProgress: number;
    notStarted: number;
    completed: number;
  };
}

export interface SecretaryDashboardPayload {
  asOfIST: string;
  todayIST: string;
  asOfOverride: string | null;
  generatedAtIST: string;
  thresholds: {
    hearingDays: number;
    filePendingDays: number;
    meetingHours: number;
  };
  dueSoonWindowDays: number;
  paymentLinkBaseUrl: string;
  cards: SecretaryCardsData;
  distributions: Record<"all" | ExecutiveModuleKey, ModuleDistribution>;
  needYouToday: {
    todayItems: NeedYouTodayItem[];
    overdueItems: NeedYouTodayItem[];
    completedToday: NeedYouTodayItem[];
  };
  alerts: SystemAlert[];
  paymentNotices: PaymentNotice[];
  alertGroups: {
    courtCases: SystemAlert[];
    files: SystemAlert[];
    meetings: SystemAlert[];
    workItems: SystemAlert[];
  };
  totalAlerts: number;
  filesByStage: Array<{
    stage: string;
    count: number;
    urgentCount: number;
    pendingTooLongCount: number;
  }>;
  courtCases: SecretaryCourtCaseRow[];
  meetings: SecretaryMeetingRow[];
  files: SecretaryFileRow[];
  workItems: SecretaryWorkItemRow[];
}

export function withAsOf(href: string, asOfParam?: string | null): string {
  if (!asOfParam) return href;
  const separator = href.includes("?") ? "&" : "?";
  return `${href}${separator}asOf=${encodeURIComponent(asOfParam)}`;
}

export function formatDaysLeftLabel(
  daysLeft: number,
  closedLabel?: string
): string {
  if (closedLabel) return closedLabel;
  if (daysLeft < 0) return `Overdue by ${Math.abs(daysLeft)}d`;
  if (daysLeft === 0) return "Today";
  return `${daysLeft}d left`;
}

export function buildCourtCaseDetail(
  c: SecretaryCourtCaseRow
): DetailDrawerItem {
  const fields: Array<{ label: string; value: string }> = [
    { label: "Court Number", value: c.court_number },
    { label: "Case Number", value: c.case_number },
    { label: "Contempt Number", value: c.contempt_number || "-" },
    { label: "RIT No", value: c.rit_number || "-" },
    { label: "Token", value: c.token || "-" },
    { label: "Status", value: c.status },
    {
      label: "Hearing Date (IST)",
      value: `${c.hearingDateFormattedIST || c.dateFormattedIST} (${c.hearing_date || c.date})`,
    },
    {
      label: "Schedule",
      value: formatDaysLeftLabel(
        c.daysLeft,
        !c.isPending ? "Disposed" : undefined
      ),
    },
    { label: "Payment State", value: c.payment_status || "Not due" },
  ];

  if (c.compliance_amount !== null && c.compliance_amount !== undefined) {
    fields.push({
      label: "Compliance Amount",
      value: formatAmountINR(c.compliance_amount),
    });
  }
  if (c.payment_reference) {
    fields.push({ label: "Payment Reference", value: c.payment_reference });
  }
  if (c.paid_on_ist) {
    fields.push({
      label: "Paid On / By",
      value: `${c.paid_on_ist}${c.paid_by_name ? ` (${c.paid_by_name})` : ""}`,
    });
  }
  if (c.sent_on_ist) {
    fields.push({
      label: "Report Sent On / By",
      value: `${c.sent_on_ist}${c.sent_by_name ? ` (${c.sent_by_name})` : ""}`,
    });
  }
  if (c.approved_on_ist) {
    fields.push({
      label: "Approved On / By",
      value: `${c.approved_on_ist}${c.approved_by_name ? ` (${c.approved_by_name})` : ""}`,
    });
  }
  if (c.approval_remark) {
    fields.push({
      label: "Approval Remark",
      value: c.approval_remark,
    });
  }
  if (c.rejection_remark) {
    fields.push({
      label: "Last Rejection Remark",
      value: `${c.rejection_remark}${c.rejected_by_name ? ` — ${c.rejected_by_name}` : ""}`,
    });
  }
  const sourceLabel =
    c.source_label || getExternalSourceLabel(c.source_channel);
  if (sourceLabel) {
    fields.push({
      label: "Source",
      value: sourceLabel,
    });
  }

  return {
    entityType: "CourtCase",
    entityId: c.id,
    title: `Court Case: ${c.case_number}`,
    subtitle: `${c.court_number} · ${c.status}`,
    fields,
  };
}

export function buildMeetingDetail(m: SecretaryMeetingRow): DetailDrawerItem {
  return {
    entityType: "Meeting",
    entityId: m.id,
    title: m.title,
    subtitle: `${m.date} · ${formatTime12hIST(m.time)}`,
    fields: [
      { label: "Date (IST)", value: m.date },
      { label: "Time (IST)", value: formatTime12hIST(m.time) },
      { label: "Location", value: m.location },
      { label: "Attendees", value: m.attendees },
      { label: "Priority", value: m.priority },
      { label: "Status", value: m.status },
      { label: "Notes", value: m.notes || "-" },
    ],
  };
}

export function buildFileDetail(f: SecretaryFileRow): DetailDrawerItem {
  return {
    entityType: "FileRecord",
    entityId: f.id,
    title: `${f.file_number} — ${f.subject}`,
    subtitle: `${f.department_name} · Stage: ${f.current_stage}`,
    fields: [
      { label: "File Number", value: f.file_number },
      { label: "Subject", value: f.subject },
      { label: "Department", value: f.department_name },
      { label: "Current Stage", value: f.current_stage },
      { label: "Days Pending at Stage", value: `${f.daysPending} day(s)` },
      { label: "Urgent", value: f.urgent ? "Yes" : "No" },
      {
        label: "Due Date (IST)",
        value: `${f.dueDateFormattedIST} (${formatDaysLeftLabel(f.daysLeft)})`,
      },
      { label: "Remarks", value: f.remarks || "-" },
    ],
  };
}

export function buildWorkItemDetail(w: SecretaryWorkItemRow): DetailDrawerItem {
  return {
    entityType: "WorkItem",
    entityId: w.id,
    title: w.title,
    subtitle: `${w.department_name} · ${w.status}`,
    fields: [
      { label: "Title", value: w.title },
      { label: "Department", value: w.department_name },
      { label: "Responsible Officer", value: w.owner },
      { label: "Status", value: w.status },
      {
        label: "Due Date (IST)",
        value: `${w.dueDateFormattedIST} (${formatDaysLeftLabel(
          w.daysLeft,
          w.status === "Completed" ? "Completed" : undefined
        )})`,
      },
    ],
  };
}
