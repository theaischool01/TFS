"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { formatAmountINR } from "@/lib/constants";
import { StatusBadge, getCaseStatusTone } from "./StatusBadge";
import { notifyCourtCaseDataChanged } from "./ComplianceApprovalModals";

interface AdvocateOption {
  id: string;
  name: string;
  email: string;
  role: string;
}

interface SubmissionRow {
  id: string;
  external_response_id: string;
  submitted_at_ist: string;
  respondent_email: string | null;
  identity_verified: boolean;
  processing_status: "PENDING_REVIEW" | "IMPORTED" | "REJECTED" | "FAILED";
  review_reason: string | null;
  court_number: string;
  case_number: string;
  contempt_number: string;
  rit_number: string;
  token: string;
  status: string;
  hearing_date: string;
  hearingDateFormattedIST: string;
  compliance_amount: number | null;
  doc_original_name: string | null;
  doc_size_bytes: number | null;
  doc_download_url: string | null;
  court_case_id: string | null;
  conflict_case: {
    id: string;
    court_number: string;
    case_number: string;
    status: string;
    payment_status: string;
  } | null;
  assigned_advocate: { id: string; name: string; email: string } | null;
  reviewed_by_name: string | null;
  reviewed_at_ist: string | null;
  review_notes: string | null;
}

interface SubmissionCounts {
  pendingReview: number;
  imported: number;
  rejected: number;
  failed: number;
}

type StatusTab = "PENDING_REVIEW" | "IMPORTED" | "REJECTED" | "FAILED";

interface Props {
  onCaseImported: () => Promise<void> | void;
}

