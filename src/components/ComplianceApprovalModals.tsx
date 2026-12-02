"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  COURT_CASE_STATUSES,
  formatAmountINR,
  type CourtCaseStatus,
} from "@/lib/constants";
import type { SecretaryCourtCaseRow } from "./secretary/types";

export const COURT_CASE_SYNC_STORAGE_KEY = "fs_ims_court_case_updated";

export function notifyCourtCaseDataChanged(): void {
  try {
    window.localStorage.setItem(
      COURT_CASE_SYNC_STORAGE_KEY,
      String(Date.now())
    );
  } catch {
    // Ignore storage quota / private-browsing errors
  }
}

export interface ComplianceActionFeedback {
  kind: "ok" | "err";
  text: string;
}

export interface ComplianceApprovalTarget {
  id: string;
  case_number: string;
  court_number?: string;
  compliance_amount: number | null;
  payment_reference: string | null;
}

interface ComplianceApprovalModalsProps {
  approveTarget: ComplianceApprovalTarget | null;
  rejectTarget: ComplianceApprovalTarget | null;
  onCloseApprove: () => void;
  onCloseReject: () => void;
  onSuccess: (
    feedback: ComplianceActionFeedback,
    updatedCase: SecretaryCourtCaseRow
  ) => Promise<void> | void;
  onConflictOrError: (
    feedback: ComplianceActionFeedback,
    shouldRefresh: boolean
  ) => Promise<void> | void;
}

