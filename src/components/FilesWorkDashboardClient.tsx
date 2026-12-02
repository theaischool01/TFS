"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  SECRETARIAT_STAGES,
  WORK_ITEM_STATUSES,
  type SecretariatStage,
  type UserRole,
  type WorkItemStatus,
} from "@/lib/constants";
import { StatusBadge, getWorkStatusTone } from "./StatusBadge";
import {
  DetailHistoryDrawer,
  type DetailDrawerItem,
} from "./DetailHistoryDrawer";
import { formatDateIST, getTodayISTDateString } from "@/lib/datetime";

interface DepartmentOption {
  id: string;
  name: string;
  code: string;
}

interface FileRow {
  id: string;
  file_number: string;
  subject: string;
  department_id: string;
  department_name: string;
  current_stage: SecretariatStage;
  next_stage: SecretariatStage | null;
  stage_entered_date_ist: string;
  days_in_stage: number;
  urgent: boolean;
  due_date: string;
  remarks: string;
  isPendingTooLong: boolean;
  isOverdue: boolean;
}

interface WorkItemRow {
  id: string;
  title: string;
  department_id: string;
  department_name: string;
  owner: string;
  status: WorkItemStatus;
  due_date: string;
  isOverdue: boolean;
}

interface Props {
  userRole: UserRole;
  userDepartmentId: string | null;
  userDepartmentName: string | null;
}

