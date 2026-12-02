"use client";

import { useEffect, useState } from "react";
import { StatusBadge } from "./StatusBadge";
import type { AuditEntityType } from "@/lib/constants";
import { formatDateTimeIST } from "@/lib/datetime";

export interface DetailField {
  label: string;
  value: string;
}

export interface DetailDrawerItem {
  entityType: AuditEntityType;
  entityId: string;
  title: string;
  subtitle?: string;
  fields: DetailField[];
}

interface AuditEntry {
  id: string;
  action: string;
  actor: {
    id: string;
    name: string;
    email: string;
    role: string;
  };
  oldValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
  createdAt: string;
}

interface StageHistoryEntry {
  id: string;
  stage: string;
  enteredDateIST: string;
  exitedDateIST: string | null;
  daysSpent: number;
  remarks: string;
  updatedByName: string | null;
  isCurrent: boolean;
}

interface DocumentHistoryEntry {
  id: string;
  kind: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  version: number;
  isCurrent: boolean;
  reportNumber: string | null;
  uploadedByName: string;
  uploadedAtIST: string;
  downloadUrl: string;
}

interface Props {
  item: DetailDrawerItem | null;
  onClose: () => void;
  asOfParam?: string | null;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatValue(val: unknown): string {
  if (val === null || val === undefined || val === "") return "-";
  if (typeof val === "boolean") return val ? "Yes" : "No";
  return String(val);
}

export function DetailHistoryDrawer({ item, onClose, asOfParam }: Props) {
  const [loading, setLoading] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const [stageHistory, setStageHistory] = useState<StageHistoryEntry[]>([]);
  const [documents, setDocuments] = useState<DocumentHistoryEntry[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!item) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [item, onClose]);