export function GoogleFormsReviewPanel({ onCaseImported }: Props) {
  const [counts, setCounts] = useState<SubmissionCounts>({
    pendingReview: 0,
    imported: 0,
    rejected: 0,
    failed: 0,
  });
  const [submissions, setSubmissions] = useState<SubmissionRow[]>([]);
  const [advocates, setAdvocates] = useState<AdvocateOption[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string>("");
  const [activeTab, setActiveTab] = useState<StatusTab>("PENDING_REVIEW");
  const [expanded, setExpanded] = useState(false);
  const [hasAutoExpanded, setHasAutoExpanded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  const [approveTarget, setApproveTarget] = useState<SubmissionRow | null>(null);
  const [selectedAdvocateId, setSelectedAdvocateId] = useState("");
  const [reviewNotes, setReviewNotes] = useState("");
  const [rejectTarget, setRejectTarget] = useState<SubmissionRow | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const fetchSubmissions = useCallback(
    async (tab: StatusTab = activeTab) => {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/integrations/google-forms/submissions?status=${encodeURIComponent(tab)}`,
          { cache: "no-store" }
        );
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json.error || "Failed to load Google Form submissions");
        }
        const nextCounts: SubmissionCounts = json.counts ?? {
          pendingReview: 0,
          imported: 0,
          rejected: 0,
          failed: 0,
        };
        setCounts(nextCounts);
        setSubmissions(json.submissions ?? []);
        setAdvocates(json.advocates ?? []);
        setCurrentUserId(json.currentUserId ?? "");
        if (nextCounts.pendingReview > 0 && !hasAutoExpanded) {
          setExpanded(true);
          setHasAutoExpanded(true);
        }
      } catch (err: unknown) {
        setFeedback({
          kind: "err",
          text:
            err instanceof Error
              ? err.message
              : "Failed to load Google Form submissions",
        });
      } finally {
        setLoading(false);
      }
    },
    [activeTab, hasAutoExpanded]
  );

  useEffect(() => {
    void fetchSubmissions(activeTab);
  }, [activeTab, fetchSubmissions]);

  function openApproveModal(row: SubmissionRow) {
    setFeedback(null);
    setApproveTarget(row);
    const defaultAdvocate =
      row.assigned_advocate?.id ||
      advocates.find((a) => a.id === currentUserId)?.id ||
      advocates[0]?.id ||
      "";
    setSelectedAdvocateId(defaultAdvocate);
    setReviewNotes("");
  }

  function openRejectModal(row: SubmissionRow) {
    setFeedback(null);
    setRejectTarget(row);
    setRejectReason("");
  }

  async function handleConfirmApprove(e: FormEvent) {
    e.preventDefault();
    if (!approveTarget || submittingRef.current) return;
    if (!selectedAdvocateId) {
      setFeedback({
        kind: "err",
        text: "Please select an active advocate to attribute this case to.",
      });
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setFeedback(null);

    try {
      const res = await fetch(
        `/api/integrations/google-forms/submissions/${approveTarget.id}/approve`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            advocate_user_id: selectedAdvocateId,
            review_notes: reviewNotes.trim(),
          }),
        }
      );
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Failed to approve submission");
      }

      const importedCaseNumber = approveTarget.case_number;
      setApproveTarget(null);
      setFeedback({
        kind: "ok",
        text: `Imported ${importedCaseNumber} (Received via Google Form) into Court Cases.`,
      });
      notifyCourtCaseDataChanged();
      await Promise.all([fetchSubmissions(activeTab), onCaseImported()]);
    } catch (err: unknown) {
      setFeedback({
        kind: "err",
        text:
          err instanceof Error ? err.message : "Failed to approve submission",
      });
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  async function handleConfirmReject(e: FormEvent) {
    e.preventDefault();
    if (!rejectTarget || submittingRef.current) return;
    const trimmed = rejectReason.trim();
    if (trimmed.length < 3) {
      setFeedback({
        kind: "err",
        text: "Enter a rejection reason (at least 3 characters).",
      });
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setFeedback(null);

    try {
      const res = await fetch(
        `/api/integrations/google-forms/submissions/${rejectTarget.id}/reject`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: trimmed }),
        }
      );
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Failed to reject submission");
      }
      const rejectedCaseNumber = rejectTarget.case_number;
      setRejectTarget(null);
      setFeedback({
        kind: "ok",
        text: `Rejected Google Form submission for ${rejectedCaseNumber}.`,
      });
      await fetchSubmissions(activeTab);
    } catch (err: unknown) {
      setFeedback({
        kind: "err",
        text:
          err instanceof Error ? err.message : "Failed to reject submission",
      });
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  const totalCount =
    counts.pendingReview + counts.imported + counts.rejected + counts.failed;

  return (
    <section className="border border-gray-300 rounded-sm bg-white">
      <div
        className={`px-3 py-2 flex flex-wrap items-center justify-between gap-2 border-b border-gray-300 ${
          counts.pendingReview > 0 ? "bg-amber-50" : "bg-gray-100"
        }`}
      >
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <h3 className="text-sm font-semibold text-gray-800">
            Google Form Intake Queue
          </h3>
          <StatusBadge tone={counts.pendingReview > 0 ? "amber" : "neutral"}>
            Pending Review: {counts.pendingReview}
          </StatusBadge>
          {totalCount > 0 && (
            <span className="text-gray-600">
              Imported: {counts.imported} | Rejected: {counts.rejected} | Failed:{" "}
              {counts.failed}
            </span>
          )}
          <span className="text-gray-500">
            (Unverified submissions do not affect official counts until approved)
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchSubmissions(activeTab)}
            className="border border-gray-400 bg-white hover:bg-gray-50 text-gray-800 text-xs px-2.5 py-1 rounded-sm"
          >
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="border border-gray-400 bg-white hover:bg-gray-50 text-navy text-xs font-medium px-2.5 py-1 rounded-sm"
          >
            {expanded ? "Hide queue" : "Open queue"}
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`mx-3 mt-3 border rounded-sm px-3 py-2 text-xs bg-white ${
            feedback.kind === "ok"
              ? "border-green-300 text-green-700"
              : "border-red-300 text-red-700"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {expanded && (
        <div className="p-3 space-y-3">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(
              [
                {
                  id: "PENDING_REVIEW",
                  label: `Pending Review (${counts.pendingReview})`,
                },
                { id: "IMPORTED", label: `Imported (${counts.imported})` },
                { id: "REJECTED", label: `Rejected (${counts.rejected})` },
                { id: "FAILED", label: `Failed (${counts.failed})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-2.5 py-1 rounded-sm border ${
                  activeTab === tab.id
                    ? "bg-navy text-white border-navy font-medium"
                    : "bg-gray-50 text-gray-700 border-gray-300 hover:bg-gray-100"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-gray-300 text-xs">
              <thead>
                <tr className="bg-gray-100">
                  <th className="border border-gray-300 px-2.5 py-1.5 text-left font-semibold">
                    Submitted (IST)
                  </th>
                  <th className="border border-gray-300 px-2.5 py-1.5 text-left font-semibold">
                    Court / Case Details
                  </th>
                  <th className="border border-gray-300 px-2.5 py-1.5 text-left font-semibold">
                    Status &amp; Hearing
                  </th>
                  <th className="border border-gray-300 px-2.5 py-1.5 text-left font-semibold">
                    Document
                  </th>
                  <th className="border border-gray-300 px-2.5 py-1.5 text-left font-semibold">
                    Review Note / Conflict
                  </th>
                  <th className="border border-gray-300 px-2.5 py-1.5 text-left font-semibold">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="border border-gray-300 px-3 py-4 text-center text-gray-600"
                    >
                      Loading submissions...
                    </td>
                  </tr>
                ) : submissions.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="border border-gray-300 px-3 py-4 text-center text-gray-600"
                    >
                      No Google Form submissions in this state.
                    </td>
                  </tr>
                ) : (
                  submissions.map((s) => (
                    <tr key={s.id} className="align-top hover:bg-gray-50">
                      <td className="border border-gray-300 px-2.5 py-2 whitespace-nowrap">
                        <div className="font-medium text-gray-800">
                          {s.submitted_at_ist}
                        </div>
                        <div className="text-[11px] text-gray-500">
                          {s.respondent_email
                            ? `${s.respondent_email}${s.identity_verified ? " (verified)" : ""}`
                            : "No email collected"}
                        </div>
                      </td>
                      <td className="border border-gray-300 px-2.5 py-2">
                        <div className="font-medium text-gray-900">
                          {s.case_number}
                        </div>
                        <div className="text-gray-600">{s.court_number}</div>
                        {(s.contempt_number || s.rit_number || s.token) && (
                          <div className="text-[11px] text-gray-500 space-x-2 mt-0.5">
                            {s.contempt_number && (
                              <span>Contempt: {s.contempt_number}</span>
                            )}
                            {s.rit_number && <span>RIT: {s.rit_number}</span>}
                            {s.token && <span>Token: {s.token}</span>}
                          </div>
                        )}
                      </td>
                      <td className="border border-gray-300 px-2.5 py-2 whitespace-nowrap">
                        <StatusBadge tone={getCaseStatusTone(s.status)}>
                          {s.status}
                        </StatusBadge>
                        {s.compliance_amount !== null && (
                          <div className="font-semibold text-gray-800 mt-0.5">
                            {formatAmountINR(s.compliance_amount)}
                          </div>
                        )}
                        <div className="text-gray-600 mt-0.5">
                          Hearing: {s.hearingDateFormattedIST || "-"}
                        </div>
                      </td>
                      <td className="border border-gray-300 px-2.5 py-2">
                        {s.doc_download_url && s.doc_original_name ? (
                          <a
                            href={s.doc_download_url}
                            className="text-navy font-medium hover:underline break-all"
                          >
                            {s.doc_original_name}
                          </a>
                        ) : (
                          <span className="text-gray-500">None</span>
                        )}
                      </td>
                      <td className="border border-gray-300 px-2.5 py-2 max-w-xs">
                        {s.conflict_case && (
                          <div className="border border-red-300 bg-red-50 text-red-800 px-2 py-1 rounded-sm mb-1 text-[11px]">
                            <strong>Possible Duplicate:</strong> Matches active{" "}
                            {s.conflict_case.case_number} (
                            {s.conflict_case.court_number},{" "}
                            {s.conflict_case.status})
                          </div>
                        )}
                        <p className="text-gray-700">
                          {s.review_reason || s.review_notes || "-"}
                        </p>
                        {s.reviewed_by_name && (
                          <p className="text-[11px] text-gray-500 mt-0.5">
                            Reviewed by {s.reviewed_by_name}
                            {s.reviewed_at_ist ? ` (${s.reviewed_at_ist})` : ""}
                          </p>
                        )}
                      </td>
                      <td className="border border-gray-300 px-2.5 py-2 whitespace-nowrap">
                        {s.processing_status === "PENDING_REVIEW" ? (
                          <div className="flex flex-col gap-1">
                            <button
                              type="button"
                              onClick={() => openApproveModal(s)}
                              className="bg-navy hover:bg-navyHover text-white px-2.5 py-1 rounded-sm font-medium"
                            >
                              Approve &amp; Import
                            </button>
                            <button
                              type="button"
                              onClick={() => openRejectModal(s)}
                              className="border border-red-300 bg-white hover:bg-red-50 text-red-700 px-2.5 py-1 rounded-sm font-medium"
                            >
                              Reject
                            </button>
                          </div>
                        ) : s.processing_status === "IMPORTED" ? (
                          <StatusBadge tone="green">Imported</StatusBadge>
                        ) : s.processing_status === "REJECTED" ? (
                          <StatusBadge tone="red">Rejected</StatusBadge>
                        ) : (
                          <StatusBadge tone="red">Failed</StatusBadge>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Approve & Import Modal */}
      {approveTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-4 overflow-y-auto"
          onClick={() => {
            if (!submitting) setApproveTarget(null);
          }}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-md bg-white border border-gray-400 rounded-sm my-10"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-navy text-white px-4 py-2.5 flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                Approve &amp; Import Google Form Submission
              </h3>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setApproveTarget(null)}
                className="border border-gray-300 px-2 py-0.5 text-xs rounded-sm hover:bg-navyHover"
              >
                Close
              </button>
            </div>
            <form onSubmit={handleConfirmApprove} className="p-4 space-y-3">
              <p className="text-xs text-gray-700">
                Import <strong>{approveTarget.case_number}</strong> (
                {approveTarget.court_number}, Status: {approveTarget.status})
                into the Court Cases register.
              </p>

              {approveTarget.conflict_case && (
                <div className="border border-red-300 bg-red-50 text-red-800 px-2.5 py-2 rounded-sm text-xs">
                  <strong>Conflict warning:</strong> An active case{" "}
                  <strong>{approveTarget.conflict_case.case_number}</strong>{" "}
                  already exists in {approveTarget.conflict_case.court_number}.
                  Confirm only if this should be imported as a separate record.
                </div>
              )}

              <div>
                <label
                  htmlFor="assign_advocate"
                  className="block text-xs font-medium text-gray-700 mb-1"
                >
                  Attribute Submission to Advocate *
                </label>
                <select
                  id="assign_advocate"
                  required
                  disabled={submitting}
                  value={selectedAdvocateId}
                  onChange={(e) => setSelectedAdvocateId(e.target.value)}
                  className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                >
                  <option value="">Select active advocate...</option>
                  {advocates.map((adv) => (
                    <option key={adv.id} value={adv.id}>
                      {adv.name} ({adv.email})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="approve_review_notes"
                  className="block text-xs font-medium text-gray-700 mb-1"
                >
                  Verification Notes (optional)
                </label>
                <textarea
                  id="approve_review_notes"
                  rows={2}
                  maxLength={1000}
                  disabled={submitting}
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                  placeholder="Optional verification note..."
                  className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-gray-200">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setApproveTarget(null)}
                  className="border border-gray-400 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs px-3 py-1.5 rounded-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="bg-navy hover:bg-navyHover text-white text-xs font-medium px-4 py-1.5 rounded-sm disabled:opacity-60"
                >
                  {submitting ? "Importing..." : "Confirm Import"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reject Modal */}
      {rejectTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-4 overflow-y-auto"
          onClick={() => {
            if (!submitting) setRejectTarget(null);
          }}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-md bg-white border border-gray-400 rounded-sm my-10"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-navy text-white px-4 py-2.5 flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                Reject Google Form Submission
              </h3>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setRejectTarget(null)}
                className="border border-gray-300 px-2 py-0.5 text-xs rounded-sm hover:bg-navyHover"
              >
                Close
              </button>
            </div>
            <form onSubmit={handleConfirmReject} className="p-4 space-y-3">
              <p className="text-xs text-gray-700">
                Rejecting submission for{" "}
                <strong>{rejectTarget.case_number}</strong> will archive it in
                the intake queue without creating a Court Case.
              </p>

              <div>
                <label
                  htmlFor="reject_sub_reason"
                  className="block text-xs font-medium text-gray-700 mb-1"
                >
                  Rejection Reason *
                </label>
                <textarea
                  id="reject_sub_reason"
                  required
                  minLength={3}
                  maxLength={1000}
                  rows={3}
                  disabled={submitting}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Enter reason (e.g., duplicate of existing case or incorrect details)..."
                  className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-gray-200">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setRejectTarget(null)}
                  className="border border-gray-400 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs px-3 py-1.5 rounded-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="bg-red-700 hover:bg-red-800 text-white text-xs font-medium px-4 py-1.5 rounded-sm disabled:opacity-60"
                >
                  {submitting ? "Rejecting..." : "Confirm Rejection"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
