import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import {
  SECRETARIAT_STAGES,
  type CourtCaseStatus,
  type MeetingPriority,
  type MeetingStatus,
  type PaymentStatus,
  type SecretariatStage,
  type WorkItemStatus,
} from "../src/lib/constants";
import {
  addDaysToISTDateString,
  getTodayISTDateString,
  parseISTDate,
  parseISTDateTime,
  toISTTimeString,
} from "../src/lib/datetime";
import {
  generateComplianceReportNumber,
  generateComplianceReportPdf,
} from "../src/lib/pdf";
import { saveDocumentBuffer } from "../src/lib/storage";

const seedDbUrl = (process.env.DIRECT_URL || process.env.DATABASE_URL || "").trim();
if (!seedDbUrl) {
  console.error("[Seed Refused] DIRECT_URL or DATABASE_URL must be set.");
  process.exit(1);
}

let targetHost = "unknown";
try {
  targetHost = new URL(seedDbUrl).hostname;
} catch {
  console.error("[Seed Refused] Database URL is not a valid PostgreSQL URL.");
  process.exit(1);
}

const isProduction =
  process.env.NODE_ENV === "production" ||
  (process.env.APP_ENV ?? "").toLowerCase() === "production";

if (isProduction && process.env.ALLOW_SEED !== "true") {
  console.error(
    "[Seed Refused] Refusing to seed in production unless ALLOW_SEED=true is explicitly set."
  );
  process.exit(1);
}

const demoPassword = (process.env.SEED_DEMO_PASSWORD ?? "").trim();
if (demoPassword.length < 8) {
  console.error(
    "[Seed Refused] SEED_DEMO_PASSWORD must be set in the environment (at least 8 characters)."
  );
  process.exit(1);
}

const prisma = new PrismaClient({
  datasourceUrl: seedDbUrl,
});

