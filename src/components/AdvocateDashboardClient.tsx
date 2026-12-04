"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useSearchParams } from "next/navigation";
import {
  COURT_CASE_STATUSES,
  PAYMENT_STATUSES,
  formatAmountINR,
  type CourtCaseStatus,
} from "@/lib/constants";
import {
  StatusBadge,
  getCaseStatusTone,
  getPaymentStatusTone,
} from "./StatusBadge";
import {
  DetailHistoryDrawer,
  type DetailDrawerItem,
} from "./DetailHistoryDrawer";
import {
  COURT_CASE_SYNC_STORAGE_KEY,
  ComplianceApprovalModals,
  notifyCourtCaseDataChanged,
  type ComplianceActionFeedback,
} from "./ComplianceApprovalModals";
import { getTodayISTDateString } from "@/lib/datetime";
import {
  buildCourtCaseDetail,
  type SecretaryCourtCaseRow,
} from "./secretary/types";
import { GoogleFormsReviewPanel } from "./GoogleFormsReviewPanel";

interface CourtCaseRow extends SecretaryCourtCaseRow {
  daysUntilHearing: number;
}

export function AdvocateDashboardClient() {
  const searchParams = useSearchParams();
  const focusCaseId = searchParams.get("caseId");
  const openedCaseIdRef = useRef<string | null>(null);

  const [cases, setCases] = useState<CourtCaseRow[]>([]);
  const [awaitingApprovalCount, setAwaitingApprovalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [paymentFilter, setPaymentFilter] = useState("ALL");

  // Extended court case form fields in exact requested order
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingRow, setEditingRow] = useState<CourtCaseRow | null>(null);
  const [courtNumber, setCourtNumber] = useState("");
  const [caseNumber, setCaseNumber] = useState("");
  const [contemptNumber, setContemptNumber] = useState("");
  const [ritNumber, setRitNumber] = useState("");
  const [token, setToken] = useState("");
  const [status, setStatus] = useState<CourtCaseStatus>("Admission");
  const [hearingDate, setHearingDate] = useState(() => getTodayISTDateString());
  const [complianceAmount, setComplianceAmount] = useState("");
  const [documentFile, setDocumentFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<ComplianceActionFeedback | null>(null);
  const [historyItem, setHistoryItem] = useState<DetailDrawerItem | null>(null);

  // Shared Approve / Reject modal targets
  const [approveTarget, setApproveTarget] = useState<CourtCaseRow | null>(null);
  const [rejectTarget, setRejectTarget] = useState<CourtCaseRow | null>(null);

  const fetchCases = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (paymentFilter !== "ALL") params.set("paymentStatus", paymentFilter);
      const res = await fetch(`/api/court-cases?${params.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load cases");
      setCases(json.cases ?? []);
      setAwaitingApprovalCount(json.awaitingApprovalCount ?? 0);
    } catch (err: unknown) {
      setMessage({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to load cases",
      });
    } finally {
      setLoading(false);
    }
  }, [paymentFilter, search, statusFilter]);

  useEffect(() => {
    void fetchCases();
  }, [fetchCases]);

  useEffect(() => {
    if (!focusCaseId || openedCaseIdRef.current === focusCaseId) return;
    const match = cases.find((c) => c.id === focusCaseId);
    if (match) {
      openedCaseIdRef.current = focusCaseId;
      setHistoryItem(buildCourtCaseDetail(match));
    }
  }, [cases, focusCaseId]);

  useEffect(() => {
    function handleStorage(e: StorageEvent) {
      if (e.key === COURT_CASE_SYNC_STORAGE_KEY) {
        void fetchCases();
      }
    }
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [fetchCases]);

  function resetForm() {
    setEditingId(null);
    setEditingRow(null);
    setCourtNumber("");
    setCaseNumber("");
    setContemptNumber("");
    setRitNumber("");
    setToken("");
    setStatus("Admission");
    setHearingDate(getTodayISTDateString());
    setComplianceAmount("");
    setDocumentFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function startEdit(c: CourtCaseRow) {
    setEditingId(c.id);
    setEditingRow(c);
    setCourtNumber(c.court_number);
    setCaseNumber(c.case_number);
    setContemptNumber(c.contempt_number || "");
    setRitNumber(c.rit_number || "");
    setToken(c.token || "");
    setStatus(c.status as CourtCaseStatus);
    setHearingDate(c.hearing_date || c.date);
    setComplianceAmount(
      c.compliance_amount !== null && c.compliance_amount !== undefined
        ? String(c.compliance_amount)
        : ""
    );
    setDocumentFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    setMessage(null);
    window.scrollTo({ top: 0 });
  }

  const isPaymentLocked =
    editingRow?.payment_status === "Paid" ||
    editingRow?.payment_status === "Sent";
  const isPaymentApproved = editingRow?.payment_status === "Approved";

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;

    if (!editingId && !documentFile) {
      setMessage({
        kind: "err",
        text: "Please upload a case document (PDF, DOC, or DOCX, max 10 MB).",
      });
      return;
    }

    if (
      status === "Compliance" &&
      !isPaymentLocked &&
      !isPaymentApproved &&
      (!complianceAmount.trim() || Number(complianceAmount) <= 0)
    ) {
      setMessage({
        kind: "err",
        text: "Enter a positive compliance amount when status is Compliance.",
      });
      return;
    }

    setSaving(true);
    setMessage(null);

    try {
      const formData = new FormData();
      formData.set("court_number", courtNumber.trim());
      formData.set("case_number", caseNumber.trim());
      formData.set("contempt_number", contemptNumber.trim());
      formData.set("rit_number", ritNumber.trim());
      formData.set("token", token.trim());
      formData.set("status", status);
      formData.set("hearing_date", hearingDate);
      if (status === "Compliance" && complianceAmount.trim()) {
        formData.set("compliance_amount", complianceAmount.trim());
      }
      if (documentFile) {
        formData.set("document", documentFile);
      }

      const res = await fetch(
        editingId ? `/api/court-cases/${editingId}` : "/api/court-cases",
        {
          method: editingId ? "PATCH" : "POST",
          body: formData,
        }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save court case");
      setMessage({
        kind: "ok",
        text: editingId
          ? `Updated ${caseNumber.trim()}.`
          : `Added ${caseNumber.trim()}.`,
      });
      notifyCourtCaseDataChanged();
      resetForm();
      await fetchCases();
    } catch (err: unknown) {
      setMessage({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to save court case",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleArchive(c: CourtCaseRow) {
    if (!window.confirm(`Archive court case "${c.case_number}"?`)) return;
    setMessage(null);
    try {
      const res = await fetch(`/api/court-cases/${c.id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to archive case");
      if (editingId === c.id) resetForm();
      setMessage({ kind: "ok", text: `Archived ${c.case_number}.` });
      notifyCourtCaseDataChanged();
      await fetchCases();
    } catch (err: unknown) {
      setMessage({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to archive case",
      });
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-300 pb-2">
        <div>
          <h2 className="text-lg font-semibold text-gray-800">Court Cases</h2>
          <p className="text-xs text-gray-600">
            Add, update, upload documents, review compliance reports, or archive
            court cases. All actions are logged (IST).
          </p>
        </div>

        {/* Reports awaiting advocate approval counter */}
        <button
          type="button"
          onClick={() =>
            setPaymentFilter((prev) => (prev === "Sent" ? "ALL" : "Sent"))
          }
          className={`border rounded-sm px-3 py-1.5 text-xs text-left ${
            paymentFilter === "Sent"
              ? "bg-navy text-white border-navy"
              : awaitingApprovalCount > 0
                ? "bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100"
                : "bg-gray-50 border-gray-300 text-gray-700"
          }`}
        >
          <span className="font-semibold">
            Reports awaiting approval: {awaitingApprovalCount}
          </span>
          {awaitingApprovalCount > 0 && (
            <span className="ml-2 underline">
              {paymentFilter === "Sent" ? "Show all" : "Filter"}
            </span>
          )}
        </button>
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

      {/* Pending Review Queue for unverified / conflicting Google Form submissions */}
      <GoogleFormsReviewPanel onCaseImported={fetchCases} />

      {/* Extended Court Case Form (exact field order) */}
      <section className="border border-gray-300 rounded-sm bg-white">
        <div className="bg-gray-100 border-b border-gray-300 px-3 py-2 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-gray-800">
            {editingId ? "Edit Court Case" : "Add Court Case"}
          </h3>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs text-navy underline"
            >
              Cancel edit
            </button>
          )}
        </div>

        <form
          onSubmit={handleSubmit}
          className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
        >
          {/* 1. court_number */}
          <div>
            <label
              htmlFor="court_number"
              className="block text-xs font-medium text-gray-700 mb-1"
            >
              Court Number *
            </label>
            <input
              id="court_number"
              name="court_number"
              type="text"
              required
              value={courtNumber}
              onChange={(e) => setCourtNumber(e.target.value)}
              className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
            />
          </div>

          {/* 2. case_number */}
          <div>
            <label
              htmlFor="case_number"
              className="block text-xs font-medium text-gray-700 mb-1"
            >
              Case Number *
            </label>
            <input
              id="case_number"
              name="case_number"
              type="text"
              required
              value={caseNumber}
              onChange={(e) => setCaseNumber(e.target.value)}
              className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
            />
          </div>

          {/* 3. contempt_number */}
          <div>
            <label
              htmlFor="contempt_number"
              className="block text-xs font-medium text-gray-700 mb-1"
            >
              Contempt Number
            </label>
            <input
              id="contempt_number"
              name="contempt_number"
              type="text"
              value={contemptNumber}
              onChange={(e) => setContemptNumber(e.target.value)}
              className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
            />
          </div>

          {/* 4. RIT NO */}
          <div>
            <label
              htmlFor="rit_number"
              className="block text-xs font-medium text-gray-700 mb-1"
            >
              RIT No
            </label>
            <input
              id="rit_number"
              name="rit_number"
              type="text"
              value={ritNumber}
              onChange={(e) => setRitNumber(e.target.value)}
              className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
            />
          </div>

          {/* 5. token */}
          <div>
            <label
              htmlFor="token"
              className="block text-xs font-medium text-gray-700 mb-1"
            >
              Token
            </label>
            <input
              id="token"
              name="token"
              type="text"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
            />
          </div>

          {/* 6. status */}
          <div>
            <label
              htmlFor="status"
              className="block text-xs font-medium text-gray-700 mb-1"
            >
              Status *
            </label>
            <select
              id="status"
              name="status"
              required
              disabled={isPaymentLocked}
              value={status}
              onChange={(e) => setStatus(e.target.value as CourtCaseStatus)}
              className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy disabled:bg-gray-100"
            >
              {COURT_CASE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            {isPaymentLocked && (
              <p className="text-[11px] text-amber-700 mt-0.5">
                Locked while payment is {editingRow?.payment_status}. Use
                Approve or Reject below.
              </p>
            )}
          </div>

          {/* 7. hearing_date */}
          <div>
            <label
              htmlFor="hearing_date"
              className="block text-xs font-medium text-gray-700 mb-1"
            >
              Hearing Date (IST) *
            </label>
            <input
              id="hearing_date"
              name="hearing_date"
              type="date"
              required
              value={hearingDate}
              onChange={(e) => setHearingDate(e.target.value)}
              className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
            />
          </div>

          {/* Conditional Compliance Amount */}
          {status === "Compliance" && (
            <div>
              <label
                htmlFor="compliance_amount"
                className="block text-xs font-medium text-gray-700 mb-1"
              >
                Compliance Amount (INR) *
              </label>
              <input
                id="compliance_amount"
                name="compliance_amount"
                type="number"
                step="0.01"
                min="0.01"
                required={!isPaymentLocked && !isPaymentApproved}
                disabled={isPaymentLocked || isPaymentApproved}
                value={complianceAmount}
                onChange={(e) => setComplianceAmount(e.target.value)}
                placeholder="e.g., 250000"
                className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy disabled:bg-gray-100"
              />
            </div>
          )}

          {/* 8. document */}
          <div className="sm:col-span-2 lg:col-span-4">
            <label
              htmlFor="document"
              className="block text-xs font-medium text-gray-700 mb-1"
            >
              Case Document (PDF, DOC, DOCX — max 10 MB){" "}
              {editingId ? "(optional to replace)" : "*"}
            </label>
            <input
              ref={fileInputRef}
              id="document"
              name="document"
              type="file"
              accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              required={!editingId}
              onChange={(e) => setDocumentFile(e.target.files?.[0] ?? null)}
              className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-xs bg-white"
            />
            {editingId && editingRow?.current_document && (
              <p className="text-xs text-gray-600 mt-1">
                Current file:{" "}
                <a
                  href={editingRow.current_document.downloadUrl}
                  className="text-navy underline"
                >
                  {editingRow.current_document.originalName} (v
                  {editingRow.current_document.version})
                </a>
                . Leave blank to keep it; uploading a new file keeps the old
                version in history.
              </p>
            )}
          </div>

          <div className="sm:col-span-2 lg:col-span-4 flex justify-end gap-2 pt-1">
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="border border-gray-400 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs px-3 py-1.5 rounded-sm"
              >
                Reset
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="bg-navy hover:bg-navyHover text-white text-xs font-medium px-4 py-1.5 rounded-sm disabled:opacity-60"
            >
              {saving ? "Saving..." : editingId ? "Save Changes" : "Add Case"}
            </button>
          </div>
        </form>
      </section>

      {/* Filters + Table */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-end gap-3 bg-gray-100 border border-gray-300 rounded-sm p-3">
          <div className="flex-1 min-w-[200px]">
            <label
              htmlFor="caseSearch"
              className="block text-xs font-medium text-gray-700 mb-1"
            >
              Search
            </label>
            <input
              id="caseSearch"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Court, case, contempt, RIT No, or token"
              className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
            />
          </div>

          <div>
            <label
              htmlFor="statusFilter"
              className="block text-xs font-medium text-gray-700 mb-1"
            >
              Status
            </label>
            <select
              id="statusFilter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
            >
              <option value="ALL">All statuses</option>
              {COURT_CASE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="paymentFilter"
              className="block text-xs font-medium text-gray-700 mb-1"
            >
              Payment State
            </label>
            <select
              id="paymentFilter"
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value)}
              className="border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
            >
              <option value="ALL">All payment states</option>
              {PAYMENT_STATUSES.map((ps) => (
                <option key={ps} value={ps}>
                  {ps}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse border border-gray-300 text-sm">
            <thead>
              <tr className="bg-gray-100 text-xs">
                <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                  Court / Case Details
                </th>
                <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                  Status
                </th>
                <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                  Hearing Date (IST)
                </th>
                <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                  Document
                </th>
                <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                  Compliance Payment &amp; Report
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
                    colSpan={6}
                    className="border border-gray-300 px-3 py-4 text-center text-gray-600"
                  >
                    Loading...
                  </td>
                </tr>
              ) : cases.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="border border-gray-300 px-3 py-4 text-center text-gray-600"
                  >
                    No court cases found.
                  </td>
                </tr>
              ) : (
                cases.map((c) => (
                  <tr
                    key={c.id}
                    className={`hover:bg-gray-50 align-top ${
                      focusCaseId === c.id ? "bg-emerald-50/70" : ""
                    }`}
                  >
                    <td className="border border-gray-300 px-3 py-2">
                      <div className="font-medium text-gray-900">
                        {c.case_number}
                      </div>
                      <div className="text-xs text-gray-600">
                        {c.court_number}
                      </div>
                      {c.source_label && (
                        <span
                          className={`inline-block mt-0.5 text-[10px] font-medium px-1.5 py-0.5 rounded-sm border ${
                            c.source_channel === "whatsapp_simulator" ||
                            c.source_channel === "whatsapp_live"
                              ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                              : "border-gray-300 bg-gray-100 text-gray-700"
                          }`}
                        >
                          {c.source_label}
                        </span>
                      )}
                      {(c.contempt_number || c.rit_number || c.token) && (
                        <div className="text-[11px] text-gray-500 mt-0.5 space-x-2">
                          {c.contempt_number && (
                            <span>Contempt: {c.contempt_number}</span>
                          )}
                          {c.rit_number && <span>RIT: {c.rit_number}</span>}
                          {c.token && <span>Token: {c.token}</span>}
                        </div>
                      )}
                    </td>
                    <td className="border border-gray-300 px-3 py-2 whitespace-nowrap">
                      <StatusBadge tone={getCaseStatusTone(c.status)}>
                        {c.status}
                      </StatusBadge>
                    </td>
                    <td className="border border-gray-300 px-3 py-2 whitespace-nowrap text-xs">
                      <div className="font-medium text-gray-800">
                        {c.hearingDateFormattedIST}
                      </div>
                      <div className="mt-0.5">
                        {!c.isPending ? (
                          <span className="text-green-700">Disposed</span>
                        ) : c.isOverdue ? (
                          <span className="text-red-700 font-medium">
                            Overdue ({Math.abs(c.daysUntilHearing)}d)
                          </span>
                        ) : c.daysUntilHearing === 0 ? (
                          <span className="text-amber-700 font-medium">
                            Today
                          </span>
                        ) : (
                          <span className="text-gray-600">
                            Pending ({c.daysUntilHearing}d)
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="border border-gray-300 px-3 py-2 text-xs">
                      {c.current_document ? (
                        <div>
                          <a
                            href={c.current_document.downloadUrl}
                            className="text-navy font-medium hover:underline break-all"
                          >
                            {c.current_document.originalName}
                          </a>
                          <div className="text-[11px] text-gray-500">
                            v{c.current_document.version}
                          </div>
                        </div>
                      ) : (
                        <span className="text-gray-500">None</span>
                      )}
                    </td>
                    <td className="border border-gray-300 px-3 py-2 text-xs space-y-1">
                      {c.payment_status === "Not due" ? (
                        <span className="text-gray-500">Not due</span>
                      ) : (
                        <>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge
                              tone={getPaymentStatusTone(c.payment_status)}
                            >
                              {c.payment_status}
                            </StatusBadge>
                            {c.compliance_amount !== null && (
                              <span className="font-semibold text-gray-800">
                                {formatAmountINR(c.compliance_amount)}
                              </span>
                            )}
                          </div>

                          {c.payment_status === "Pending" &&
                            c.rejection_remark && (
                              <div className="text-red-700 text-[11px]">
                                Rejected remark: {c.rejection_remark}
                              </div>
                            )}

                          {c.payment_status === "Paid" && (
                            <div className="text-gray-600 text-[11px]">
                              Paid — awaiting dispatch from Secretary
                            </div>
                          )}

                          {c.payment_status === "Sent" && (
                            <div className="border border-amber-300 bg-amber-50/50 p-2 rounded-sm space-y-1.5">
                              <div className="font-semibold text-amber-800">
                                Compliance report received
                              </div>
                              <div className="text-[11px] text-gray-700 space-y-0.5">
                                <div>
                                  Amount: {formatAmountINR(c.compliance_amount)}{" "}
                                  | Ref: {c.payment_reference || "-"}
                                </div>
                                <div>
                                  Paid on: {c.paid_on_ist || "-"} | By:{" "}
                                  {c.paid_by_name || "-"}
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                {c.current_compliance_report && (
                                  <a
                                    href={c.current_compliance_report.downloadUrl}
                                    className="text-navy font-medium underline"
                                  >
                                    Download Report
                                  </a>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMessage(null);
                                    setApproveTarget(c);
                                  }}
                                  className="bg-navy hover:bg-navyHover text-white px-2.5 py-0.5 rounded-sm font-medium"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMessage(null);
                                    setRejectTarget(c);
                                  }}
                                  className="border border-red-300 bg-white hover:bg-red-50 text-red-700 px-2 py-0.5 rounded-sm font-medium"
                                >
                                  Reject
                                </button>
                              </div>
                            </div>
                          )}

                          {c.payment_status === "Approved" && (
                            <div className="space-y-0.5">
                              <div className="text-green-700 font-medium">
                                Compliance report ready (Approved)
                              </div>
                              {c.current_compliance_report && (
                                <a
                                  href={c.current_compliance_report.downloadUrl}
                                  className="text-navy font-medium hover:underline inline-block"
                                >
                                  Download Report (
                                  {c.current_compliance_report.reportNumber})
                                </a>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </td>
                    <td className="border border-gray-300 px-3 py-2 whitespace-nowrap space-x-2 text-xs">
                      <button
                        type="button"
                        onClick={() => startEdit(c)}
                        className="text-navy hover:underline"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setHistoryItem(buildCourtCaseDetail(c))}
                        className="text-navy hover:underline"
                      >
                        History
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleArchive(c)}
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
      </section>

      <ComplianceApprovalModals
        approveTarget={approveTarget}
        rejectTarget={rejectTarget}
        onCloseApprove={() => setApproveTarget(null)}
        onCloseReject={() => setRejectTarget(null)}
        onSuccess={async (feedback, updatedCase) => {
          setMessage(feedback);
          if (historyItem?.entityId === updatedCase.id) {
            setHistoryItem(buildCourtCaseDetail(updatedCase));
          }
          await fetchCases();
        }}
        onConflictOrError={async (feedback, shouldRefresh) => {
          setMessage(feedback);
          if (shouldRefresh) {
            await fetchCases();
          }
        }}
      />

      <DetailHistoryDrawer
        item={historyItem}
        onClose={() => setHistoryItem(null)}
      />
    </div>
  );
}