export function FilesWorkDashboardClient({
  userRole,
  userDepartmentId,
  userDepartmentName,
}: Props) {
  const isAdmin = userRole === "admin";
  const [activeTab, setActiveTab] = useState<"files" | "work">("files");
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [files, setFiles] = useState<FileRow[]>([]);
  const [workItems, setWorkItems] = useState<WorkItemRow[]>([]);
  const [pendingLimit, setPendingLimit] = useState(5);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState("ALL");
  const [deptFilter, setDeptFilter] = useState("ALL");
  const [urgentOnly, setUrgentOnly] = useState(false);

  const [message, setMessage] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);
  const [historyItem, setHistoryItem] = useState<DetailDrawerItem | null>(null);

  // File modal
  const [fileModalOpen, setFileModalOpen] = useState(false);
  const [editingFileId, setEditingFileId] = useState<string | null>(null);
  const [fileNumber, setFileNumber] = useState("");
  const [subject, setSubject] = useState("");
  const [fileDeptId, setFileDeptId] = useState(userDepartmentId ?? "");
  const [currentStage, setCurrentStage] = useState<SecretariatStage>("Section");
  const [urgent, setUrgent] = useState(false);
  const [dueDate, setDueDate] = useState(() => getTodayISTDateString());
  const [remarks, setRemarks] = useState("");
  const [savingFile, setSavingFile] = useState(false);

  // Stage move modal
  const [moveTarget, setMoveTarget] = useState<FileRow | null>(null);
  const [moveStage, setMoveStage] = useState<SecretariatStage>("Section");
  const [moveRemarks, setMoveRemarks] = useState("");

  // Work item modal
  const [workModalOpen, setWorkModalOpen] = useState(false);
  const [editingWorkId, setEditingWorkId] = useState<string | null>(null);
  const [workTitle, setWorkTitle] = useState("");
  const [workDeptId, setWorkDeptId] = useState(userDepartmentId ?? "");
  const [workOwner, setWorkOwner] = useState("");
  const [workStatus, setWorkStatus] = useState<WorkItemStatus>("Not Started");
  const [workDueDate, setWorkDueDate] = useState(() => getTodayISTDateString());
  const [savingWork, setSavingWork] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const fp = new URLSearchParams();
      if (search.trim()) fp.set("search", search.trim());
      if (stageFilter !== "ALL") fp.set("stage", stageFilter);
      if (isAdmin && deptFilter !== "ALL") fp.set("departmentId", deptFilter);
      if (urgentOnly) fp.set("urgent", "true");

      const wp = new URLSearchParams();
      if (isAdmin && deptFilter !== "ALL") wp.set("departmentId", deptFilter);

      const [deptRes, filesRes, workRes] = await Promise.all([
        fetch("/api/departments", { cache: "no-store" }),
        fetch(`/api/files?${fp.toString()}`, { cache: "no-store" }),
        fetch(`/api/work-items?${wp.toString()}`, { cache: "no-store" }),
      ]);

      const [deptJson, filesJson, workJson] = await Promise.all([
        deptRes.json(),
        filesRes.json(),
        workRes.json(),
      ]);

      if (!filesRes.ok) throw new Error(filesJson.error || "Failed to load files");
      if (!workRes.ok)
        throw new Error(workJson.error || "Failed to load work items");

      setDepartments(deptJson.departments ?? []);
      setFiles(filesJson.files ?? []);
      if (filesJson.filePendingThresholdDays) {
        setPendingLimit(filesJson.filePendingThresholdDays);
      }
      setWorkItems(workJson.workItems ?? []);
    } catch (err: unknown) {
      setMessage({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to load records",
      });
    } finally {
      setLoading(false);
    }
  }, [search, stageFilter, deptFilter, urgentOnly, isAdmin]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function openCreateFile() {
    setEditingFileId(null);
    setFileNumber("");
    setSubject("");
    setFileDeptId(userDepartmentId ?? departments[0]?.id ?? "");
    setCurrentStage("Section");
    setUrgent(false);
    setDueDate(getTodayISTDateString());
    setRemarks("");
    setFileModalOpen(true);
  }

  function openEditFile(f: FileRow) {
    setEditingFileId(f.id);
    setFileNumber(f.file_number);
    setSubject(f.subject);
    setFileDeptId(f.department_id);
    setCurrentStage(f.current_stage);
    setUrgent(f.urgent);
    setDueDate(f.due_date);
    setRemarks(f.remarks);
    setFileModalOpen(true);
  }

  async function handleSaveFile(e: FormEvent) {
    e.preventDefault();
    setSavingFile(true);
    setMessage(null);
    try {
      const payload = {
        file_number: fileNumber.trim(),
        subject: subject.trim(),
        department_id: isAdmin ? fileDeptId : userDepartmentId,
        current_stage: currentStage,
        urgent,
        due_date: dueDate,
        remarks: remarks.trim(),
      };
      const res = await fetch(
        editingFileId ? `/api/files/${editingFileId}` : "/api/files",
        {
          method: editingFileId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save file");
      setFileModalOpen(false);
      setMessage({
        kind: "ok",
        text: editingFileId
          ? `Updated file ${payload.file_number}.`
          : `Added file ${payload.file_number}.`,
      });
      await loadData();
    } catch (err: unknown) {
      setMessage({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to save file",
      });
    } finally {
      setSavingFile(false);
    }
  }

  function openMoveModal(f: FileRow) {
    setMoveTarget(f);
    setMoveStage(f.next_stage ?? f.current_stage);
    setMoveRemarks("");
  }

  async function handleMoveStage(e: FormEvent) {
    e.preventDefault();
    if (!moveTarget) return;
    setSavingFile(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/files/${moveTarget.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          current_stage: moveStage,
          remarks:
            moveRemarks.trim() ||
            `Moved from ${moveTarget.current_stage} to ${moveStage}.`,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to move file");
      setMoveTarget(null);
      setMessage({
        kind: "ok",
        text: `Moved ${moveTarget.file_number} to ${moveStage}.`,
      });
      await loadData();
    } catch (err: unknown) {
      setMessage({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to move file",
      });
    } finally {
      setSavingFile(false);
    }
  }

  async function handleArchiveFile(f: FileRow) {
    if (!window.confirm(`Archive file "${f.file_number}"?`)) return;
    try {
      const res = await fetch(`/api/files/${f.id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to archive file");
      setMessage({ kind: "ok", text: `Archived ${f.file_number}.` });
      await loadData();
    } catch (err: unknown) {
      setMessage({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to archive file",
      });
    }
  }

  function openFileHistory(f: FileRow) {
    setHistoryItem({
      entityType: "FileRecord",
      entityId: f.id,
      title: `${f.file_number} - ${f.subject}`,
      subtitle: `${f.department_name} | Stage: ${f.current_stage}`,
      fields: [
        { label: "File Number", value: f.file_number },
        { label: "Department", value: f.department_name },
        { label: "Current Stage", value: f.current_stage },
        { label: "Days at Stage", value: `${f.days_in_stage}` },
        { label: "Urgent", value: f.urgent ? "Yes" : "No" },
        {
          label: "Due Date (IST)",
          value: formatDateIST(`${f.due_date}T00:00:00+05:30`),
        },
        { label: "Remarks", value: f.remarks || "-" },
      ],
    });
  }

  function openCreateWork() {
    setEditingWorkId(null);
    setWorkTitle("");
    setWorkDeptId(userDepartmentId ?? departments[0]?.id ?? "");
    setWorkOwner("");
    setWorkStatus("Not Started");
    setWorkDueDate(getTodayISTDateString());
    setWorkModalOpen(true);
  }

  function openEditWork(w: WorkItemRow) {
    setEditingWorkId(w.id);
    setWorkTitle(w.title);
    setWorkDeptId(w.department_id);
    setWorkOwner(w.owner);
    setWorkStatus(w.status);
    setWorkDueDate(w.due_date);
    setWorkModalOpen(true);
  }

  async function handleSaveWork(e: FormEvent) {
    e.preventDefault();
    setSavingWork(true);
    setMessage(null);
    try {
      const payload = {
        title: workTitle.trim(),
        department_id: isAdmin ? workDeptId : userDepartmentId,
        owner: workOwner.trim(),
        status: workStatus,
        due_date: workDueDate,
      };
      const res = await fetch(
        editingWorkId ? `/api/work-items/${editingWorkId}` : "/api/work-items",
        {
          method: editingWorkId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save work item");
      setWorkModalOpen(false);
      setMessage({
        kind: "ok",
        text: editingWorkId
          ? `Updated "${payload.title}".`
          : `Added "${payload.title}".`,
      });
      await loadData();
    } catch (err: unknown) {
      setMessage({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to save work item",
      });
    } finally {
      setSavingWork(false);
    }
  }

  async function handleArchiveWork(w: WorkItemRow) {
    if (!window.confirm(`Archive work item "${w.title}"?`)) return;
    try {
      const res = await fetch(`/api/work-items/${w.id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to archive work item");
      setMessage({ kind: "ok", text: `Archived "${w.title}".` });
      await loadData();
    } catch (err: unknown) {
      setMessage({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to archive work item",
      });
    }
  }

  function openWorkHistory(w: WorkItemRow) {
    setHistoryItem({
      entityType: "WorkItem",
      entityId: w.id,
      title: w.title,
      subtitle: `${w.department_name} | ${w.status}`,
      fields: [
        { label: "Title", value: w.title },
        { label: "Department", value: w.department_name },
        { label: "Owner", value: w.owner },
        { label: "Status", value: w.status },
        {
          label: "Due Date (IST)",
          value: formatDateIST(`${w.due_date}T00:00:00+05:30`),
        },
      ],
    });
  }

  const urgentCount = files.filter((f) => f.urgent).length;
  const stalledCount = files.filter((f) => f.isPendingTooLong).length;
  const overdueCount = files.filter((f) => f.isOverdue).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-300 pb-2">
        <div>
          <h2 className="text-lg font-semibold text-gray-800">
            Files &amp; Work Tracking
          </h2>
          <p className="text-xs text-gray-600">
            {isAdmin
              ? "All Finance Department divisions."
              : `Department: ${userDepartmentName ?? "Assigned department"}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={openCreateFile}
            className="bg-navy hover:bg-navyHover text-white text-xs font-medium px-3 py-1.5 rounded-sm"
          >
            Add File
          </button>
          <button
            type="button"
            onClick={openCreateWork}
            className="border border-navy bg-white hover:bg-gray-100 text-navy text-xs font-medium px-3 py-1.5 rounded-sm"
          >
            Add Work Item
          </button>
        </div>
      </div>

      {message && (
        <div
          className={`border rounded-sm px-3 py-2 text-sm ${
            message.kind === "ok"
              ? "border-green-300 text-green-700"
              : "border-red-300 text-red-700"
          }`}
        >
          {message.text}
        </div>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="border border-gray-300 rounded-sm bg-gray-50 px-3 py-2">
          <p className="text-xs text-gray-600">Urgent files</p>
          <p className="text-lg font-semibold text-red-700">{urgentCount}</p>
        </div>
        <div className="border border-gray-300 rounded-sm bg-gray-50 px-3 py-2">
          <p className="text-xs text-gray-600">
            Pending more than {pendingLimit} days in stage
          </p>
          <p className="text-lg font-semibold text-amber-700">{stalledCount}</p>
        </div>
        <div className="border border-gray-300 rounded-sm bg-gray-50 px-3 py-2">
          <p className="text-xs text-gray-600">Overdue files (IST)</p>
          <p className="text-lg font-semibold text-red-700">{overdueCount}</p>
        </div>
      </div>

      {/* Tabs and Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-gray-100 border border-gray-300 rounded-sm p-2.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setActiveTab("files")}
            className={`px-3 py-1 text-xs rounded-sm border ${
              activeTab === "files"
                ? "bg-navy text-white border-navy"
                : "bg-white text-gray-800 border-gray-300 hover:bg-gray-50"
            }`}
          >
            Files ({files.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("work")}
            className={`px-3 py-1 text-xs rounded-sm border ${
              activeTab === "work"
                ? "bg-navy text-white border-navy"
                : "bg-white text-gray-800 border-gray-300 hover:bg-gray-50"
            }`}
          >
            Work Items ({workItems.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {isAdmin && (
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="border border-gray-400 rounded-sm px-2 py-1 bg-white"
            >
              <option value="ALL">All departments</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          )}

          {activeTab === "files" && (
            <>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search file or subject"
                className="border border-gray-400 rounded-sm px-2 py-1 bg-white"
              />
              <select
                value={stageFilter}
                onChange={(e) => setStageFilter(e.target.value)}
                className="border border-gray-400 rounded-sm px-2 py-1 bg-white"
              >
                <option value="ALL">All stages</option>
                {SECRETARIAT_STAGES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={urgentOnly}
                  onChange={(e) => setUrgentOnly(e.target.checked)}
                />
                Urgent only
              </label>
            </>
          )}
        </div>
      </div>

      {/* Files Table */}
      {activeTab === "files" && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse border border-gray-300 text-sm">
            <thead>
              <tr className="bg-gray-100 text-xs">
                <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                  File Number
                </th>
                <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                  Subject &amp; Remarks
                </th>
                <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                  Department
                </th>
                <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                  Current Stage
                </th>
                <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                  Days in Stage
                </th>
                <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                  Due Date (IST)
                </th>
                <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                  Flags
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
                    colSpan={8}
                    className="border border-gray-300 px-3 py-4 text-center text-gray-600"
                  >
                    Loading...
                  </td>
                </tr>
              ) : files.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="border border-gray-300 px-3 py-4 text-center text-gray-600"
                  >
                    No files found.
                  </td>
                </tr>
              ) : (
                files.map((f) => (
                  <tr key={f.id} className="hover:bg-gray-50">
                    <td className="border border-gray-300 px-3 py-2 font-medium whitespace-nowrap align-top">
                      {f.file_number}
                    </td>
                    <td className="border border-gray-300 px-3 py-2 align-top">
                      <div>{f.subject}</div>
                      {f.remarks && (
                        <div className="text-xs text-gray-600 mt-0.5">
                          Remarks: {f.remarks}
                        </div>
                      )}
                    </td>
                    <td className="border border-gray-300 px-3 py-2 whitespace-nowrap text-xs align-top">
                      {f.department_name}
                    </td>
                    <td className="border border-gray-300 px-3 py-2 whitespace-nowrap text-xs align-top">
                      <div className="font-medium">{f.current_stage}</div>
                      <div className="text-gray-600">
                        Since {f.stage_entered_date_ist}
                      </div>
                    </td>
                    <td
                      className={`border border-gray-300 px-3 py-2 whitespace-nowrap text-xs align-top ${
                        f.isPendingTooLong
                          ? "text-amber-700 font-semibold"
                          : "text-gray-700"
                      }`}
                    >
                      {f.days_in_stage}d
                    </td>
                    <td className="border border-gray-300 px-3 py-2 whitespace-nowrap text-xs align-top">
                      {formatDateIST(`${f.due_date}T00:00:00+05:30`)}
                    </td>
                    <td className="border border-gray-300 px-3 py-2 whitespace-nowrap align-top space-x-1">
                      {f.urgent && <StatusBadge tone="red">Urgent</StatusBadge>}
                      {f.isPendingTooLong && (
                        <StatusBadge tone="amber">
                          Pending &gt;{pendingLimit}d
                        </StatusBadge>
                      )}
                      {f.isOverdue && (
                        <StatusBadge tone="red">Overdue</StatusBadge>
                      )}
                      {!f.urgent && !f.isPendingTooLong && !f.isOverdue && (
                        <StatusBadge tone="neutral">Normal</StatusBadge>
                      )}
                    </td>
                    <td className="border border-gray-300 px-3 py-2 whitespace-nowrap align-top space-x-2 text-xs">
                      {f.next_stage && (
                        <button
                          type="button"
                          onClick={() => openMoveModal(f)}
                          className="text-navy font-medium hover:underline"
                        >
                          Move stage
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditFile(f)}
                        className="text-navy hover:underline"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => openFileHistory(f)}
                        className="text-navy hover:underline"
                      >
                        History
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleArchiveFile(f)}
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
      )}

      {/* Work Items Table */}
      {activeTab === "work" && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse border border-gray-300 text-sm">
            <thead>
              <tr className="bg-gray-100 text-xs">
                <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                  Title
                </th>
                <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                  Department
                </th>
                <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                  Owner
                </th>
                <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                  Status
                </th>
                <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                  Due Date (IST)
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
              ) : workItems.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="border border-gray-300 px-3 py-4 text-center text-gray-600"
                  >
                    No work items found.
                  </td>
                </tr>
              ) : (
                workItems.map((w) => (
                  <tr key={w.id} className="hover:bg-gray-50">
                    <td className="border border-gray-300 px-3 py-2 font-medium">
                      {w.title}
                    </td>
                    <td className="border border-gray-300 px-3 py-2 whitespace-nowrap text-xs">
                      {w.department_name}
                    </td>
                    <td className="border border-gray-300 px-3 py-2 whitespace-nowrap text-xs">
                      {w.owner}
                    </td>
                    <td className="border border-gray-300 px-3 py-2 whitespace-nowrap">
                      <StatusBadge tone={getWorkStatusTone(w.status)}>
                        {w.status}
                      </StatusBadge>
                    </td>
                    <td className="border border-gray-300 px-3 py-2 whitespace-nowrap text-xs">
                      {formatDateIST(`${w.due_date}T00:00:00+05:30`)}
                      {w.isOverdue && (
                        <StatusBadge tone="red" className="ml-2">
                          Overdue
                        </StatusBadge>
                      )}
                    </td>
                    <td className="border border-gray-300 px-3 py-2 whitespace-nowrap space-x-2 text-xs">
                      <button
                        type="button"
                        onClick={() => openEditWork(w)}
                        className="text-navy hover:underline"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => openWorkHistory(w)}
                        className="text-navy hover:underline"
                      >
                        History
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleArchiveWork(w)}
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
      )}

      {/* Add / Edit File Modal */}
      {fileModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-4 overflow-y-auto"
          onClick={() => setFileModalOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-white border border-gray-400 rounded-sm my-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-navy text-white px-4 py-2.5 flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                {editingFileId ? "Edit File" : "Add File"}
              </h3>
              <button
                type="button"
                onClick={() => setFileModalOpen(false)}
                className="border border-gray-300 px-2 py-0.5 text-xs rounded-sm hover:bg-navyHover"
              >
                Close
              </button>
            </div>
            <form onSubmit={handleSaveFile} className="p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    File Number
                  </label>
                  <input
                    type="text"
                    required
                    value={fileNumber}
                    onChange={(e) => setFileNumber(e.target.value)}
                    className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Department
                  </label>
                  {isAdmin ? (
                    <select
                      required
                      value={fileDeptId}
                      onChange={(e) => setFileDeptId(e.target.value)}
                      className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                    >
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      disabled
                      value={userDepartmentName ?? ""}
                      className="w-full border border-gray-300 bg-gray-100 rounded-sm px-2.5 py-1.5 text-sm text-gray-600"
                    />
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Subject
                </label>
                <input
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Current Stage
                  </label>
                  <select
                    value={currentStage}
                    onChange={(e) =>
                      setCurrentStage(e.target.value as SecretariatStage)
                    }
                    className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                  >
                    {SECRETARIAT_STAGES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Due Date (IST)
                  </label>
                  <input
                    type="date"
                    required
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                  />
                </div>
              </div>

              <label className="inline-flex items-center gap-1.5 text-sm text-gray-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={urgent}
                  onChange={(e) => setUrgent(e.target.checked)}
                />
                Mark as urgent
              </label>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Remarks
                </label>
                <textarea
                  rows={3}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-gray-200">
                <button
                  type="button"
                  onClick={() => setFileModalOpen(false)}
                  className="border border-gray-400 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs px-3 py-1.5 rounded-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingFile}
                  className="bg-navy hover:bg-navyHover text-white text-xs font-medium px-4 py-1.5 rounded-sm disabled:opacity-60"
                >
                  {savingFile ? "Saving..." : "Save"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Move Stage Modal */}
      {moveTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-4 overflow-y-auto"
          onClick={() => setMoveTarget(null)}
        >
          <div
            className="w-full max-w-md bg-white border border-gray-400 rounded-sm my-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-navy text-white px-4 py-2.5 flex items-center justify-between">
              <h3 className="text-sm font-semibold">Move File Stage</h3>
              <button
                type="button"
                onClick={() => setMoveTarget(null)}
                className="border border-gray-300 px-2 py-0.5 text-xs rounded-sm hover:bg-navyHover"
              >
                Close
              </button>
            </div>
            <form onSubmit={handleMoveStage} className="p-4 space-y-3">
              <div className="bg-gray-100 border border-gray-300 rounded-sm p-2.5 text-xs space-y-0.5">
                <p className="font-semibold">{moveTarget.file_number}</p>
                <p>{moveTarget.subject}</p>
                <p className="text-gray-600">
                  Current stage: {moveTarget.current_stage} (
                  {moveTarget.days_in_stage}d)
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Next Stage
                </label>
                <select
                  value={moveStage}
                  onChange={(e) =>
                    setMoveStage(e.target.value as SecretariatStage)
                  }
                  className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                >
                  {SECRETARIAT_STAGES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Remarks
                </label>
                <textarea
                  rows={3}
                  value={moveRemarks}
                  onChange={(e) => setMoveRemarks(e.target.value)}
                  className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-gray-200">
                <button
                  type="button"
                  onClick={() => setMoveTarget(null)}
                  className="border border-gray-400 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs px-3 py-1.5 rounded-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingFile}
                  className="bg-navy hover:bg-navyHover text-white text-xs font-medium px-4 py-1.5 rounded-sm disabled:opacity-60"
                >
                  {savingFile ? "Moving..." : "Move Stage"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Work Item Modal */}
      {workModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-4 overflow-y-auto"
          onClick={() => setWorkModalOpen(false)}
        >
          <div
            className="w-full max-w-md bg-white border border-gray-400 rounded-sm my-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-navy text-white px-4 py-2.5 flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                {editingWorkId ? "Edit Work Item" : "Add Work Item"}
              </h3>
              <button
                type="button"
                onClick={() => setWorkModalOpen(false)}
                className="border border-gray-300 px-2 py-0.5 text-xs rounded-sm hover:bg-navyHover"
              >
                Close
              </button>
            </div>
            <form onSubmit={handleSaveWork} className="p-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Title
                </label>
                <input
                  type="text"
                  required
                  value={workTitle}
                  onChange={(e) => setWorkTitle(e.target.value)}
                  className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Department
                  </label>
                  {isAdmin ? (
                    <select
                      required
                      value={workDeptId}
                      onChange={(e) => setWorkDeptId(e.target.value)}
                      className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                    >
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      disabled
                      value={userDepartmentName ?? ""}
                      className="w-full border border-gray-300 bg-gray-100 rounded-sm px-2.5 py-1.5 text-sm text-gray-600"
                    />
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Owner
                  </label>
                  <input
                    type="text"
                    required
                    value={workOwner}
                    onChange={(e) => setWorkOwner(e.target.value)}
                    className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Status
                  </label>
                  <select
                    value={workStatus}
                    onChange={(e) =>
                      setWorkStatus(e.target.value as WorkItemStatus)
                    }
                    className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                  >
                    {WORK_ITEM_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Due Date (IST)
                  </label>
                  <input
                    type="date"
                    required
                    value={workDueDate}
                    onChange={(e) => setWorkDueDate(e.target.value)}
                    className="w-full border border-gray-400 rounded-sm px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:border-navy"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-gray-200">
                <button
                  type="button"
                  onClick={() => setWorkModalOpen(false)}
                  className="border border-gray-400 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs px-3 py-1.5 rounded-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingWork}
                  className="bg-navy hover:bg-navyHover text-white text-xs font-medium px-4 py-1.5 rounded-sm disabled:opacity-60"
                >
                  {savingWork ? "Saving..." : "Save"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <DetailHistoryDrawer
        item={historyItem}
        onClose={() => setHistoryItem(null)}
      />
    </div>
  );
}
