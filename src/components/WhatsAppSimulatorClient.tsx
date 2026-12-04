"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from "react";
import Link from "next/link";
import { COURT_CASE_STATUSES } from "@/lib/constants";
import { IST_TIMEZONE } from "@/lib/datetime";
import {
  MAX_WHATSAPP_MESSAGE_LENGTH,
  WHATSAPP_BLANK_TEMPLATE,
  WHATSAPP_DEMO_EXAMPLE,
  WHATSAPP_DUPLICATE_CASE_MESSAGE,
  WHATSAPP_GREETING_MESSAGE,
  parseConfirmationReply,
} from "@/lib/whatsapp/parser";
import { notifyCourtCaseDataChanged } from "./ComplianceApprovalModals";

const ALLOWED_EXTENSIONS = [".pdf", ".doc", ".docx"];
const MAX_CLIENT_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

type SimulatorPhase =
  | "idle"
  | "awaiting_confirmation"
  | "submitting"
  | "completed";

interface MessageAttachmentMeta {
  name: string;
  sizeBytes: number;
}

interface DuplicateCaseInfo {
  id: string;
  courtNumber: string;
  caseNumber: string;
  status: string;
  paymentStatus: string;
}

interface EditableDraftSnapshot {
  rawMessage: string;
  documentFile: File | null;
}

interface LegacyPendingRow {
  id: string;
  submissionRef: string;
  submittedAtIST: string;
  courtNumber: string;
  caseNumber: string;
  status: string;
  reviewReason: string | null;
  conflictCaseId: string | null;
}

interface ChatMessage {
  id: string;
  sender: "bot" | "user";
  text: string;
  timestampIST: string;
  deliveryState?: "sending" | "delivered";
  attachment?: MessageAttachmentMeta;
  tone?: "default" | "error" | "success" | "duplicate";
  isConfirmationPrompt?: boolean;
  courtCaseId?: string | null;
  submissionRef?: string | null;
  duplicateCase?: DuplicateCaseInfo | null;
  duplicateDraft?: EditableDraftSnapshot | null;
  retryable?: boolean;
}

interface PendingDraft {
  rawMessage: string;
  documentFile: File;
  submissionRef: string;
  confirmationToken: string;
}

interface Props {
  userName: string;
  userEmail: string;
}

