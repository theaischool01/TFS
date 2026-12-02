import crypto from "crypto";
import { formatAmountINR } from "./constants";
import {
  formatDateIST,
  formatDateTimeIST,
  getTodayISTDateString,
} from "./datetime";

export interface ComplianceReportInput {
  reportNumber: string;
  courtNumber: string;
  caseNumber: string;
  contemptNumber: string | null;
  ritNumber?: string | null;
  token?: string | null;
  status: string;
  hearingDate: Date;
  complianceAmount: number;
  paymentReference: string;
  paidOn: Date;
  paidByName: string;
  generatedAt: Date;
}

export function generateComplianceReportNumber(now: Date = new Date()): string {
  const datePart = getTodayISTDateString(now).replace(/-/g, "");
  const suffix = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `CR-${datePart}-${suffix}`;
}

function escapePdfText(input: string): string {
  // Keep clean printable ASCII for built-in Type1 Helvetica font compatibility
  const ascii = input.replace(/[^\x20-\x7E]/g, " ");
  return ascii.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function wrapText(text: string, maxChars: number): string[] {
  const clean = text.trim() || "-";
  if (clean.length <= maxChars) return [clean];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

// Plain, deterministic, zero-dependency PDF 1.4 generator (A4, Helvetica)
export function generateComplianceReportPdf(
  input: ComplianceReportInput
): Buffer {
  const ops: string[] = [];
  const left = 54;
  const right = 541;
  const labelWidth = 155;

  const drawText = (
    x: number,
    y: number,
    text: string,
    font: "F1" | "F2" = "F1",
    size = 10
  ) => {
    ops.push(`BT /${font} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${escapePdfText(text)}) Tj ET`);
  };

  const drawLine = (x1: number, y1: number, x2: number, y2: number, width = 0.75) => {
    ops.push(`${width} w ${x1} ${y1} m ${x2} ${y2} l S`);
  };

  let y = 786;

  // Header
  drawText(left, y, "Finance Department, Government of Telangana", "F2", 13);
  y -= 17;
  drawText(left, y, "Telangana Finance Secretary", "F1", 11);
  y -= 12;
  drawLine(left, y, right, y, 1.2);
  y -= 28;

  // Title
  drawText(left, y, "COMPLIANCE REPORT", "F2", 15);
  y -= 18;
  drawText(left, y, `Report No: ${input.reportNumber}`, "F1", 9.5);
  y -= 24;

  const renderSection = (
    sectionTitle: string,
    rows: Array<[string, string]>
  ) => {
    drawText(left, y, sectionTitle, "F2", 11);
    y -= 6;
    drawLine(left, y, right, y, 0.5);
    y -= 16;

    for (const [label, rawValue] of rows) {
      const valueLines = wrapText(rawValue, 58);
      drawText(left, y, `${label}:`, "F2", 9.5);
      for (let i = 0; i < valueLines.length; i++) {
        drawText(left + labelWidth, y, valueLines[i], "F1", 9.5);
        y -= 14;
      }
      y -= 3;
    }
    y -= 12;
  };

  const caseRows: Array<[string, string]> = [
    ["Court Number", input.courtNumber],
    ["Case Number", input.caseNumber],
    ["Contempt Number", input.contemptNumber || "-"],
  ];
  if (input.ritNumber) {
    caseRows.push(["RIT No", input.ritNumber]);
  }
  if (input.token) {
    caseRows.push(["Token", input.token]);
  }
  caseRows.push(
    ["Status", input.status],
    ["Hearing Date (IST)", formatDateIST(input.hearingDate)]
  );

  renderSection("Case Details", caseRows);

  renderSection("Payment Details", [
    ["Compliance Amount", formatAmountINR(input.complianceAmount)],
    ["Payment Reference", input.paymentReference],
    ["Paid On (IST)", formatDateTimeIST(input.paidOn)],
    ["Paid By", input.paidByName],
  ]);

  drawText(
    left,
    y,
    `Date of Generation (IST): ${formatDateTimeIST(input.generatedAt)}`,
    "F1",
    9.5
  );

  // Footer
  drawLine(left, 82, right, 82, 0.5);
  drawText(
    left,
    66,
    `System-generated report. Report Number: ${input.reportNumber}`,
    "F1",
    8.5
  );
  drawText(
    left,
    53,
    "Finance Secretary's Integrated Management System - Finance Department, Government of Telangana",
    "F1",
    8.5
  );

  const streamBody = `${ops.join("\n")}\n`;
  const streamLength = Buffer.byteLength(streamBody, "utf8");

  const objects: string[] = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n",
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n",
    `6 0 obj\n<< /Length ${streamLength} >>\nstream\n${streamBody}endstream\nendobj\n`,
  ];

  const header = "%PDF-1.4\n";
  const parts: string[] = [header];
  const offsets: number[] = [0];
  let bytePos = Buffer.byteLength(header, "utf8");

  for (const obj of objects) {
    offsets.push(bytePos);
    parts.push(obj);
    bytePos += Buffer.byteLength(obj, "utf8");
  }

  const xrefStart = bytePos;
  let xref = `xref\n0 ${objects.length + 1}\n`;
  xref += "0000000000 65535 f \n";
  for (let i = 1; i < offsets.length; i++) {
    xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  parts.push(xref, trailer);
  return Buffer.from(parts.join(""), "utf8");
}
