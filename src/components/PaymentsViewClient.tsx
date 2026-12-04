"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { formatAmountINR, type UserRole } from "@/lib/constants";
import { StatusBadge, getPaymentStatusTone } from "./StatusBadge";
import {
  DetailHistoryDrawer,
  type DetailDrawerItem,
} from "./DetailHistoryDrawer";
import {
  COURT_CASE_SYNC_STORAGE_KEY,
  ComplianceApprovalModals,
  type ComplianceActionFeedback,
} from "./ComplianceApprovalModals";
import {
  buildCourtCaseDetail,
  type SecretaryCourtCaseRow,
} from "./secretary/types";

interface PaymentCounts {
  pending: number;
  paidNotSent: number;
  sentAwaitingApproval: number;
  approved: number;
  approvedTotalAmount: number;
}

const FILTER_STATES = ["Pending", "Paid", "Sent", "Approved"] as const;

export function PaymentsViewClient({ userRole }: { userRole: UserRole }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const canAct = userRole === "advocate" || userRole === "admin";
  const isSecretary = userRole === "secretary";

  const asOfParam = searchParams.get("asOf");
  const paymentStatus = searchParams.get("paymentStatus") ?? "ALL";
  const fromDate = searchParams.get("from") ?? "";
  const toDate = searchParams.get("to") ?? "";
  const search = searchParams.get("search") ?? "";

  const [counts, setCounts] = useState<PaymentCounts>({
    pending: 0,
    paidNotSent: 0,
    sentAwaitingApproval: 0,
    approved: 0,
    approvedTotalAmount: 0,
  });
  const [payments, setPayments] = useState<SecretaryCourtCaseRow[]>([]);
  const [asOfIST, setAsOfIST] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<ComplianceActionFeedback | null>(null);
  const [selectedDetail, setSelectedDetail] =
    useState<DetailDrawerItem | null>(null);
  const [approveTarget, setApproveTarget] =
    useState<SecretaryCourtCaseRow | null>(null);
  const [rejectTarget, setRejectTarget] =
    useState<SecretaryCourtCaseRow | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const updateParams = useCallback(
    (updates: Record<string, string | null>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(updates)) {
        if (!v || v === "ALL") next.delete(k);
        else next.set(k, v);
      }
      if (asOfParam) next.set("asOf", asOfParam);
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [asOfParam, pathname, router, searchParams]
  );

  const clearFilters = useCallback(() => {
    const next = new URLSearchParams();
    if (asOfParam) next.set("asOf", asOfParam);
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [asOfParam, pathname, router]);

  const fetchPayments = useCallback(
    async (silent = false) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (!silent) setLoading(true);
      setError(null);

      const params = new URLSearchParams();
      if (paymentStatus !== "ALL") params.set("paymentStatus", paymentStatus);
      if (fromDate) params.set("from", fromDate);
      if (toDate) params.set("to", toDate);
      if (search.trim()) params.set("search", search.trim());
      if (asOfParam) params.set("asOf", asOfParam);

      try {
        const res = await fetch(`/api/payments?${params.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Failed to load payments");
        setCounts(json.counts);
        setPayments(json.payments ?? []);
        setAsOfIST(json.asOfIST ?? "");
      } catch (err: unknown) {
        if (err instanceof Error && err.name === "AbortError") return;
        setError(
          err instanceof Error ? err.message : "Failed to load payments"
        );
      } finally {
        if (!controller.signal.aborted && !silent) setLoading(false);
      }
    },
    [asOfParam, fromDate, paymentStatus, search, toDate]
  );

  useEffect(() => {
    void fetchPayments(false);
    return () => {
      abortRef.current?.abort();
    };
  }, [fetchPayments]);

  useEffect(() => {
    function handleStorage(e: StorageEvent) {
      if (e.key === COURT_CASE_SYNC_STORAGE_KEY) {
        void fetchPayments(true);
      }
    }
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [fetchPayments]);

  const hasFilters = Boolean(
    paymentStatus !== "ALL" || fromDate || toDate || search.trim()
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-gray-300 pb-2">
        <div>
          <h2 className="text-lg font-semibold text-gray-800">Payments</h2>
          <p className="text-xs text-gray-600">
            {canAct
              ? "Compliance payment register. Click any row to inspect details, reports and audit history."
              : "Read-only compliance payment register. Click any row to inspect details, reports and audit history."}
          </p>
        </div>
        {asOfIST && (
          <span className="text-xs text-gray-500 whitespace-nowrap">
            As of {asOfIST} (IST)
          </span>
        )}
      </div>

      {/* Plain Top Row Counts */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        <button
          type="button"
          onClick={() =>
            updateParams({
              paymentStatus: paymentStatus === "Pending" ? null : "Pending",
            })
          }
          className={`text-left border rounded-sm px-3 py-2.5 ${
            paymentStatus === "Pending"
              ? "bg-navy text-white border-navy"
              : "bg-white border-gray-300 hover:bg-gray-50"
          }`}
        >
          <p
            className={`text-xs ${
              paymentStatus === "Pending" ? "text-gray-200" : "text-gray-600"
            }`}
          >
            Pending
          </p>
          <p
            className={`text-xl font-semibold mt-1 tabular-nums ${
              paymentStatus === "Pending" ? "text-white" : "text-red-700"
            }`}
          >
            {counts.pending}
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            updateParams({
              paymentStatus: paymentStatus === "Paid" ? null : "Paid",
            })
          }
          className={`text-left border rounded-sm px-3 py-2.5 ${
            paymentStatus === "Paid"
              ? "bg-navy text-white border-navy"
              : "bg-white border-gray-300 hover:bg-gray-50"
          }`}
        >
          <p
            className={`text-xs ${
              paymentStatus === "Paid" ? "text-gray-200" : "text-gray-600"
            }`}
          >
            Paid (not sent)
          </p>
          <p
            className={`text-xl font-semibold mt-1 tabular-nums ${
              paymentStatus === "Paid" ? "text-white" : "text-amber-700"
            }`}
          >
            {counts.paidNotSent}
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            updateParams({
              paymentStatus: paymentStatus === "Sent" ? null : "Sent",
            })
          }
          className={`text-left border rounded-sm px-3 py-2.5 ${
            paymentStatus === "Sent"
              ? "bg-navy text-white border-navy"
              : "bg-white border-gray-300 hover:bg-gray-50"
          }`}
        >
          <p
            className={`text-xs ${
              paymentStatus === "Sent" ? "text-gray-200" : "text-gray-600"
            }`}
          >
            Sent (awaiting approval)
          </p>
          <p
            className={`text-xl font-semibold mt-1 tabular-nums ${
              paymentStatus === "Sent" ? "text-white" : "text-amber-700"
            }`}
          >
            {counts.sentAwaitingApproval}
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            updateParams({
              paymentStatus: paymentStatus === "Approved" ? null : "Approved",
            })
          }
          className={`text-left border rounded-sm px-3 py-2.5 ${
            paymentStatus === "Approved"
              ? "bg-navy text-white border-navy"
              : "bg-white border-gray-300 hover:bg-gray-50"
          }`}
        >
          <p
            className={`text-xs ${
              paymentStatus === "Approved" ? "text-gray-200" : "text-gray-600"
            }`}
          >
            Approved
          </p>
          <p
            className={`text-xl font-semibold mt-1 tabular-nums ${
              paymentStatus === "Approved" ? "text-white" : "text-green-700"
            }`}
          >
            {counts.approved}
          </p>
        </button>

        <div className="border border-gray-300 rounded-sm bg-gray-50 px-3 py-2.5">
          <p className="text-xs text-gray-600">Approved Total Amount</p>
          <p className="text-lg font-semibold text-gray-900 mt-1 tabular-nums">
            {formatAmountINR(counts.approvedTotalAmount)}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-gray-100 border border-gray-300 rounded-sm p-3 flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[200px]">
          <label
            htmlFor="paySearch"
            className="block text-xs font-medium text-gray-700 mb-1"
          >
            Search by Case Number
          </label>
          <input
            id="paySearch"
            type="search"
            value={search}
            onChange={(e) => updateParams({ search: e.target.value })}
            placeholder="Case number, court, or reference"
            className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
          />
        </div>

        <div>
          <label
            htmlFor="payState"
            className="block text-xs font-medium text-gray-700 mb-1"
          >
            Payment State
          </label>
          <select
            id="payState"
            value={paymentStatus}
            onChange={(e) => updateParams({ paymentStatus: e.target.value })}
            className="border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
          >
            <option value="ALL">All states</option>
            {FILTER_STATES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="payFrom"
            className="block text-xs font-medium text-gray-700 mb-1"
          >
            From (IST)
          </label>
          <input
            id="payFrom"
            type="date"
            value={fromDate}
            onChange={(e) => updateParams({ from: e.target.value })}
            className="border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
          />
        </div>

        <div>
          <label
            htmlFor="payTo"
            className="block text-xs font-medium text-gray-700 mb-1"
          >
            To (IST)
          </label>
          <input
            id="payTo"
            type="date"
            value={toDate}
            onChange={(e) => updateParams({ to: e.target.value })}
            className="border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
          />
        </div>

        {hasFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="border border-gray-400 bg-white hover:bg-gray-50 text-gray-800 text-xs px-3 py-1.5 rounded-sm"
          >
            Reset
          </button>
        )}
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

      {error && (
        <div className="border border-red-300 bg-white px-3 py-2 text-sm text-red-700 rounded-sm">
          {error}
        </div>
      )}

      {/* Payments Table */}
      <div className="overflow-x-auto bg-white border border-gray-300 rounded-sm">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="bg-gray-100 border-b border-gray-300">
              <th className="border-r border-gray-300 px-2.5 py-2 text-left font-semibold">
                Court Number
              </th>
              <th className="border-r border-gray-300 px-2.5 py-2 text-left font-semibold">
                Case Number
              </th>
              <th className="border-r border-gray-300 px-2.5 py-2 text-right font-semibold">
                Amount
              </th>
              <th className="border-r border-gray-300 px-2.5 py-2 text-left font-semibold">
                Payment State
              </th>
              <th className="border-r border-gray-300 px-2.5 py-2 text-left font-semibold">
                Reference
              </th>
              <th className="border-r border-gray-300 px-2.5 py-2 text-left font-semibold">
                Paid On
              </th>
              <th className="border-r border-gray-300 px-2.5 py-2 text-left font-semibold">
                Paid By
              </th>
              <th className="border-r border-gray-300 px-2.5 py-2 text-left font-semibold">
                Sent On
              </th>
              <th className="border-r border-gray-300 px-2.5 py-2 text-left font-semibold">
                Approved By
              </th>
              <th className="border-r border-gray-300 px-2.5 py-2 text-left font-semibold">
                Approved On
              </th>
              <th className="border-r border-gray-300 px-2.5 py-2 text-left font-semibold">
                Report
              </th>
              <th className="px-2.5 py-2 text-left font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td
                  colSpan={12}
                  className="px-3 py-6 text-center text-gray-600"
                >
                  Loading payments...
                </td>
              </tr>
            ) : payments.length === 0 ? (
              <tr>
                <td
                  colSpan={12}
                  className="px-3 py-6 text-center text-gray-600"
                >
                  No compliance payments found.
                </td>
              </tr>
            ) : (
              payments.map((p) => (
                <tr
                  key={p.id}
                  onClick={() => setSelectedDetail(buildCourtCaseDetail(p))}
                  className="border-b last:border-b-0 border-gray-200 hover:bg-gray-50 cursor-pointer"
                >
                  <td className="border-r border-gray-200 px-2.5 py-2 whitespace-nowrap">
                    {p.court_number}
                  </td>
                  <td className="border-r border-gray-200 px-2.5 py-2 font-medium text-navy hover:underline whitespace-nowrap">
                    <div>{p.case_number}</div>
                    {p.source_label && (
                      <span
                        className={`inline-block mt-0.5 text-[10px] font-normal no-underline px-1.5 py-0.5 rounded-sm border ${
                          p.source_channel === "whatsapp_simulator" ||
                          p.source_channel === "whatsapp_live"
                            ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                            : "border-gray-300 bg-gray-100 text-gray-700"
                        }`}
                      >
                        {p.source_label}
                      </span>
                    )}
                  </td>
                  <td className="border-r border-gray-200 px-2.5 py-2 text-right font-medium whitespace-nowrap tabular-nums">
                    {formatAmountINR(p.compliance_amount)}
                  </td>
                  <td className="border-r border-gray-200 px-2.5 py-2 whitespace-nowrap">
                    <StatusBadge tone={getPaymentStatusTone(p.payment_status)}>
                      {p.payment_status}
                    </StatusBadge>
                  </td>
                  <td className="border-r border-gray-200 px-2.5 py-2 whitespace-nowrap">
                    {p.payment_reference || "-"}
                  </td>
                  <td className="border-r border-gray-200 px-2.5 py-2 whitespace-nowrap">
                    {p.paid_on_ist || "-"}
                  </td>
                  <td className="border-r border-gray-200 px-2.5 py-2 whitespace-nowrap">
                    {p.paid_by_name || "-"}
                  </td>
                  <td className="border-r border-gray-200 px-2.5 py-2 whitespace-nowrap">
                    {p.sent_on_ist || "-"}
                  </td>
                  <td className="border-r border-gray-200 px-2.5 py-2 whitespace-nowrap">
                    {p.approved_by_name || "-"}
                  </td>
                  <td className="border-r border-gray-200 px-2.5 py-2 whitespace-nowrap">
                    {p.approved_on_ist || "-"}
                  </td>
                  <td
                    className="border-r border-gray-200 px-2.5 py-2 whitespace-nowrap"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {p.current_compliance_report ? (
                      <a
                        href={p.current_compliance_report.downloadUrl}
                        className="text-navy font-medium hover:underline"
                      >
                        Download
                      </a>
                    ) : (
                      <span className="text-gray-500">-</span>
                    )}
                  </td>
                  <td
                    className="px-2.5 py-2 whitespace-nowrap"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {p.payment_status === "Sent" ? (
                      canAct ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setMessage(null);
                              setApproveTarget(p);
                            }}
                            className="bg-navy hover:bg-navyHover text-white px-2.5 py-0.5 rounded-sm font-medium"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMessage(null);
                              setRejectTarget(p);
                            }}
                            className="border border-red-300 bg-white hover:bg-red-50 text-red-700 px-2.5 py-0.5 rounded-sm font-medium"
                          >
                            Reject
                          </button>
                        </div>
                      ) : isSecretary ? (
                        <span className="text-amber-800 font-medium">
                          Awaiting advocate approval
                        </span>
                      ) : (
                        <span className="text-gray-500">-</span>
                      )
                    ) : (
                      <span className="text-gray-500">-</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {canAct && (
        <ComplianceApprovalModals
          approveTarget={approveTarget}
          rejectTarget={rejectTarget}
          onCloseApprove={() => setApproveTarget(null)}
          onCloseReject={() => setRejectTarget(null)}
          onSuccess={async (feedback, updatedCase) => {
            setMessage(feedback);
            if (selectedDetail?.entityId === updatedCase.id) {
              setSelectedDetail(buildCourtCaseDetail(updatedCase));
            }
            await fetchPayments(true);
            router.refresh();
          }}
          onConflictOrError={async (feedback, shouldRefresh) => {
            setMessage(feedback);
            if (shouldRefresh) {
              await fetchPayments(true);
            }
          }}
        />
      )}

      <DetailHistoryDrawer
        item={selectedDetail}
        asOfParam={asOfParam}
        onClose={() => setSelectedDetail(null)}
      />
    </div>
  );
}
