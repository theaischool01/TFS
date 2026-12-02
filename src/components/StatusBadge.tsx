"use client";

import React from "react";

export type StatusTone = "neutral" | "green" | "amber" | "red";

interface Props {
  children: React.ReactNode;
  tone?: StatusTone;
  className?: string;
}

const TONE_CLASSES: Record<StatusTone, string> = {
  neutral: "text-gray-700 border-gray-300 bg-gray-50",
  green: "text-green-700 border-green-300 bg-white",
  amber: "text-amber-700 border-amber-300 bg-white",
  red: "text-red-700 border-red-300 bg-white",
};

export function StatusBadge({
  children,
  tone = "neutral",
  className = "",
}: Props) {
  return (
    <span
      className={`inline-block px-1.5 py-0.5 text-xs font-medium border rounded-sm whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function getCaseStatusTone(status: string): StatusTone {
  switch (status) {
    case "Compliance":
      return "red";
    case "Counter-affidavit":
    case "Conditional Appearance":
      return "amber";
    case "Disposed":
      return "green";
    default:
      return "neutral";
  }
}

export function getPaymentStatusTone(paymentStatus: string): StatusTone {
  switch (paymentStatus) {
    case "Pending":
      return "red";
    case "Paid":
    case "Sent":
      return "amber";
    case "Approved":
      return "green";
    default:
      return "neutral";
  }
}

export function getMeetingStatusTone(status: string): StatusTone {
  switch (status) {
    case "Completed":
      return "green";
    case "Cancelled":
      return "red";
    default:
      return "neutral";
  }
}

export function getPriorityTone(priority: string): StatusTone {
  switch (priority) {
    case "High":
      return "red";
    case "Medium":
      return "amber";
    default:
      return "neutral";
  }
}

export function getWorkStatusTone(status: string): StatusTone {
  switch (status) {
    case "Completed":
      return "green";
    case "Pending Approval":
      return "amber";
    default:
      return "neutral";
  }
}