export function ComplianceApprovalModals({
  approveTarget,
  rejectTarget,
  onCloseApprove,
  onCloseReject,
  onSuccess,
  onConflictOrError,
}: ComplianceApprovalModalsProps) {
  const [approveNewStatus, setApproveNewStatus] =
    useState<CourtCaseStatus>("Disposed");
  const [approveRemark, setApproveRemark] = useState("");
  const [rejectRemark, setRejectRemark] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Synchronous ref lock prevents double submission within the same render tick
  const submittingRef = useRef(false);

  useEffect(() => {
    if (approveTarget) {
      setApproveNewStatus("Disposed");
      setApproveRemark("");
      setLocalError(null);
    }
  }, [approveTarget]);

  useEffect(() => {
    if (rejectTarget) {
      setRejectRemark("");
      setLocalError(null);
    }
  }, [rejectTarget]);

  useEffect(() => {
    if (!approveTarget && !rejectTarget) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !submittingRef.current) {
        if (approveTarget) onCloseApprove();
        if (rejectTarget) onCloseReject();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [approveTarget, rejectTarget, onCloseApprove, onCloseReject]);

  async function handleConfirmApprove(e: FormEvent) {
    e.preventDefault();
    if (!approveTarget || submittingRef.current) return;

    submittingRef.current = true;
    setSubmitting(true);
    setLocalError(null);

    const target = approveTarget;
    const chosenStatus = approveNewStatus;
    const trimmedRemark = approveRemark.trim();

    try {
      const res = await fetch(
        `/api/court-cases/${target.id}/approve-compliance`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            new_status: chosenStatus,
            ...(trimmedRemark ? { remark: trimmedRemark } : {}),
          }),
        }
      );
      const json = await res.json().catch(() => ({}));

      if (res.status === 409) {
        onCloseApprove();
        await onConflictOrError(
          {
            kind: "err",
            text:
              json.error ||
              "Payment state has already changed. Row refreshed.",
          },
          true
        );
        return;
      }

      if (!res.ok) {
        await onConflictOrError(
          {
            kind: "err",
            text: json.error || "Failed to approve compliance report",
          },
          false
        );
        return;
      }

      notifyCourtCaseDataChanged();
      onCloseApprove();
      await onSuccess(
        {
          kind: "ok",
          text: `Approved compliance report for ${target.case_number}. Case status updated to ${chosenStatus}.`,
        },
        json.courtCase as SecretaryCourtCaseRow
      );
    } catch (err: unknown) {
      await onConflictOrError(
        {
          kind: "err",
          text:
            err instanceof Error
              ? err.message
              : "Failed to approve compliance report",
        },
        false
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  async function handleConfirmReject(e: FormEvent) {
    e.preventDefault();
    if (!rejectTarget || submittingRef.current) return;

    const trimmedRemark = rejectRemark.trim();
    if (trimmedRemark.length < 3) {
      setLocalError(
        "Please enter a remark (at least 3 characters) explaining why the report is rejected."
      );
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setLocalError(null);

    const target = rejectTarget;

    try {
      const res = await fetch(
        `/api/court-cases/${target.id}/reject-compliance`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ remark: trimmedRemark }),
        }
      );
      const json = await res.json().catch(() => ({}));

      if (res.status === 409) {
        onCloseReject();
        await onConflictOrError(
          {
            kind: "err",
            text:
              json.error ||
              "Payment state has already changed. Row refreshed.",
          },
          true
        );
        return;
      }

      if (!res.ok) {
        await onConflictOrError(
          {
            kind: "err",
            text: json.error || "Failed to reject compliance report",
          },
          false
        );
        return;
      }

      notifyCourtCaseDataChanged();
      onCloseReject();
      await onSuccess(
        {
          kind: "ok",
          text: `Rejected compliance report for ${target.case_number}. Returned payment state to Pending.`,
        },
        json.courtCase as SecretaryCourtCaseRow
      );
    } catch (err: unknown) {
      await onConflictOrError(
        {
          kind: "err",
          text:
            err instanceof Error
              ? err.message
              : "Failed to reject compliance report",
        },
        false
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <>
      {approveTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-4 overflow-y-auto"
          onClick={() => {
            if (!submitting) onCloseApprove();
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="approve-compliance-modal-title"
        >
          <div
            className="w-full max-w-md bg-white border border-gray-400 rounded-sm my-10"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-navy text-white px-4 py-2.5 flex items-center justify-between">
              <h3
                id="approve-compliance-modal-title"
                className="text-sm font-semibold"
              >
                Approve Compliance Report
              </h3>
              <button
                type="button"
                disabled={submitting}
                onClick={onCloseApprove}
                className="border border-gray-300 px-2 py-0.5 text-xs rounded-sm hover:bg-navyHover disabled:opacity-50"
              >
                Close
              </button>
            </div>
            <form onSubmit={handleConfirmApprove} className="p-4 space-y-3">
              <p className="text-xs text-gray-700">
                Case <strong>{approveTarget.case_number}</strong> (
                {formatAmountINR(approveTarget.compliance_amount)}, Ref:{" "}
                {approveTarget.payment_reference || "-"}). Choose the updated
                case status upon approval:
              </p>

              <div>
                <label
                  htmlFor="approve_new_status"
                  className="block text-xs font-medium text-gray-700 mb-1"
                >
                  New Case Status
                </label>
                <select
                  id="approve_new_status"
                  value={approveNewStatus}
                  disabled={submitting}
                  onChange={(e) =>
                    setApproveNewStatus(e.target.value as CourtCaseStatus)
                  }
                  className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy disabled:bg-gray-100"
                >
                  {COURT_CASE_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="approve_remark"
                  className="block text-xs font-medium text-gray-700 mb-1"
                >
                  Approval Remark (optional)
                </label>
                <textarea
                  id="approve_remark"
                  rows={2}
                  maxLength={1000}
                  disabled={submitting}
                  value={approveRemark}
                  onChange={(e) => setApproveRemark(e.target.value)}
                  placeholder="Optional remark on compliance approval..."
                  className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy disabled:bg-gray-100"
                />
              </div>

              {localError && (
                <p className="text-xs text-red-700 border border-red-300 bg-red-50/40 px-2.5 py-1.5 rounded-sm">
                  {localError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-gray-200">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onCloseApprove}
                  className="border border-gray-400 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs px-3 py-1.5 rounded-sm disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="bg-navy hover:bg-navyHover text-white text-xs font-medium px-4 py-1.5 rounded-sm disabled:opacity-60"
                >
                  {submitting ? "Approving..." : "Confirm Approval"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {rejectTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-4 overflow-y-auto"
          onClick={() => {
            if (!submitting) onCloseReject();
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="reject-compliance-modal-title"
        >
          <div
            className="w-full max-w-md bg-white border border-gray-400 rounded-sm my-10"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-navy text-white px-4 py-2.5 flex items-center justify-between">
              <h3
                id="reject-compliance-modal-title"
                className="text-sm font-semibold"
              >
                Reject Compliance Report
              </h3>
              <button
                type="button"
                disabled={submitting}
                onClick={onCloseReject}
                className="border border-gray-300 px-2 py-0.5 text-xs rounded-sm hover:bg-navyHover disabled:opacity-50"
              >
                Close
              </button>
            </div>
            <form onSubmit={handleConfirmReject} className="p-4 space-y-3">
              <p className="text-xs text-gray-700">
                Rejecting returns payment state for{" "}
                <strong>{rejectTarget.case_number}</strong> to{" "}
                <strong>Pending</strong> and keeps the current report in
                history.
              </p>

              <div>
                <label
                  htmlFor="reject_remark"
                  className="block text-xs font-medium text-gray-700 mb-1"
                >
                  Rejection Remark *
                </label>
                <textarea
                  id="reject_remark"
                  required
                  minLength={3}
                  maxLength={1000}
                  rows={3}
                  disabled={submitting}
                  value={rejectRemark}
                  onChange={(e) => {
                    setRejectRemark(e.target.value);
                    if (localError) setLocalError(null);
                  }}
                  placeholder="Enter reason for rejection..."
                  className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy disabled:bg-gray-100"
                />
              </div>

              {localError && (
                <p className="text-xs text-red-700 border border-red-300 bg-red-50/40 px-2.5 py-1.5 rounded-sm">
                  {localError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-gray-200">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onCloseReject}
                  className="border border-gray-400 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs px-3 py-1.5 rounded-sm disabled:opacity-60"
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
    </>
  );
}