async function main() {
  console.log(`[Seed] Target PostgreSQL host: ${targetHost}`);
  const now = new Date();
  const todayIST = getTodayISTDateString(now);

  await prisma.auditLog.deleteMany();
  await prisma.document.deleteMany();
  await prisma.fileStageHistory.deleteMany();
  await prisma.fileRecord.deleteMany();
  await prisma.workItem.deleteMany();
  await prisma.meeting.deleteMany();
  await prisma.courtCase.deleteMany();
  await prisma.user.deleteMany();
  await prisma.department.deleteMany();

  // 3 synthetic divisions
  const budgetDept = await prisma.department.create({
    data: {
      name: "Budget & Fiscal Policy",
      code: "BUDGET",
      description:
        "State budget preparation, supplementary demands, and FRBM policy.",
    },
  });

  const treasuryDept = await prisma.department.create({
    data: {
      name: "Treasury & Accounts",
      code: "TREASURY",
      description:
        "District treasuries, ways and means, pensions, and accounting.",
    },
  });

  const expenditureDept = await prisma.department.create({
    data: {
      name: "Expenditure & Grants",
      code: "EXPENDITURE",
      description:
        "Budget release orders, capital grants, and centrally sponsored schemes.",
    },
  });

  const departments = [budgetDept, treasuryDept, expenditureDept];

  // 5 users (one per role) with neutral demo names; password loaded from SEED_DEMO_PASSWORD
  const passwordHash = await bcrypt.hash(demoPassword, 10);

  const secretaryUser = await prisma.user.create({
    data: {
      email: "secretary@finance.telangana.gov.in",
      name: "Finance Secretary (Demo)",
      role: "secretary",
      passwordHash,
      active: true,
    },
  });

  const advocateUser = await prisma.user.create({
    data: {
      email: "advocate@finance.telangana.gov.in",
      name: "Government Advocate (Demo)",
      role: "advocate",
      passwordHash,
      active: true,
    },
  });

  const assistantUser = await prisma.user.create({
    data: {
      email: "assistant@finance.telangana.gov.in",
      name: "Personal Assistant (Demo)",
      role: "assistant",
      passwordHash,
      active: true,
    },
  });

  const deptUser = await prisma.user.create({
    data: {
      email: "department@finance.telangana.gov.in",
      name: "Department Officer - Budget (Demo)",
      role: "department_user",
      departmentId: budgetDept.id,
      passwordHash,
      active: true,
    },
  });

  const adminUser = await prisma.user.create({
    data: {
      email: "admin@finance.telangana.gov.in",
      name: "System Administrator (Demo)",
      role: "admin",
      passwordHash,
      active: true,
    },
  });

  const seededUsers = [
    secretaryUser,
    advocateUser,
    assistantUser,
    deptUser,
    adminUser,
  ];

  for (const u of seededUsers) {
    await prisma.auditLog.create({
      data: {
        entityType: "User",
        entityId: u.id,
        action: "CREATE",
        actorId: adminUser.id,
        oldValues: null,
        newValues: JSON.stringify({
          email: u.email,
          name: u.name,
          role: u.role,
          departmentId: u.departmentId,
          active: u.active,
        }),
      },
    });
  }

  // 15 court cases covering all 7 statuses, documents, and compliance payment states
  const courtCaseSeeds: Array<{
    courtNumber: string;
    caseNumber: string;
    contemptNumber?: string;
    ritNumber?: string;
    token?: string;
    status: CourtCaseStatus;
    offsetDays: number;
    previousStatus?: CourtCaseStatus;
    complianceAmount?: number;
    paymentStatus?: PaymentStatus;
    paymentReference?: string;
    withSampleDocument?: boolean;
  }> = [
    {
      courtNumber: "HC Court Hall 1",
      caseNumber: "WP No. 14210/2026",
      ritNumber: "RIT-2026-104",
      token: "TKN-441",
      status: "Admission",
      offsetDays: 0,
      withSampleDocument: true,
    },
    {
      courtNumber: "HC Court Hall 4",
      caseNumber: "WP No. 15804/2026",
      ritNumber: "RIT-2026-119",
      status: "Counter-affidavit",
      offsetDays: 1,
      previousStatus: "Admission",
      withSampleDocument: true,
    },
    {
      courtNumber: "HC Court Hall 7",
      caseNumber: "WA No. 612/2026",
      token: "TKN-509",
      status: "Conditional Appearance",
      offsetDays: 2,
    },
    {
      courtNumber: "HC Court Hall 11",
      caseNumber: "WP No. 16390/2026",
      contemptNumber: "CC No. 412/2026",
      ritNumber: "RIT-2026-205",
      status: "Compliance",
      offsetDays: -2,
      previousStatus: "Counter-affidavit",
      complianceAmount: 250000,
      paymentStatus: "Pending",
      withSampleDocument: true,
    },
    {
      courtNumber: "City Civil Court III",
      caseNumber: "OS No. 318/2025",
      status: "Counter-affidavit",
      offsetDays: -4,
    },
    {
      courtNumber: "HC Court Hall 2",
      caseNumber: "WP No. 17115/2026",
      contemptNumber: "CC No. 518/2026",
      status: "Compliance",
      offsetDays: 3,
      complianceAmount: 175000,
      paymentStatus: "Paid",
      paymentReference: "UTR-TG-2026-88014",
      withSampleDocument: true,
    },
    {
      courtNumber: "HC Court Hall 9",
      caseNumber: "CC No. 892/2026",
      contemptNumber: "CC No. 892/2026",
      status: "Compliance",
      offsetDays: 4,
      complianceAmount: 95000,
      paymentStatus: "Sent",
      paymentReference: "UTR-TG-2026-88029",
      withSampleDocument: true,
    },
    {
      courtNumber: "HC Court Hall 15",
      caseNumber: "WP No. 17940/2026",
      status: "Form 1",
      offsetDays: 6,
    },
    {
      courtNumber: "Supreme Court Hall 5",
      caseNumber: "SLP (C) No. 9821/2025",
      status: "Form 2",
      offsetDays: 10,
    },
    {
      courtNumber: "HC Court Hall 6",
      caseNumber: "WP No. 18102/2026",
      status: "Admission",
      offsetDays: 12,
    },
    {
      courtNumber: "HC Court Hall 12",
      caseNumber: "WP No. 18544/2026",
      status: "Conditional Appearance",
      offsetDays: 15,
    },
    {
      courtNumber: "Commercial Court I",
      caseNumber: "COS No. 74/2025",
      status: "Counter-affidavit",
      offsetDays: 18,
    },
    {
      courtNumber: "HC Court Hall 3",
      caseNumber: "WA No. 745/2026",
      status: "Form 1",
      offsetDays: 21,
    },
    {
      courtNumber: "HC Court Hall 8",
      caseNumber: "WP No. 11022/2025",
      contemptNumber: "CC No. 109/2025",
      status: "Disposed",
      offsetDays: -12,
      previousStatus: "Compliance",
      complianceAmount: 120000,
      paymentStatus: "Approved",
      paymentReference: "UTR-TG-2026-77210",
      withSampleDocument: true,
    },
    {
      courtNumber: "City Civil Court I",
      caseNumber: "EP No. 204/2024",
      status: "Disposed",
      offsetDays: -25,
      previousStatus: "Admission",
    },
  ];

  const sampleCasePdfBuffer = Buffer.from(
    "%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n",
    "utf8"
  );

  for (const item of courtCaseSeeds) {
    const hearingDateStr = addDaysToISTDateString(todayIST, item.offsetDays);
    const hearingDate = parseISTDate(hearingDateStr);
    const paymentStatus: PaymentStatus = item.paymentStatus ?? "Not due";
    const isPaidOrBeyond =
      paymentStatus === "Paid" ||
      paymentStatus === "Sent" ||
      paymentStatus === "Approved";
    const isSentOrBeyond =
      paymentStatus === "Sent" || paymentStatus === "Approved";
    const isApproved = paymentStatus === "Approved";

    const paidOn = isPaidOrBeyond
      ? new Date(now.getTime() - 12 * 60 * 60 * 1000)
      : null;
    const sentOn = isSentOrBeyond
      ? new Date(now.getTime() - 6 * 60 * 60 * 1000)
      : null;
    const approvedOn = isApproved
      ? new Date(now.getTime() - 2 * 60 * 60 * 1000)
      : null;

    const createdCase = await prisma.courtCase.create({
      data: {
        courtNumber: item.courtNumber,
        caseNumber: item.caseNumber,
        contemptNumber: item.contemptNumber ?? null,
        ritNumber: item.ritNumber ?? null,
        token: item.token ?? null,
        status: item.status,
        hearingDate,
        complianceAmount: item.complianceAmount ?? null,
        paymentStatus,
        paymentReference: item.paymentReference ?? null,
        paidOn,
        paidById: paidOn ? secretaryUser.id : null,
        sentOn,
        sentById: sentOn ? secretaryUser.id : null,
        approvedOn,
        approvedById: approvedOn ? advocateUser.id : null,
        active: true,
      },
    });

    if (item.withSampleDocument) {
      const storedPath = await saveDocumentBuffer(
        "court-cases",
        ".pdf",
        sampleCasePdfBuffer
      );
      await prisma.document.create({
        data: {
          courtCaseId: createdCase.id,
          kind: "CASE_DOCUMENT",
          originalName: `${item.caseNumber.replace(/[^\w.-]/g, "_")}_filing.pdf`,
          storedPath,
          mimeType: "application/pdf",
          sizeBytes: sampleCasePdfBuffer.length,
          version: 1,
          isCurrent: true,
          uploadedById: advocateUser.id,
          uploadedAt: new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000),
        },
      });
    }

    if (isPaidOrBeyond && paidOn && item.complianceAmount && item.paymentReference) {
      const reportNumber = generateComplianceReportNumber(paidOn);
      const reportBuf = generateComplianceReportPdf({
        reportNumber,
        courtNumber: createdCase.courtNumber,
        caseNumber: createdCase.caseNumber,
        contemptNumber: createdCase.contemptNumber,
        ritNumber: createdCase.ritNumber,
        token: createdCase.token,
        status: isApproved ? "Compliance" : createdCase.status,
        hearingDate: createdCase.hearingDate,
        complianceAmount: item.complianceAmount,
        paymentReference: item.paymentReference,
        paidOn,
        paidByName: secretaryUser.name,
        generatedAt: paidOn,
      });
      const reportStoredPath = await saveDocumentBuffer(
        "compliance-reports",
        ".pdf",
        reportBuf
      );
      await prisma.document.create({
        data: {
          courtCaseId: createdCase.id,
          kind: "COMPLIANCE_REPORT",
          originalName: `Compliance_Report_${reportNumber}.pdf`,
          storedPath: reportStoredPath,
          mimeType: "application/pdf",
          sizeBytes: reportBuf.length,
          version: 1,
          isCurrent: true,
          reportNumber,
          uploadedById: secretaryUser.id,
          uploadedAt: paidOn,
        },
      });
    }

    const initialStatus = item.previousStatus ?? item.status;
    await prisma.auditLog.create({
      data: {
        entityType: "CourtCase",
        entityId: createdCase.id,
        action: "CREATE",
        actorId: advocateUser.id,
        oldValues: null,
        newValues: JSON.stringify({
          court_number: createdCase.courtNumber,
          case_number: createdCase.caseNumber,
          contempt_number: createdCase.contemptNumber ?? "",
          rit_number: createdCase.ritNumber ?? "",
          token: createdCase.token ?? "",
          status: initialStatus,
          hearing_date: hearingDateStr,
          payment_status: paymentStatus,
        }),
        createdAt: new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000),
      },
    });

    if (item.previousStatus) {
      await prisma.auditLog.create({
        data: {
          entityType: "CourtCase",
          entityId: createdCase.id,
          action: "UPDATE",
          actorId: advocateUser.id,
          oldValues: JSON.stringify({
            court_number: createdCase.courtNumber,
            case_number: createdCase.caseNumber,
            status: item.previousStatus,
            hearing_date: hearingDateStr,
          }),
          newValues: JSON.stringify({
            court_number: createdCase.courtNumber,
            case_number: createdCase.caseNumber,
            status: createdCase.status,
            hearing_date: hearingDateStr,
            payment_status: paymentStatus,
          }),
          createdAt: new Date(now.getTime() - 1 * 24 * 60 * 60 * 1000),
        },
      });
    }
  }

  // 10 meetings relative to current IST date/time
  const in2Hours = new Date(now.getTime() + 2 * 60 * 60 * 1000);
  const in5Hours = new Date(now.getTime() + 5 * 60 * 60 * 1000);
  const in2HoursDate = getTodayISTDateString(in2Hours);
  const in2HoursTime = toISTTimeString(in2Hours);
  const in5HoursDate = getTodayISTDateString(in5Hours);
  const in5HoursTime = toISTTimeString(in5Hours);

  const meetingSeeds: Array<{
    title: string;
    date: string;
    time: string;
    location: string;
    attendees: string;
    priority: MeetingPriority;
    notes: string;
    status: MeetingStatus;
  }> = [
    {
      title: "Pre-Budget Fiscal Consolidation Review",
      date: in2HoursDate,
      time: in2HoursTime,
      location: "Finance Secretary's Chambers, Secretariat",
      attendees:
        "Special Secretary (Budget), Director of Treasuries, Budget Officers",
      priority: "High",
      notes: "Review Q3 revenue receipts vs expenditure ceiling and FRBM targets.",
      status: "Scheduled",
    },
    {
      title: "Weekly Pending Court Cases Briefing",
      date: in5HoursDate,
      time: in5HoursTime,
      location: "Conference Hall B, Finance Wing",
      attendees:
        "Government Advocate (Demo), Joint Secretary (Legal Cell), Additional Secretary",
      priority: "High",
      notes: "Focus on counter-affidavits due this week and compliance orders.",
      status: "Scheduled",
    },
    {
      title: "Morning Treasury Cash Balance Briefing",
      date: todayIST,
      time: "09:00",
      location: "Finance Secretary's Camp Office, Hyderabad",
      attendees: "Special Secretary (Finance), Director of Treasuries & Accounts",
      priority: "Medium",
      notes: "Daily ways and means position reviewed.",
      status: "Completed",
    },
    {
      title: "IFMIS Modernization & Bill Queue Review",
      date: addDaysToISTDateString(todayIST, 1),
      time: "10:30",
      location: "Committee Room 2, 4th Floor Secretariat",
      attendees: "NIC State Informatics Officer, Treasury Wing Officers",
      priority: "High",
      notes: "Review API integration readiness and treasury bill turnaround.",
      status: "Scheduled",
    },
    {
      title: "Capital Expenditure Release Meeting - Irrigation & Roads",
      date: addDaysToISTDateString(todayIST, 1),
      time: "15:00",
      location: "Finance Secretary's Chambers, Secretariat",
      attendees:
        "Special Secretary (Expenditure), Engineering Department Officers",
      priority: "Medium",
      notes: "Assess utilization certificates before releasing Q3 tranches.",
      status: "Scheduled",
    },
    {
      title: "Centrally Sponsored Schemes Matching Grant Review",
      date: addDaysToISTDateString(todayIST, 2),
      time: "11:00",
      location: "Conference Hall A, Secretariat",
      attendees: "Additional Secretary (Grants), Planning Department Liaison",
      priority: "Medium",
      notes: "Reconcile SNA account balances across priority schemes.",
      status: "Scheduled",
    },
    {
      title: "Municipal & Panchayat Grants Release Discussion",
      date: addDaysToISTDateString(todayIST, 3),
      time: "12:00",
      location: "Committee Room 1, Secretariat",
      attendees: "State Finance Commission Cell, Expenditure Officers",
      priority: "Low",
      notes: "Quarterly devolution schedule verification.",
      status: "Scheduled",
    },
    {
      title: "District Treasury Officers Regional Review (Cancelled)",
      date: addDaysToISTDateString(todayIST, 3),
      time: "16:30",
      location: "Video Conference Hall, Secretariat",
      attendees: "All District Treasury Officers, Director of Treasuries",
      priority: "Low",
      notes: "Rescheduled to next month.",
      status: "Cancelled",
    },
    {
      title: "16th Finance Commission Memorandum Follow-up",
      date: addDaysToISTDateString(todayIST, 4),
      time: "11:30",
      location: "Finance Secretary's Chambers, Secretariat",
      attendees: "Fiscal Policy Advisors, Budget Wing Officers",
      priority: "High",
      notes: "Finalize updated fiscal projections and debt tables.",
      status: "Scheduled",
    },
    {
      title: "Audit Paras & PAC Compliance Review",
      date: addDaysToISTDateString(todayIST, 8),
      time: "14:30",
      location: "Conference Hall B, Finance Wing",
      attendees: "Audit Coordination Cell, Departmental Nodal Officers",
      priority: "Medium",
      notes: "Track action-taken notes pending submission to PAC.",
      status: "Scheduled",
    },
  ];

  for (const m of meetingSeeds) {
    const scheduledAt = parseISTDateTime(m.date, m.time);
    const createdMeeting = await prisma.meeting.create({
      data: {
        title: m.title,
        date: m.date,
        time: m.time,
        scheduledAt,
        location: m.location,
        attendees: m.attendees,
        priority: m.priority,
        notes: m.notes,
        status: m.status,
        active: true,
      },
    });

    await prisma.auditLog.create({
      data: {
        entityType: "Meeting",
        entityId: createdMeeting.id,
        action: "CREATE",
        actorId: assistantUser.id,
        oldValues: null,
        newValues: JSON.stringify({
          title: createdMeeting.title,
          date: createdMeeting.date,
          time: createdMeeting.time,
          location: createdMeeting.location,
          priority: createdMeeting.priority,
          status: m.status === "Cancelled" ? "Scheduled" : createdMeeting.status,
        }),
        createdAt: new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000),
      },
    });

    if (m.status === "Cancelled") {
      await prisma.auditLog.create({
        data: {
          entityType: "Meeting",
          entityId: createdMeeting.id,
          action: "UPDATE",
          actorId: assistantUser.id,
          oldValues: JSON.stringify({ status: "Scheduled" }),
          newValues: JSON.stringify({ status: "Cancelled" }),
          createdAt: new Date(now.getTime() - 6 * 60 * 60 * 1000),
        },
      });
    }
  }

  // 20 files across 3 departments and all 8 Secretariat stages (relative to today IST)
  const fileSeeds: Array<{
    fileNumber: string;
    subject: string;
    deptIndex: 0 | 1 | 2;
    stageIndex: number;
    daysInCurrentStage: number;
    urgent: boolean;
    dueOffsetDays: number;
    remarks: string;
  }> = [
    {
      fileNumber: "FIN-BGT-2026-001",
      subject: "Q3 Supplementary Demands for Grants - Consolidated Proposal",
      deptIndex: 0,
      stageIndex: 6,
      daysInCurrentStage: 7,
      urgent: true,
      dueOffsetDays: -2,
      remarks: "Awaiting final fiscal ceiling concurrence.",
    },
    {
      fileNumber: "FIN-BGT-2026-002",
      subject: "FRBM Mid-Year Fiscal Policy Review Statement",
      deptIndex: 0,
      stageIndex: 7,
      daysInCurrentStage: 3,
      urgent: true,
      dueOffsetDays: 0,
      remarks: "Draft placed before Principal Secretary for Finance Secretary's approval.",
    },
    {
      fileNumber: "FIN-BGT-2026-003",
      subject: "Re-appropriation of Capital Outlay under Rural Water Supply",
      deptIndex: 0,
      stageIndex: 4,
      daysInCurrentStage: 8,
      urgent: false,
      dueOffsetDays: 4,
      remarks: "Clarification sought on unspent balance of previous quarter.",
    },
    {
      fileNumber: "FIN-BGT-2026-004",
      subject: "Budget Circular Guidelines for FY 2027-28 Estimates",
      deptIndex: 0,
      stageIndex: 2,
      daysInCurrentStage: 2,
      urgent: false,
      dueOffsetDays: 9,
      remarks: "Draft annexures under compilation by Budget cell.",
    },
    {
      fileNumber: "FIN-BGT-2026-005",
      subject: "State Guarantee Proposal for Power Utility Term Loan",
      deptIndex: 0,
      stageIndex: 5,
      daysInCurrentStage: 6,
      urgent: true,
      dueOffsetDays: -1,
      remarks: "Guarantee redemption fund assessment attached.",
    },
    {
      fileNumber: "FIN-BGT-2026-006",
      subject: "Contingency Fund Advance Regularization - Relief Works",
      deptIndex: 0,
      stageIndex: 3,
      daysInCurrentStage: 4,
      urgent: true,
      dueOffsetDays: 1,
      remarks: "District collector utilization certificates verified.",
    },
    {
      fileNumber: "FIN-BGT-2026-007",
      subject: "Revised Revenue Projection - Commercial Taxes & Excise",
      deptIndex: 0,
      stageIndex: 1,
      daysInCurrentStage: 1,
      urgent: false,
      dueOffsetDays: 11,
      remarks: "Monthly collection series reconciled.",
    },
    {
      fileNumber: "FIN-BGT-2026-008",
      subject: "Creation of New Minor Head for Green Energy Incentive",
      deptIndex: 0,
      stageIndex: 0,
      daysInCurrentStage: 3,
      urgent: false,
      dueOffsetDays: 14,
      remarks: "AG Telangana concurrence request drafted at section level.",
    },
    {
      fileNumber: "FIN-TRS-2026-009",
      subject: "Revision of Dearness Relief Arrears Disbursement Schedule",
      deptIndex: 1,
      stageIndex: 6,
      daysInCurrentStage: 9,
      urgent: true,
      dueOffsetDays: -3,
      remarks: "Actuarial impact sheet updated by Treasury Directorate.",
    },
    {
      fileNumber: "FIN-TRS-2026-010",
      subject: "e-Kuber RBI Settlement Gateway Upgrade Protocol",
      deptIndex: 1,
      stageIndex: 5,
      daysInCurrentStage: 4,
      urgent: false,
      dueOffsetDays: 6,
      remarks: "Security audit sign-off enclosed.",
    },
    {
      fileNumber: "FIN-TRS-2026-011",
      subject: "Sub-Treasury Office Infrastructure Grant - Nalgonda & Khammam",
      deptIndex: 1,
      stageIndex: 3,
      daysInCurrentStage: 7,
      urgent: false,
      dueOffsetDays: 5,
      remarks: "Revised engineering estimates requested from R&B.",
    },
    {
      fileNumber: "FIN-TRS-2026-012",
      subject: "Digital Life Certificate Integration for State Pensioners",
      deptIndex: 1,
      stageIndex: 2,
      daysInCurrentStage: 2,
      urgent: false,
      dueOffsetDays: 12,
      remarks: "Pilot testing metrics attached.",
    },
    {
      fileNumber: "FIN-TRS-2026-013",
      subject: "Monthly Ways and Means Cash Flow Forecast",
      deptIndex: 1,
      stageIndex: 4,
      daysInCurrentStage: 1,
      urgent: true,
      dueOffsetDays: 2,
      remarks: "SDL auction calendar incorporated.",
    },
    {
      fileNumber: "FIN-TRS-2026-014",
      subject: "Reconciliation of PD Account Unspent Balances",
      deptIndex: 1,
      stageIndex: 0,
      daysInCurrentStage: 6,
      urgent: false,
      dueOffsetDays: 8,
      remarks: "Waiting for pending statements from 4 districts.",
    },
    {
      fileNumber: "FIN-EXP-2026-015",
      subject: "Budget Release Order - Teaching Hospitals Equipment Q3",
      deptIndex: 2,
      stageIndex: 7,
      daysInCurrentStage: 2,
      urgent: true,
      dueOffsetDays: 1,
      remarks: "Recommended for immediate BRO issuance.",
    },
    {
      fileNumber: "FIN-EXP-2026-016",
      subject: "State Matching Share - National Health Mission Tranche II",
      deptIndex: 2,
      stageIndex: 4,
      daysInCurrentStage: 10,
      urgent: false,
      dueOffsetDays: -1,
      remarks: "SNA transfer compliance memo under verification.",
    },
    {
      fileNumber: "FIN-EXP-2026-017",
      subject: "Scholarship & Fee Reimbursement Q3 Disbursement File",
      deptIndex: 2,
      stageIndex: 5,
      daysInCurrentStage: 3,
      urgent: false,
      dueOffsetDays: 7,
      remarks: "Beneficiary verification summary validated.",
    },
    {
      fileNumber: "FIN-EXP-2026-018",
      subject: "Agricultural Subsidies & Crop Insurance Premium Share",
      deptIndex: 2,
      stageIndex: 3,
      daysInCurrentStage: 5,
      urgent: false,
      dueOffsetDays: 6,
      remarks: "Reconciling season claim settlement figures.",
    },
    {
      fileNumber: "FIN-EXP-2026-019",
      subject: "Urban Local Bodies Finance Commission Grant Release",
      deptIndex: 2,
      stageIndex: 1,
      daysInCurrentStage: 2,
      urgent: false,
      dueOffsetDays: 13,
      remarks: "Audit compliance certificates received from municipalities.",
    },
    {
      fileNumber: "FIN-EXP-2026-020",
      subject: "Minor Irrigation Tank Restoration Capital Grant",
      deptIndex: 2,
      stageIndex: 2,
      daysInCurrentStage: 4,
      urgent: false,
      dueOffsetDays: 10,
      remarks: "Administrative sanction copies checked.",
    },
  ];

  for (const f of fileSeeds) {
    const dept = departments[f.deptIndex];
    const currentStage: SecretariatStage = SECRETARIAT_STAGES[f.stageIndex];
    const stageEnteredDateStr = addDaysToISTDateString(
      todayIST,
      -f.daysInCurrentStage
    );
    const stageEnteredAt = parseISTDate(stageEnteredDateStr);
    const dueDate = parseISTDate(
      addDaysToISTDateString(todayIST, f.dueOffsetDays)
    );

    const createdFile = await prisma.fileRecord.create({
      data: {
        fileNumber: f.fileNumber,
        subject: f.subject,
        departmentId: dept.id,
        currentStage,
        stageEnteredAt,
        urgent: f.urgent,
        dueDate,
        remarks: f.remarks,
        active: true,
      },
    });

    const stageDurations: number[] = [];
    for (let i = 0; i < f.stageIndex; i++) {
      stageDurations.push(((i + f.fileNumber.length) % 3) + 1);
    }
    const totalPastDays = stageDurations.reduce((acc, d) => acc + d, 0);
    let cursorDateStr = addDaysToISTDateString(
      stageEnteredDateStr,
      -totalPastDays
    );

    for (let i = 0; i < f.stageIndex; i++) {
      const stageName = SECRETARIAT_STAGES[i];
      const nextDateStr = addDaysToISTDateString(
        cursorDateStr,
        stageDurations[i]
      );
      await prisma.fileStageHistory.create({
        data: {
          fileId: createdFile.id,
          stage: stageName,
          enteredAt: parseISTDate(cursorDateStr),
          exitedAt: parseISTDate(nextDateStr),
          remarks: `Processed and forwarded from ${stageName} to ${SECRETARIAT_STAGES[i + 1]}.`,
          updatedById: dept.id === budgetDept.id ? deptUser.id : adminUser.id,
        },
      });
      cursorDateStr = nextDateStr;
    }

    await prisma.fileStageHistory.create({
      data: {
        fileId: createdFile.id,
        stage: currentStage,
        enteredAt: stageEnteredAt,
        exitedAt: null,
        remarks: f.remarks,
        updatedById: dept.id === budgetDept.id ? deptUser.id : adminUser.id,
      },
    });

    await prisma.auditLog.create({
      data: {
        entityType: "FileRecord",
        entityId: createdFile.id,
        action: "CREATE",
        actorId: dept.id === budgetDept.id ? deptUser.id : adminUser.id,
        oldValues: null,
        newValues: JSON.stringify({
          file_number: createdFile.fileNumber,
          subject: createdFile.subject,
          department: dept.name,
          current_stage: createdFile.currentStage,
          urgent: createdFile.urgent,
          due_date: addDaysToISTDateString(todayIST, f.dueOffsetDays),
        }),
        createdAt: parseISTDate(
          addDaysToISTDateString(stageEnteredDateStr, -totalPastDays)
        ),
      },
    });
  }

  // 12 work items across 3 departments with neutral demo owner titles
  const workItemSeeds: Array<{
    title: string;
    deptIndex: 0 | 1 | 2;
    owner: string;
    status: WorkItemStatus;
    dueOffsetDays: number;
  }> = [
    {
      title: "Compile Q3 Fiscal Deficit Summary Note",
      deptIndex: 0,
      owner: "Budget Officer 1 (Demo)",
      status: "In Progress",
      dueOffsetDays: 0,
    },
    {
      title: "Verify Department-wise Supplementary Grant Ceilings",
      deptIndex: 0,
      owner: "Section Officer - Budget (Demo)",
      status: "Pending Approval",
      dueOffsetDays: -2,
    },
    {
      title: "Draft Budget Economic Highlights Annexure",
      deptIndex: 0,
      owner: "Budget Officer 2 (Demo)",
      status: "In Progress",
      dueOffsetDays: 4,
    },
    {
      title: "Update Public Debt & Guarantees Bulletin",
      deptIndex: 0,
      owner: "Budget Officer 1 (Demo)",
      status: "Not Started",
      dueOffsetDays: 12,
    },
    {
      title: "Submit Q2 FRBM Compliance Report",
      deptIndex: 0,
      owner: "Section Officer - Budget (Demo)",
      status: "Completed",
      dueOffsetDays: -5,
    },
    {
      title: "Reconcile RBI Cash Balance Statements (33 Districts)",
      deptIndex: 1,
      owner: "Treasury Accounts Officer 1 (Demo)",
      status: "In Progress",
      dueOffsetDays: -1,
    },
    {
      title: "Publish Monthly Pension Disbursement Summary",
      deptIndex: 1,
      owner: "Treasury Accounts Officer 2 (Demo)",
      status: "Pending Approval",
      dueOffsetDays: 1,
    },
    {
      title: "Audit Dormant Personal Deposit Accounts List",
      deptIndex: 1,
      owner: "Section Officer - Treasury (Demo)",
      status: "Not Started",
      dueOffsetDays: 9,
    },
    {
      title: "Complete Monthly Civil Accounts Closure",
      deptIndex: 1,
      owner: "Treasury Accounts Officer 1 (Demo)",
      status: "Completed",
      dueOffsetDays: -10,
    },
    {
      title: "Review Pending Utilization Certificates for Capital Works",
      deptIndex: 2,
      owner: "Expenditure Officer 1 (Demo)",
      status: "In Progress",
      dueOffsetDays: -3,
    },
    {
      title: "Prepare CSS Matching Share Release Schedule for Q3",
      deptIndex: 2,
      owner: "Expenditure Officer 2 (Demo)",
      status: "Pending Approval",
      dueOffsetDays: 3,
    },
    {
      title: "Consolidate Action-Taken Notes on CAG Audit Paras",
      deptIndex: 2,
      owner: "Expenditure Officer 1 (Demo)",
      status: "In Progress",
      dueOffsetDays: 7,
    },
  ];

  for (const w of workItemSeeds) {
    const dept = departments[w.deptIndex];
    const dueDateStr = addDaysToISTDateString(todayIST, w.dueOffsetDays);
    const createdWork = await prisma.workItem.create({
      data: {
        title: w.title,
        departmentId: dept.id,
        owner: w.owner,
        status: w.status,
        dueDate: parseISTDate(dueDateStr),
        active: true,
      },
    });

    await prisma.auditLog.create({
      data: {
        entityType: "WorkItem",
        entityId: createdWork.id,
        action: "CREATE",
        actorId: dept.id === budgetDept.id ? deptUser.id : adminUser.id,
        oldValues: null,
        newValues: JSON.stringify({
          title: createdWork.title,
          department: dept.name,
          owner: createdWork.owner,
          status: createdWork.status,
          due_date: dueDateStr,
        }),
        createdAt: new Date(now.getTime() - 4 * 24 * 60 * 60 * 1000),
      },
    });
  }

  console.log(
    `[Seed Complete] Seeded ${departments.length} departments, ${seededUsers.length} users, ${courtCaseSeeds.length} court cases, ${meetingSeeds.length} meetings, ${fileSeeds.length} files, and ${workItemSeeds.length} work items (IST date: ${todayIST}).`
  );
}

main()
  .catch((err) => {
    console.error("[Seed Error]", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