  useEffect(() => {
    if (!item) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    const query = asOfParam ? `?asOf=${encodeURIComponent(asOfParam)}` : "";
    fetch(`/api/audit/${item.entityType}/${item.entityId}${query}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load history");
        setAuditLogs(data.auditLogs ?? []);
        setStageHistory(data.stageHistory ?? []);
        setDocuments(data.documents ?? []);
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === "AbortError") return;
        setError(
          err instanceof Error ? err.message : "Failed to load history"
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [item, asOfParam]);

  if (!item) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-4 overflow-y-auto"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="detail-drawer-title"
    >
      <div
        className="w-full max-w-3xl bg-white border border-gray-300 rounded shadow-sm my-6 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-navy text-white px-4 py-3 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 id="detail-drawer-title" className="text-sm font-semibold truncate">
              {item.title}
            </h2>
            {item.subtitle && (
              <p className="text-xs text-gray-200">{item.subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="border border-gray-300 px-2.5 py-1 text-xs rounded-sm hover:bg-navyHover"
          >
            Close
          </button>
        </div>

        <div className="p-4 space-y-5 max-h-[80vh] overflow-y-auto">
          <section>
            <h3 className="text-sm font-semibold text-gray-800 mb-2">
              Details
            </h3>
            <table className="w-full border-collapse border border-gray-300 text-sm">
              <tbody>
                {item.fields.map((f) => (
                  <tr key={f.label}>
                    <th className="w-44 text-left font-medium bg-gray-100 border border-gray-300 px-3 py-1.5 text-gray-700">
                      {f.label}
                    </th>
                    <td className="border border-gray-300 px-3 py-1.5 text-gray-800">
                      {f.value || "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {item.entityType === "CourtCase" && (
            <section>
              <h3 className="text-sm font-semibold text-gray-800 mb-2">
                Documents &amp; Compliance Reports (IST)
              </h3>
              {loading ? (
                <p className="text-sm text-gray-600">Loading...</p>
              ) : documents.length === 0 ? (
                <p className="text-sm text-gray-600">
                  No documents uploaded for this case.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse border border-gray-300 text-xs">
                    <thead>
                      <tr className="bg-gray-100">
                        <th className="border border-gray-300 px-2.5 py-1.5 text-left">
                          Type
                        </th>
                        <th className="border border-gray-300 px-2.5 py-1.5 text-left">
                          File Name
                        </th>
                        <th className="border border-gray-300 px-2.5 py-1.5 text-left">
                          Version
                        </th>
                        <th className="border border-gray-300 px-2.5 py-1.5 text-left">
                          Size
                        </th>
                        <th className="border border-gray-300 px-2.5 py-1.5 text-left">
                          Uploaded By / At
                        </th>
                        <th className="border border-gray-300 px-2.5 py-1.5 text-left">
                          Download
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {documents.map((doc) => (
                        <tr key={doc.id}>
                          <td className="border border-gray-300 px-2.5 py-1.5 whitespace-nowrap">
                            {doc.kind === "COMPLIANCE_REPORT"
                              ? "Compliance Report"
                              : "Case Document"}
                          </td>
                          <td className="border border-gray-300 px-2.5 py-1.5">
                            <div className="font-medium text-gray-800">
                              {doc.originalName}
                            </div>
                            {doc.reportNumber && (
                              <div className="text-gray-600">
                                Report No: {doc.reportNumber}
                              </div>
                            )}
                          </td>
                          <td className="border border-gray-300 px-2.5 py-1.5 whitespace-nowrap">
                            <StatusBadge
                              tone={doc.isCurrent ? "green" : "neutral"}
                            >
                              v{doc.version}
                              {doc.isCurrent ? " (Current)" : " (Previous)"}
                            </StatusBadge>
                          </td>
                          <td className="border border-gray-300 px-2.5 py-1.5 whitespace-nowrap">
                            {formatFileSize(doc.sizeBytes)}
                          </td>
                          <td className="border border-gray-300 px-2.5 py-1.5 whitespace-nowrap">
                            <div>{doc.uploadedByName}</div>
                            <div className="text-gray-600">
                              {doc.uploadedAtIST}
                            </div>
                          </td>
                          <td className="border border-gray-300 px-2.5 py-1.5 whitespace-nowrap">
                            <a
                              href={doc.downloadUrl}
                              className="text-navy font-medium hover:underline"
                            >
                              Download
                            </a>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {item.entityType === "FileRecord" && (
            <section>
              <h3 className="text-sm font-semibold text-gray-800 mb-2">
                Secretariat Stage History (IST)
              </h3>
              {loading ? (
                <p className="text-sm text-gray-600">Loading...</p>
              ) : stageHistory.length === 0 ? (
                <p className="text-sm text-gray-600">No stage records.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse border border-gray-300 text-xs">
                    <thead>
                      <tr className="bg-gray-100">
                        <th className="border border-gray-300 px-2.5 py-1.5 text-left">
                          Stage
                        </th>
                        <th className="border border-gray-300 px-2.5 py-1.5 text-left">
                          Entered
                        </th>
                        <th className="border border-gray-300 px-2.5 py-1.5 text-left">
                          Exited
                        </th>
                        <th className="border border-gray-300 px-2.5 py-1.5 text-left">
                          Days
                        </th>
                        <th className="border border-gray-300 px-2.5 py-1.5 text-left">
                          Updated By
                        </th>
                        <th className="border border-gray-300 px-2.5 py-1.5 text-left">
                          Remarks
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {stageHistory.map((step) => (
                        <tr key={step.id}>
                          <td className="border border-gray-300 px-2.5 py-1.5 font-medium">
                            {step.stage}
                            {step.isCurrent ? " (Current)" : ""}
                          </td>
                          <td className="border border-gray-300 px-2.5 py-1.5 whitespace-nowrap">
                            {step.enteredDateIST}
                          </td>
                          <td className="border border-gray-300 px-2.5 py-1.5 whitespace-nowrap">
                            {step.exitedDateIST ?? "-"}
                          </td>
                          <td className="border border-gray-300 px-2.5 py-1.5 whitespace-nowrap">
                            {step.daysSpent}
                          </td>
                          <td className="border border-gray-300 px-2.5 py-1.5 whitespace-nowrap">
                            {step.updatedByName ?? "-"}
                          </td>
                          <td className="border border-gray-300 px-2.5 py-1.5">
                            {step.remarks || "-"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          <section>
            <h3 className="text-sm font-semibold text-gray-800 mb-2">
              Audit Log (IST)
            </h3>

            {error && (
              <p className="text-sm text-red-700 border border-red-300 px-3 py-2 rounded-sm">
                {error}
              </p>
            )}

            {loading ? (
              <p className="text-sm text-gray-600">Loading...</p>
            ) : auditLogs.length === 0 ? (
              <p className="text-sm text-gray-600">No audit entries.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse border border-gray-300 text-xs">
                  <thead>
                    <tr className="bg-gray-100">
                      <th className="border border-gray-300 px-2.5 py-1.5 text-left">
                        Date / Time (IST)
                      </th>
                      <th className="border border-gray-300 px-2.5 py-1.5 text-left">
                        Action
                      </th>
                      <th className="border border-gray-300 px-2.5 py-1.5 text-left">
                        User
                      </th>
                      <th className="border border-gray-300 px-2.5 py-1.5 text-left">
                        Changes
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLogs.map((log) => {
                      const keys = Array.from(
                        new Set([
                          ...Object.keys(log.oldValues ?? {}),
                          ...Object.keys(log.newValues ?? {}),
                        ])
                      );
                      const shownKeys =
                        log.action === "UPDATE"
                          ? keys.filter(
                              (k) =>
                                formatValue(log.oldValues?.[k]) !==
                                formatValue(log.newValues?.[k])
                            )
                          : keys;

                      return (
                        <tr key={log.id}>
                          <td className="border border-gray-300 px-2.5 py-1.5 whitespace-nowrap align-top">
                            {formatDateTimeIST(log.createdAt)}
                          </td>
                          <td className="border border-gray-300 px-2.5 py-1.5 whitespace-nowrap align-top">
                            <StatusBadge
                              tone={
                                log.action === "CREATE"
                                  ? "green"
                                  : log.action === "DELETE"
                                    ? "red"
                                    : "amber"
                              }
                            >
                              {log.action}
                            </StatusBadge>
                          </td>
                          <td className="border border-gray-300 px-2.5 py-1.5 whitespace-nowrap align-top">
                            {log.actor.name}
                          </td>
                          <td className="border border-gray-300 px-2.5 py-1.5 align-top">
                            {shownKeys.length === 0 ? (
                              "-"
                            ) : (
                              <ul className="space-y-0.5">
                                {shownKeys.map((k) => (
                                  <li key={k}>
                                    <span className="font-medium">
                                      {k.replace(/_/g, " ")}:
                                    </span>{" "}
                                    {log.action === "UPDATE"
                                      ? `${formatValue(log.oldValues?.[k])} -> ${formatValue(log.newValues?.[k])}`
                                      : formatValue(
                                          log.newValues?.[k] ??
                                            log.oldValues?.[k]
                                        )}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