function getCurrentTimeIST(): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date());
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function hasAllowedExtension(fileName: string): boolean {
  const lower = fileName.trim().toLowerCase();
  return ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function makeMessageId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function buildInitialMessages(timestampIST = ""): ChatMessage[] {
  return [
    {
      id: "greeting-1",
      sender: "bot",
      text: WHATSAPP_GREETING_MESSAGE,
      timestampIST,
    },
  ];
}

export function WhatsAppSimulatorClient({ userName, userEmail }: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    buildInitialMessages()
  );
  const [phase, setPhase] = useState<SimulatorPhase>("idle");
  const [inputText, setInputText] = useState("");
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [pendingDraft, setPendingDraft] = useState<PendingDraft | null>(null);
  const [busy, setBusy] = useState(false);

  // Historical legacy pending simulator rows (only rendered if any exist)
  const [legacyPending, setLegacyPending] = useState<LegacyPendingRow[]>([]);
  const [resolvingLegacyId, setResolvingLegacyId] = useState<string | null>(
    null
  );
  const [legacyFeedback, setLegacyFeedback] = useState<string | null>(null);

  const submittingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const fetchLegacyPending = useCallback(async () => {
    try {
      const res = await fetch("/api/whatsapp-simulator/pending", {
        cache: "no-store",
      });
      if (!res.ok) return;
      const json = await res.json();
      setLegacyPending(Array.isArray(json.pending) ? json.pending : []);
    } catch {
      // Non-blocking background check
    }
  }, []);

  useEffect(() => {
    const nowTime = getCurrentTimeIST();
    setMessages((prev) =>
      prev.map((m) =>
        m.id === "greeting-1" && !m.timestampIST
          ? { ...m, timestampIST: nowTime }
          : m
      )
    );
    void fetchLegacyPending();
  }, [fetchLegacyPending]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function handleResolveLegacyPending(row: LegacyPendingRow) {
    if (resolvingLegacyId) return;
    setResolvingLegacyId(row.id);
    setLegacyFeedback(null);
    try {
      const res = await fetch(`/api/whatsapp-simulator/pending/${row.id}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason:
            "Resolved legacy pending simulator submission without creating a duplicate court case",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || "Failed to resolve pending record");
      }
      setLegacyFeedback(
        `Safely archived legacy pending simulator submission ${row.submissionRef} (${row.caseNumber}) while preserving audit history.`
      );
      await fetchLegacyPending();
    } catch (err: unknown) {
      setLegacyFeedback(
        err instanceof Error ? err.message : "Failed to resolve pending record"
      );
    } finally {
      setResolvingLegacyId(null);
    }
  }

  function appendMessage(msg: Omit<ChatMessage, "id" | "timestampIST">) {
    const next: ChatMessage = {
      ...msg,
      id: makeMessageId(),
      timestampIST: getCurrentTimeIST(),
    };
    setMessages((prev) => [...prev, next]);
    return next.id;
  }

  function handleResetConversation() {
    if (submittingRef.current) return;
    setMessages(buildInitialMessages(getCurrentTimeIST()));
    setPhase("idle");
    setInputText("");
    setAttachedFile(null);
    setAttachmentError(null);
    setPendingDraft(null);
    setBusy(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  function handleEditDuplicateDraft(snapshot?: EditableDraftSnapshot | null) {
    if (submittingRef.current) return;
    if (snapshot) {
      setInputText(snapshot.rawMessage);
      if (snapshot.documentFile) {
        setAttachedFile(snapshot.documentFile);
      }
    }
    setPendingDraft(null);
    setPhase("idle");
    setAttachmentError(null);
    setTimeout(() => {
      textareaRef.current?.focus();
    }, 50);
  }

  function handleLoadTemplate(template: string) {
    setInputText(template);
    setAttachmentError(null);
    textareaRef.current?.focus();
  }

  function handleFileSelected(e: ChangeEvent<HTMLInputElement>) {
    setAttachmentError(null);
    const files = e.target.files;
    if (!files || files.length === 0) return;

    if (files.length > 1) {
      setAttachmentError(
        "Only one supporting document can be attached per case."
      );
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    const file = files[0];
    if (!hasAllowedExtension(file.name)) {
      setAttachmentError(
        "Unsupported file type. Please attach a PDF, DOC, or DOCX document."
      );
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    if (file.size === 0) {
      setAttachmentError("Selected document is empty.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    if (file.size > MAX_CLIENT_FILE_BYTES) {
      setAttachmentError(
        `File "${file.name}" exceeds the 10 MB limit (${formatFileSize(file.size)}).`
      );
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    setAttachedFile(file);
  }

  function clearAttachedFile() {
    setAttachedFile(null);
    setAttachmentError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  async function handleParseDraft(rawMessage: string, docFile: File | null) {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setBusy(true);
    setAttachmentError(null);

    appendMessage({
      sender: "user",
      text: rawMessage,
      deliveryState: "delivered",
      attachment: docFile
        ? { name: docFile.name, sizeBytes: docFile.size }
        : undefined,
    });

    try {
      const formData = new FormData();
      formData.set("message", rawMessage);
      if (docFile) {
        formData.set("document", docFile, docFile.name);
      }

      const res = await fetch("/api/whatsapp-simulator/parse", {
        method: "POST",
        body: formData,
      });

      const json = await res.json().catch(() => null);

      // Immediate duplicate active (Court Number + Case Number) detection
      if (res.status === 409 && json?.duplicateCaseDetected && json?.existingCase) {
        appendMessage({
          sender: "bot",
          text: String(json.botReply || WHATSAPP_DUPLICATE_CASE_MESSAGE),
          tone: "duplicate",
          duplicateCase: json.existingCase as DuplicateCaseInfo,
          duplicateDraft: {
            rawMessage,
            documentFile: docFile,
          },
        });
        setPendingDraft(null);
        setPhase("idle");
        return;
      }

      if (!res.ok || !json?.ok) {
        const botErrorText =
          json?.botReply ||
          (Array.isArray(json?.errors) && json.errors.length > 0
            ? json.errors.join("\n")
            : "Validation failed. Please check the message format and attached document.");

        appendMessage({
          sender: "bot",
          text: botErrorText,
          tone: "error",
        });

        // Keep the user's draft ready to edit in the composer so they do not re-type.
        setInputText(rawMessage);
        if (
          typeof botErrorText === "string" &&
          /unsupported|magic|empty|corrupt|exceeds|pdf|doc/i.test(
            botErrorText
          ) &&
          docFile
        ) {
          clearAttachedFile();
        }
        setPhase("idle");
        return;
      }

      // Server parse & validation passed — move to explicit YES/NO confirmation state.
      setPendingDraft({
        rawMessage,
        documentFile: docFile as File,
        submissionRef: String(json.submissionRef),
        confirmationToken: String(json.confirmationToken),
      });

      setInputText("");
      setPhase("awaiting_confirmation");

      appendMessage({
        sender: "bot",
        text: String(json.confirmationMessage),
        isConfirmationPrompt: true,
        submissionRef: String(json.submissionRef),
      });
    } catch {
      appendMessage({
        sender: "bot",
        text: "Unable to reach the Finance IMS server to validate your message. Please try again.",
        tone: "error",
      });
      setInputText(rawMessage);
      setPhase("idle");
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  }

  async function handleConfirmSubmit(replyLabel = "YES") {
    if (submittingRef.current || !pendingDraft) return;
    submittingRef.current = true;
    setBusy(true);
    setPhase("submitting");

    const draft = pendingDraft;

    appendMessage({
      sender: "user",
      text: replyLabel,
      deliveryState: "delivered",
    });

    try {
      const formData = new FormData();
      formData.set("message", draft.rawMessage);
      formData.set("submission_ref", draft.submissionRef);
      formData.set("confirmation_reply", "YES");
      formData.set("confirmation_token", draft.confirmationToken);
      formData.set("document", draft.documentFile, draft.documentFile.name);

      const res = await fetch("/api/whatsapp-simulator/submit", {
        method: "POST",
        body: formData,
      });

      const json = await res.json().catch(() => null);

      // Guard if a duplicate active case was created between parse and YES
      if (res.status === 409 && json?.duplicateCaseDetected && json?.existingCase) {
        appendMessage({
          sender: "bot",
          text: String(json.botReply || WHATSAPP_DUPLICATE_CASE_MESSAGE),
          tone: "duplicate",
          duplicateCase: json.existingCase as DuplicateCaseInfo,
          duplicateDraft: {
            rawMessage: draft.rawMessage,
            documentFile: draft.documentFile,
          },
        });
        setPendingDraft(null);
        setPhase("idle");
        return;
      }

      if (!res.ok || !json?.ok || !json?.courtCaseId) {
        const isServerError = res.status >= 500;
        const botErrorText =
          json?.botReply ||
          (Array.isArray(json?.errors) && json.errors.length > 0
            ? json.errors.join("\n")
            : "Submission failed. Your court case was not saved.");

        appendMessage({
          sender: "bot",
          text: botErrorText,
          tone: "error",
          retryable: isServerError,
        });

        if (isServerError) {
          // Keep pendingDraft intact with the same submissionRef for safe idempotent retry.
          setPhase("awaiting_confirmation");
        } else {
          setInputText(draft.rawMessage);
          setAttachedFile(draft.documentFile);
          setPendingDraft(null);
          setPhase("idle");
        }
        return;
      }

      // Direct database persistence succeeded (201 Created or 200 idempotent replay)
      notifyCourtCaseDataChanged();

      appendMessage({
        sender: "bot",
        text: String(json.botReply),
        tone: "success",
        courtCaseId: String(json.courtCaseId),
        submissionRef: String(json.submissionRef ?? draft.submissionRef),
      });

      setPendingDraft(null);
      setInputText("");
      clearAttachedFile();
      setPhase("completed");
    } catch {
      appendMessage({
        sender: "bot",
        text: "Network error while submitting to Finance IMS. Your court case was not saved. You can retry safely using the same submission reference.",
        tone: "error",
        retryable: true,
      });
      setPhase("awaiting_confirmation");
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  }

  function handleRejectToEdit(replyLabel = "NO") {
    if (submittingRef.current || !pendingDraft) return;
    const draft = pendingDraft;

    appendMessage({
      sender: "user",
      text: replyLabel,
      deliveryState: "delivered",
    });

    setInputText(draft.rawMessage);
    setAttachedFile(draft.documentFile);
    setPendingDraft(null);
    setPhase("idle");

    appendMessage({
      sender: "bot",
      text: "Understood. Your previous case details and supporting document have been restored in the message box below. Edit any field and send again when ready.",
    });

    setTimeout(() => {
      textareaRef.current?.focus();
    }, 50);
  }

  async function handleSend() {
    if (busy || submittingRef.current) return;
    const trimmed = inputText.trim();

    if (phase === "awaiting_confirmation" && pendingDraft) {
      if (!trimmed) return;
      const decision = parseConfirmationReply(trimmed);
      setInputText("");

      if (decision === "YES") {
        await handleConfirmSubmit(trimmed);
        return;
      }
      if (decision === "NO") {
        handleRejectToEdit(trimmed);
        return;
      }

      appendMessage({
        sender: "user",
        text: trimmed,
        deliveryState: "delivered",
      });
      appendMessage({
        sender: "bot",
        text: "A submission is currently waiting for your confirmation. Please reply YES to submit or NO to edit your details.",
      });
      return;
    }

    if (!trimmed) {
      setAttachmentError(
        "Please enter the court case details (or click 'Use Sample Template') before sending."
      );
      return;
    }

    if (trimmed.length > MAX_WHATSAPP_MESSAGE_LENGTH) {
      setAttachmentError(
        `Message exceeds the ${MAX_WHATSAPP_MESSAGE_LENGTH}-character limit.`
      );
      return;
    }

    setInputText("");
    await handleParseDraft(trimmed, attachedFile);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  }

  const latestConfirmationMsgId =
    phase === "awaiting_confirmation"
      ? [...messages]
          .reverse()
          .find((m) => m.sender === "bot" && m.isConfirmationPrompt)?.id ?? null
      : null;

  return (
    <div className="space-y-4">
      {/* Page header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold text-navy">
              WhatsApp Simulator
            </h2>
            <span className="inline-flex items-center gap-1 rounded-sm bg-amber-100 border border-amber-300 px-2 py-0.5 text-xs font-semibold text-amber-900">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-600" />
              SIMULATION MODE
            </span>
          </div>
          <p className="text-xs text-gray-600 mt-0.5">
            Direct authenticated court case entry via WhatsApp-style chat,
            connected directly to the Finance IMS register, document storage,
            and dashboards.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/dashboard/court-cases"
            className="border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-800 rounded-sm hover:bg-gray-100"
          >
            Open Court Cases
          </Link>
          <button
            type="button"
            onClick={handleResetConversation}
            disabled={busy}
            className="border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-800 rounded-sm hover:bg-gray-100 disabled:opacity-50"
          >
            New Conversation
          </button>
        </div>
      </div>

      {/* Explicit simulation notice */}
      <div
        role="status"
        className="border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-950 rounded-sm flex flex-wrap items-center justify-between gap-2"
      >
        <div>
          <span className="font-semibold">Internal Simulation Environment:</span>{" "}
          This interface demonstrates the WhatsApp court case workflow inside
          Finance IMS without calling Meta&apos;s external WhatsApp Cloud API.
          After validation and your YES confirmation, court cases are added
          directly to the Court Cases register and Finance Secretary&apos;s
          Dashboard.
        </div>
        <span className="text-[11px] font-medium text-emerald-800 shrink-0">
          Actor: {userName} ({userEmail})
        </span>
      </div>

      {/* Legacy pending simulator records resolver (only visible if historical rows exist) */}
      {(legacyPending.length > 0 || legacyFeedback) && (
        <div className="border border-amber-300 bg-amber-50 rounded-sm p-3 text-xs space-y-2">
          {legacyFeedback && (
            <p className="font-medium text-emerald-800">{legacyFeedback}</p>
          )}
          {legacyPending.length > 0 && (
            <>
              <div className="font-semibold text-amber-900">
                Historical Pending WhatsApp Simulator Submissions (
                {legacyPending.length})
              </div>
              <p className="text-amber-900/90">
                These earlier conflicting simulator entries were held prior to
                direct creation mode. Safely reject/archive them below without
                creating duplicate court cases (audit history is preserved).
              </p>
              <div className="space-y-1.5">
                {legacyPending.map((row) => (
                  <div
                    key={row.id}
                    className="flex flex-wrap items-center justify-between gap-2 bg-white border border-amber-200 rounded-sm px-2.5 py-2"
                  >
                    <div>
                      <span className="font-semibold text-gray-900">
                        {row.caseNumber}
                      </span>{" "}
                      <span className="text-gray-600">
                        ({row.courtNumber} · {row.status} · {row.submissionRef})
                      </span>
                      {row.reviewReason && (
                        <p className="text-[11px] text-gray-600 mt-0.5">
                          {row.reviewReason}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {row.conflictCaseId && (
                        <Link
                          href={`/dashboard/court-cases?caseId=${encodeURIComponent(
                            row.conflictCaseId
                          )}`}
                          className="border border-gray-300 bg-gray-50 hover:bg-gray-100 text-navy px-2.5 py-1 rounded-sm font-medium"
                        >
                          View Existing Case
                        </Link>
                      )}
                      <button
                        type="button"
                        disabled={resolvingLegacyId === row.id}
                        onClick={() => void handleResolveLegacyPending(row)}
                        className="border border-red-300 bg-white hover:bg-red-50 text-red-700 px-2.5 py-1 rounded-sm font-medium disabled:opacity-50"
                      >
                        {resolvingLegacyId === row.id
                          ? "Archiving..."
                          : "Resolve / Reject"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* Main layout: WhatsApp chat window + concise quick-reference panel */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_280px] gap-4 items-start">
        {/* WhatsApp-style chat container */}
        <section
          aria-label="WhatsApp Simulator Chat"
          className="border border-gray-300 rounded-md overflow-hidden shadow-sm flex flex-col bg-[#ECE5DD]"
          style={{ minHeight: "620px", maxHeight: "76vh" }}
        >
          {/* WhatsApp Green Header (no fake call/video buttons) */}
          <header className="bg-[#075E54] text-white px-4 py-3 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div
                aria-hidden="true"
                className="w-10 h-10 rounded-full bg-[#128C7E] border border-emerald-300/40 flex items-center justify-center shrink-0 font-bold text-sm tracking-tight"
              >
                FI
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-semibold leading-tight truncate">
                    Finance IMS — Court Case Desk
                  </h3>
                  <span className="rounded bg-amber-400/20 border border-amber-300/50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-100">
                    Simulation Mode
                  </span>
                </div>
                <p className="text-[11px] text-emerald-100/90 truncate">
                  Direct Court Case Intake · Internal Simulator (Not Live
                  WhatsApp)
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleResetConversation}
              disabled={busy}
              title="Reset conversation"
              className="shrink-0 inline-flex items-center gap-1.5 rounded bg-white/10 hover:bg-white/20 border border-white/20 px-2.5 py-1 text-xs font-medium text-white disabled:opacity-50"
            >
              <svg
                viewBox="0 0 20 20"
                fill="none"
                aria-hidden="true"
                className="w-3.5 h-3.5"
              >
                <path
                  d="M4 10a6 6 0 1 1 1.76 4.24M4 14v-4h4"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>Reset</span>
            </button>
          </header>

          {/* Chat messages feed */}
          <div
            className="flex-1 overflow-y-auto px-3 sm:px-5 py-4 space-y-3"
            style={{
              backgroundImage:
                "radial-gradient(rgba(7, 94, 84, 0.06) 1px, transparent 1px)",
              backgroundSize: "18px 18px",
            }}
          >
            {/* Date pill */}
            <div className="flex justify-center">
              <span className="rounded-full bg-[#E1F3FB] border border-sky-200/80 px-3 py-0.5 text-[11px] font-medium text-gray-700 shadow-xs">
                Simulation Session · IST (Asia/Kolkata)
              </span>
            </div>

            {messages.map((msg) => {
              const isUser = msg.sender === "user";
              const showConfirmButtons =
                msg.id === latestConfirmationMsgId &&
                phase === "awaiting_confirmation" &&
                pendingDraft !== null;

              const bubbleColor = isUser
                ? "bg-[#DCF8C6] border-[#c4e7ab] text-gray-900"
                : msg.tone === "error"
                ? "bg-white border-l-4 border-l-red-600 border-red-200 text-gray-900"
                : msg.tone === "success"
                ? "bg-white border-l-4 border-l-emerald-600 border-emerald-200 text-gray-900"
                : msg.tone === "duplicate"
                ? "bg-white border-l-4 border-l-amber-500 border-amber-200 text-gray-900"
                : "bg-white border-gray-200 text-gray-900";

              return (
                <div
                  key={msg.id}
                  className={`flex ${isUser ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-[90%] sm:max-w-[78%] rounded-lg border px-3.5 py-2.5 shadow-xs ${bubbleColor}`}
                  >
                    {!isUser && (
                      <p className="text-[11px] font-semibold text-[#075E54] mb-1">
                        Finance IMS Bot
                      </p>
                    )}

                    {/* Attachment preview card inside outgoing bubble */}
                    {msg.attachment && (
                      <div className="mb-2 flex items-center gap-2 rounded bg-white/80 border border-emerald-200 px-2.5 py-1.5 text-xs text-gray-800">
                        <svg
                          viewBox="0 0 20 20"
                          fill="none"
                          aria-hidden="true"
                          className="w-4 h-4 text-[#075E54] shrink-0"
                        >
                          <path
                            d="M5.5 2.75h6.25L15.5 6.5v10.75h-10V2.75Z"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            strokeLinejoin="round"
                          />
                          <path
                            d="M11.5 2.75V6.75h4"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            strokeLinejoin="round"
                          />
                        </svg>
                        <div className="min-w-0 flex-1">
                          <p className="font-medium truncate">
                            {msg.attachment.name}
                          </p>
                          <p className="text-[10px] text-gray-600">
                            {formatFileSize(msg.attachment.sizeBytes)}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Message body */}
                    <div className="whitespace-pre-wrap break-words text-[13px] leading-relaxed">
                      {msg.text}
                    </div>

                    {/* Existing case summary + 3 functional actions on duplicate detection */}
                    {msg.tone === "duplicate" && msg.duplicateCase && (
                      <div className="mt-3 pt-2.5 border-t border-amber-200 space-y-2">
                        <div className="rounded bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[11px] text-amber-950">
                          <strong>Existing Active Record:</strong>{" "}
                          {msg.duplicateCase.courtNumber} ·{" "}
                          {msg.duplicateCase.caseNumber} (Status:{" "}
                          {msg.duplicateCase.status}, Payment:{" "}
                          {msg.duplicateCase.paymentStatus})
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Link
                            href={`/dashboard/court-cases?caseId=${encodeURIComponent(
                              msg.duplicateCase.id
                            )}`}
                            className="inline-flex items-center gap-1.5 rounded bg-navy hover:bg-navyHover px-3 py-1.5 text-xs font-semibold text-white"
                          >
                            View Existing Case
                          </Link>
                          <button
                            type="button"
                            onClick={() =>
                              handleEditDuplicateDraft(msg.duplicateDraft)
                            }
                            disabled={busy}
                            className="rounded border border-gray-300 bg-gray-50 hover:bg-gray-100 px-3 py-1.5 text-xs font-medium text-gray-800 disabled:opacity-50"
                          >
                            Edit Submission
                          </button>
                          <button
                            type="button"
                            onClick={handleResetConversation}
                            disabled={busy}
                            className="rounded border border-gray-300 bg-white hover:bg-gray-50 px-3 py-1.5 text-xs font-medium text-gray-700 disabled:opacity-50"
                          >
                            Start New Submission
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Interactive YES / NO buttons on active confirmation prompt */}
                    {showConfirmButtons && (
                      <div className="mt-3 pt-2.5 border-t border-gray-200 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void handleConfirmSubmit("YES")}
                          disabled={busy}
                          className="inline-flex items-center gap-1.5 rounded bg-[#075E54] hover:bg-[#064e46] px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                        >
                          YES — Confirm &amp; Submit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRejectToEdit("NO")}
                          disabled={busy}
                          className="inline-flex items-center gap-1.5 rounded border border-gray-300 bg-gray-50 hover:bg-gray-100 px-3.5 py-1.5 text-xs font-semibold text-gray-800 disabled:opacity-50"
                        >
                          NO — Edit Details
                        </button>
                      </div>
                    )}

                    {/* Retry button on transient 5xx/network submit failure */}
                    {msg.retryable &&
                      phase === "awaiting_confirmation" &&
                      pendingDraft && (
                        <div className="mt-2.5 pt-2 border-t border-red-100 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void handleConfirmSubmit("YES")}
                            disabled={busy}
                            className="rounded bg-[#075E54] hover:bg-[#064e46] px-3 py-1 text-xs font-semibold text-white disabled:opacity-50"
                          >
                            Retry Submission
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRejectToEdit("NO")}
                            disabled={busy}
                            className="rounded border border-gray-300 bg-white hover:bg-gray-50 px-3 py-1 text-xs font-medium text-gray-800 disabled:opacity-50"
                          >
                            Edit Details Instead
                          </button>
                        </div>
                      )}

                    {/* Direct persistence success actions */}
                    {msg.tone === "success" && msg.courtCaseId && (
                      <div className="mt-3 pt-2.5 border-t border-emerald-200 flex flex-wrap gap-2">
                        <Link
                          href={`/dashboard/court-cases?caseId=${encodeURIComponent(
                            msg.courtCaseId
                          )}`}
                          className="inline-flex items-center gap-1.5 rounded bg-navy hover:bg-navyHover px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          View Court Case
                        </Link>
                        <button
                          type="button"
                          onClick={handleResetConversation}
                          className="rounded border border-gray-300 bg-gray-50 hover:bg-gray-100 px-3 py-1.5 text-xs font-medium text-gray-800"
                        >
                          Start New Submission
                        </button>
                      </div>
                    )}

                    {/* Timestamp + delivery indicator */}
                    <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-gray-500">
                      <span>{msg.timestampIST}</span>
                      {isUser && (
                        <svg
                          viewBox="0 0 18 12"
                          fill="none"
                          aria-label="Delivered"
                          className="w-3.5 h-3 text-[#34B7F1]"
                        >
                          <path
                            d="M1 6.5 4.2 9.5 10.5 2.5"
                            stroke="currentColor"
                            strokeWidth="1.6"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          <path
                            d="M6.2 6.5 9.4 9.5 15.7 2.5"
                            stroke="currentColor"
                            strokeWidth="1.6"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {busy && (
              <div className="flex justify-start">
                <div className="rounded-lg bg-white border border-gray-200 px-3.5 py-2 text-xs text-gray-600 shadow-xs">
                  {phase === "submitting"
                    ? "Finance IMS is saving your confirmed court case and document..."
                    : "Finance IMS is validating your case details and attachment..."}
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Quick template bar */}
          <div className="bg-[#F5F2EB] border-t border-gray-300 px-3 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleLoadTemplate(WHATSAPP_BLANK_TEMPLATE)}
                disabled={busy || phase === "awaiting_confirmation"}
                className="rounded bg-white hover:bg-gray-50 border border-gray-300 px-2.5 py-1 text-xs font-medium text-[#075E54] disabled:opacity-50"
              >
                Use Sample Template
              </button>
              <button
                type="button"
                onClick={() => handleLoadTemplate(WHATSAPP_DEMO_EXAMPLE)}
                disabled={busy || phase === "awaiting_confirmation"}
                className="rounded bg-white hover:bg-gray-50 border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-700 disabled:opacity-50"
              >
                Load Fictional Example
              </button>
            </div>
            <span className="text-[11px] text-gray-600">
              {phase === "awaiting_confirmation"
                ? "Type YES or NO (or use the buttons above)"
                : "Shift+Enter for new line · Enter to send"}
            </span>
          </div>

          {/* Attachment preview & validation strip */}
          {(attachedFile || attachmentError) && (
            <div className="bg-[#F0F2F5] border-t border-gray-200 px-3 py-2 space-y-1.5 shrink-0">
              {attachedFile && (
                <div className="inline-flex items-center gap-2 rounded bg-white border border-emerald-300 px-2.5 py-1 text-xs text-gray-800 max-w-full">
                  <svg
                    viewBox="0 0 20 20"
                    fill="none"
                    aria-hidden="true"
                    className="w-4 h-4 text-[#075E54] shrink-0"
                  >
                    <path
                      d="M5.5 2.75h6.25L15.5 6.5v10.75h-10V2.75Z"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M11.5 2.75V6.75h4"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span className="font-medium truncate max-w-[240px] sm:max-w-[360px]">
                    {attachedFile.name}
                  </span>
                  <span className="text-gray-500 shrink-0">
                    ({formatFileSize(attachedFile.size)})
                  </span>
                  <button
                    type="button"
                    onClick={clearAttachedFile}
                    disabled={busy || phase === "awaiting_confirmation"}
                    aria-label="Remove attachment"
                    className="ml-1 text-gray-500 hover:text-red-600 font-bold disabled:opacity-40"
                  >
                    ×
                  </button>
                </div>
              )}

              {attachmentError && (
                <p className="text-xs text-red-700 font-medium">
                  {attachmentError}
                </p>
              )}
            </div>
          )}

          {/* Composer footer */}
          <div className="bg-[#F0F2F5] border-t border-gray-300 px-3 py-2.5 flex items-end gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.doc,.docx"
              onChange={handleFileSelected}
              className="hidden"
              aria-label="Attach supporting document"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy || phase === "awaiting_confirmation"}
              title="Attach supporting document (PDF, DOC, or DOCX, max 10 MB)"
              className="h-10 w-10 shrink-0 rounded-full bg-white border border-gray-300 hover:bg-gray-100 flex items-center justify-center text-gray-700 disabled:opacity-40"
            >
              <svg
                viewBox="0 0 20 20"
                fill="none"
                aria-hidden="true"
                className="w-5 h-5"
              >
                <path
                  d="M14.5 9.25 8.84 14.91a3.5 3.5 0 0 1-4.95-4.95l6.36-6.36a2.33 2.33 0 1 1 3.3 3.3L7.2 13.25a1.17 1.17 0 0 1-1.65-1.65l5.65-5.66"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>

            <textarea
              ref={textareaRef}
              value={inputText}
              onChange={(e) => {
                setInputText(e.target.value);
                if (attachmentError) setAttachmentError(null);
              }}
              onKeyDown={handleKeyDown}
              disabled={busy}
              rows={phase === "awaiting_confirmation" ? 1 : 4}
              placeholder={
                phase === "awaiting_confirmation"
                  ? "Type YES to submit or NO to edit..."
                  : "Enter court case details using the template, attach a PDF/DOC/DOCX file, and press Send..."
              }
              className="flex-1 resize-y min-h-[40px] max-h-56 rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs sm:text-sm text-gray-900 focus:outline-none focus:border-[#075E54] disabled:bg-gray-100"
            />

            <button
              type="button"
              onClick={() => void handleSend()}
              disabled={busy}
              aria-label="Send message"
              className="h-10 px-4 shrink-0 rounded-full bg-[#075E54] hover:bg-[#064e46] text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
            >
              <span>Send</span>
              <svg
                viewBox="0 0 20 20"
                fill="none"
                aria-hidden="true"
                className="w-4 h-4"
              >
                <path
                  d="M3 10 17 3l-3.5 14-3.75-4.5L3 10Z"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </div>
        </section>

        {/* Compact side reference guide */}
        <aside className="border border-gray-300 rounded-md bg-gray-50 p-3.5 space-y-3 text-xs text-gray-700">
          <div>
            <h3 className="font-semibold text-navy text-sm">
              Submission Format Guide
            </h3>
            <p className="text-[11px] text-gray-600 mt-0.5">
              Required fields: Court Number, Case Number, Status, Hearing Date,
              and 1 supporting document.
            </p>
          </div>

          <div className="border-t border-gray-200 pt-2.5">
            <p className="font-semibold text-gray-800 mb-1">
              Supported Statuses ({COURT_CASE_STATUSES.length})
            </p>
            <ul className="space-y-0.5 text-[11px] text-gray-700 list-disc pl-4">
              {COURT_CASE_STATUSES.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          </div>

          <div className="border-t border-gray-200 pt-2.5 space-y-1">
            <p className="font-semibold text-gray-800">Compliance Rule</p>
            <p className="text-[11px] leading-relaxed">
              <strong>Compliance Amount (INR)</strong> is mandatory and must be
              greater than 0 when Status is <strong>Compliance</strong>. For all
              other statuses it is automatically cleared and Payment Status is
              set to <strong>Not due</strong>.
            </p>
          </div>

          <div className="border-t border-gray-200 pt-2.5 space-y-1">
            <p className="font-semibold text-gray-800">
              Document &amp; Duplicate Rules
            </p>
            <ul className="space-y-1 text-[11px] list-disc pl-4">
              <li>
                Document: <strong>PDF, DOC, or DOCX</strong> up to{" "}
                <strong>10 MB</strong> (1 file per submission).
              </li>
              <li>
                Hearing Date: <code>DD-MM-YYYY</code> (e.g.,{" "}
                <code>10-12-2026</code>) or <code>YYYY-MM-DD</code>.
              </li>
              <li>
                Duplicate active Court Number &amp; Case Number combinations are
                flagged immediately in chat so existing records are never
                overwritten.
              </li>
            </ul>
          </div>

          <div className="border-t border-gray-200 pt-2.5 space-y-1">
            <p className="font-semibold text-gray-800">Direct Registration</p>
            <p className="text-[11px] leading-relaxed">
              Once you reply <strong>YES</strong>, the court case is created
              directly in the register (tagged{" "}
              <span className="font-medium text-emerald-800">
                Received via WhatsApp Simulator
              </span>
              ) and immediately reflected across Court Cases, Payments, Finance
              Secretary&apos;s Dashboard, Document Downloads, and Audit History.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
