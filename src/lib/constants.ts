export const ROLES = [
  "secretary",
  "advocate",
  "assistant",
  "department_user",
  "admin",
] as const;

export type UserRole = (typeof ROLES)[number];

export const ROLE_LABELS: Record<UserRole, string> = {
  secretary: "Finance Secretary",
  advocate: "Advocate",
  assistant: "Personal Assistant",
  department_user: "Department User",
  admin: "Admin",
};

export const COURT_CASE_STATUSES = [
  "Admission",
  "Compliance",
  "Conditional Appearance",
  "Form 1",
  "Form 2",
  "Counter-affidavit",
  "Disposed",
] as const;

export type CourtCaseStatus = (typeof COURT_CASE_STATUSES)[number];

export const PAYMENT_STATUSES = [
  "Not due",
  "Pending",
  "Paid",
  "Sent",
  "Approved",
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const DOCUMENT_KINDS = ["CASE_DOCUMENT", "COMPLIANCE_REPORT"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const SOURCE_CHANNELS = [
  "web_portal",
  "google_forms",
  "whatsapp_simulator",
  "whatsapp_live",
] as const;
export type SourceChannel = (typeof SOURCE_CHANNELS)[number];

export const SOURCE_CHANNEL_LABELS: Record<SourceChannel, string> = {
  web_portal: "Web Portal",
  google_forms: "Received via Google Form",
  whatsapp_simulator: "Received via WhatsApp Simulator",
  whatsapp_live: "Received via WhatsApp",
};

export function getExternalSourceLabel(
  sourceChannel: string | null | undefined
): string | null {
  if (!sourceChannel || sourceChannel === "web_portal") return null;
  return SOURCE_CHANNEL_LABELS[sourceChannel as SourceChannel] ?? null;
}

export const EXTERNAL_SUBMISSION_STATUSES = [
  "IMPORTED",
  "PENDING_REVIEW",
  "REJECTED",
  "FAILED",
] as const;
export type ExternalSubmissionStatus =
  (typeof EXTERNAL_SUBMISSION_STATUSES)[number];

export const SECRETARIAT_STAGES = [
  "Section",
  "Assistant Secretary",
  "Deputy Secretary",
  "Joint Secretary",
  "Additional Secretary",
  "Special Secretary",
  "Secretary",
  "Principal Secretary",
] as const;

export type SecretariatStage = (typeof SECRETARIAT_STAGES)[number];

export const MEETING_STATUSES = ["Scheduled", "Completed", "Cancelled"] as const;
export type MeetingStatus = (typeof MEETING_STATUSES)[number];

export const MEETING_PRIORITIES = ["High", "Medium", "Low"] as const;
export type MeetingPriority = (typeof MEETING_PRIORITIES)[number];

export const WORK_ITEM_STATUSES = [
  "Not Started",
  "In Progress",
  "Pending Approval",
  "Completed",
] as const;
export type WorkItemStatus = (typeof WORK_ITEM_STATUSES)[number];

export const AUDIT_ACTIONS = ["CREATE", "UPDATE", "DELETE"] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_ENTITY_TYPES = [
  "CourtCase",
  "Meeting",
  "FileRecord",
  "WorkItem",
  "User",
  "ExternalSubmission",
] as const;
export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];

export const INTEGRATION_KEYS = [
  "ecourts",
  "highcourt",
  "eoffice",
  "ifmis",
] as const;
export type IntegrationKey = (typeof INTEGRATION_KEYS)[number];

export function isValidRole(value: string): value is UserRole {
  return (ROLES as readonly string[]).includes(value);
}

export function getNextSecretariatStage(
  current: SecretariatStage
): SecretariatStage | null {
  const index = SECRETARIAT_STAGES.indexOf(current);
  if (index < 0 || index >= SECRETARIAT_STAGES.length - 1) {
    return null;
  }
  return SECRETARIAT_STAGES[index + 1];
}

export function formatAmountINR(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) {
    return "-";
  }
  return `Rs. ${new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount)}`;
}
