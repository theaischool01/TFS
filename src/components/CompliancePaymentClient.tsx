"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { formatAmountINR } from "@/lib/constants";
import {
  StatusBadge,
  getCaseStatusTone,
  getPaymentStatusTone,
} from "./StatusBadge";
import type { SecretaryCourtCaseRow } from "./secretary/types";
import { notifyCourtCaseDataChanged } from "./ComplianceApprovalModals";

interface Props {
  initialCase: SecretaryCourtCaseRow;
}

export function CompliancePaymentClient({ initialCase }: Props) {
  const [courtCase, setCourtCase] =
    useState<SecretaryCourtCaseRow>(initialCase);
  const [reference, setReference] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  async function handleConfirmPayment(e: FormEvent) {
    e.preventDefault();
    if (submitting || courtCase.payment_status !== "Pending") return;
    setSubmitting(true);
    setMessage(null);

    try {
      const res = await fetch(`/api/court-cases/${courtCase.id}/pay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payment_reference: reference.trim() }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Failed to record payment");
      }
      setCourtCase(json.courtCase);
      setReference("");
      notifyCourtCaseDataChanged();
      setMessage({
        kind: "ok",
        text: `Payment confirmed (Ref: ${json.courtCase.payment_reference}). Compliance Report ${json.reportNumber} generated. Send the report to the advocate for approval.`,
      });
    } catch (err: unknown) {
      setMessage({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to record payment",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSendReport() {
    if (sending || courtCase.payment_status !== "Paid") return;
    setSending(true);
    setMessage(null);

    try {
      const res = await fetch(`/api/court-cases/${courtCase.id}/send-report`, {
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Failed to send compliance report");
      }
      setCourtCase(json.courtCase);
      notifyCourtCaseDataChanged();
      setMessage({
        kind: "ok",
        text: "Compliance report sent to advocate. Case status remains Compliance until advocate approves.",
      });
    } catch (err: unknown) {
      setMessage({
        kind: "err",
        text:
          err instanceof Error
            ? err.message
            : "Failed to send compliance report",
      });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-300 pb-2">
        <div>
          <h2 className="text-lg font-semibold text-gray-800">
            Compliance Payment Portal (Placeholder)
          </h2>
          <p className="text-xs text-gray-600">
            Simulated payment confirmation for court compliance orders. No real
            payment gateway is connected.
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <Link
            href="/dashboard/secretary"
            className="text-navy hover:underline"
          >
            Dashboard
          </Link>
          <Link
            href="/dashboard/secretary/court-cases"
            className="text-navy hover:underline"
          >
            Court Cases
          </Link>
          <Link
            href="/dashboard/payments"
            className="text-navy hover:underline"
          >
            Payments
          </Link>
        </div>
      </div>

      {message && (
        <div
          role="status"
          className={`border rounded-sm px-3 py-2 text-sm bg-white ${
            message.kind === "ok"
              ? "border-green-300 text-green-700"
              : "border-red-300 text-red-700"
          }`}
        >
          {message.text}
        </div>
      )}

      {/* Case & Payment Summary */}
      <section className="border border-gray-300 rounded-sm bg-white">
        <div className="bg-gray-100 border-b border-gray-300 px-3 py-2 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-gray-800">
            Case &amp; Compliance Summary
          </h3>
          <StatusBadge tone={getPaymentStatusTone(courtCase.payment_status)}>
            Payment: {courtCase.payment_status}
          </StatusBadge>
        </div>

        <table className="w-full border-collapse text-sm">
          <tbody>
            <tr className="border-b border-gray-200">
              <th className="w-48 text-left font-medium bg-gray-50 border-r border-gray-200 px-3 py-2 text-gray-700">
                Court Number
              </th>
              <td className="px-3 py-2 text-gray-800">
                {courtCase.court_number}
              </td>
            </tr>
            <tr className="border-b border-gray-200">
              <th className="text-left font-medium bg-gray-50 border-r border-gray-200 px-3 py-2 text-gray-700">
                Case Number
              </th>
              <td className="px-3 py-2 font-medium text-gray-900">
                {courtCase.case_number}
              </td>
            </tr>
            <tr className="border-b border-gray-200">
              <th className="text-left font-medium bg-gray-50 border-r border-gray-200 px-3 py-2 text-gray-700">
                Contempt Number
              </th>
              <td className="px-3 py-2 text-gray-800">
                {courtCase.contempt_number || "-"}
              </td>
            </tr>
            <tr className="border-b border-gray-200">
              <th className="text-left font-medium bg-gray-50 border-r border-gray-200 px-3 py-2 text-gray-700">
                Case Status
              </th>
              <td className="px-3 py-2">
                <StatusBadge tone={getCaseStatusTone(courtCase.status)}>
                  {courtCase.status}
                </StatusBadge>
              </td>
            </tr>
            <tr className="border-b border-gray-200">
              <th className="text-left font-medium bg-gray-50 border-r border-gray-200 px-3 py-2 text-gray-700">
                Hearing Date (IST)
              </th>
              <td className="px-3 py-2 text-gray-800">
                {courtCase.hearingDateFormattedIST} ({courtCase.hearing_date})
              </td>
            </tr>
            <tr className="border-b border-gray-200">
              <th className="text-left font-medium bg-gray-50 border-r border-gray-200 px-3 py-2 text-gray-700">
                Compliance Amount
              </th>
              <td className="px-3 py-2 font-semibold text-gray-900">
                {formatAmountINR(courtCase.compliance_amount)}
              </td>
            </tr>
            {courtCase.payment_reference && (
              <tr className="border-b border-gray-200">
                <th className="text-left font-medium bg-gray-50 border-r border-gray-200 px-3 py-2 text-gray-700">
                  Payment Reference
                </th>
                <td className="px-3 py-2 text-gray-800">
                  {courtCase.payment_reference}
                </td>
              </tr>
            )}
            {courtCase.paid_on_ist && (
              <tr className="border-b border-gray-200">
                <th className="text-left font-medium bg-gray-50 border-r border-gray-200 px-3 py-2 text-gray-700">
                  Paid On / By
                </th>
                <td className="px-3 py-2 text-gray-800">
                  {courtCase.paid_on_ist} ({courtCase.paid_by_name || "-"})
                </td>
              </tr>
            )}
            {courtCase.rejection_remark && (
              <tr>
                <th className="text-left font-medium bg-red-50 border-r border-gray-200 px-3 py-2 text-red-700">
                  Advocate Rejection Remark
                </th>
                <td className="px-3 py-2 text-red-700">
                  {courtCase.rejection_remark}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      {/* Action Panel by Payment State */}
      {courtCase.payment_status === "Pending" && (
        <section className="border border-gray-300 rounded-sm bg-white p-4">
          <h3 className="text-sm font-semibold text-gray-800 mb-3">
            Confirm Simulated Payment
          </h3>
          <form onSubmit={handleConfirmPayment} className="space-y-3">
            <div>
              <label
                htmlFor="payment_reference"
                className="block text-xs font-medium text-gray-700 mb-1"
              >
                Payment Reference Number
              </label>
              <input
                id="payment_reference"
                type="text"
                required
                minLength={2}
                maxLength={120}
                placeholder="e.g., UTR-TG-2026-000142"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-xs text-gray-600">
                Confirming payment generates the Compliance Report PDF and moves
                payment state to Paid.
              </p>
              <button
                type="submit"
                disabled={submitting}
                className="bg-navy hover:bg-navyHover text-white text-xs font-medium px-4 py-2 rounded-sm disabled:opacity-60"
              >
                {submitting ? "Processing..." : "Confirm Payment"}
              </button>
            </div>
          </form>
        </section>
      )}

      {courtCase.payment_status === "Paid" && (
        <section className="border border-amber-300 rounded-sm bg-white p-4 space-y-3">
          <p className="text-sm text-gray-800">
            Payment is recorded and the Compliance Report PDF is ready. Send the
            report to the advocate so they can review and approve it.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            {courtCase.current_compliance_report && (
              <a
                href={courtCase.current_compliance_report.downloadUrl}
                className="border border-gray-400 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-medium px-3 py-1.5 rounded-sm"
              >
                Download Compliance Report (
                {courtCase.current_compliance_report.reportNumber})
              </a>
            )}
            <button
              type="button"
              disabled={sending}
              onClick={() => void handleSendReport()}
              className="bg-navy hover:bg-navyHover text-white text-xs font-medium px-4 py-1.5 rounded-sm disabled:opacity-60"
            >
              {sending ? "Sending..." : "Send Report to Advocate"}
            </button>
          </div>
        </section>
      )}

      {courtCase.payment_status === "Sent" && (
        <section className="border border-gray-300 rounded-sm bg-white p-4 space-y-2">
          <p className="text-sm font-medium text-amber-700">
            Awaiting advocate approval
          </p>
          <p className="text-xs text-gray-600">
            Sent on {courtCase.sent_on_ist || "-"} by{" "}
            {courtCase.sent_by_name || "-"}. The case status remains Compliance
            until the advocate approves.
          </p>
          {courtCase.current_compliance_report && (
            <a
              href={courtCase.current_compliance_report.downloadUrl}
              className="inline-block text-xs font-medium text-navy hover:underline"
            >
              Download Compliance Report (
              {courtCase.current_compliance_report.reportNumber})
            </a>
          )}
        </section>
      )}

      {courtCase.payment_status === "Approved" && (
        <section className="border border-green-300 rounded-sm bg-white p-4 space-y-2">
          <p className="text-sm font-medium text-green-700">
            Compliance payment approved by advocate
          </p>
          <p className="text-xs text-gray-600">
            Approved on {courtCase.approved_on_ist || "-"} by{" "}
            {courtCase.approved_by_name || "-"}. Case status is now{" "}
            {courtCase.status}.
          </p>
          {courtCase.current_compliance_report && (
            <a
              href={courtCase.current_compliance_report.downloadUrl}
              className="inline-block text-xs font-medium text-navy hover:underline"
            >
              Download Compliance Report (
              {courtCase.current_compliance_report.reportNumber})
            </a>
          )}
        </section>
      )}

      {courtCase.payment_status === "Not due" && (
        <section className="border border-gray-300 rounded-sm bg-white p-4">
          <p className="text-sm text-gray-700">
            No compliance payment is due for this case.
          </p>
        </section>
      )}
    </div>
  );
}
