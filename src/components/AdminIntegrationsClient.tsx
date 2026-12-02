"use client";

import type { IntegrationStatus } from "@/lib/integrations/types";
import { StatusBadge } from "./StatusBadge";
import { formatDateTimeIST } from "@/lib/datetime";

interface Props {
  useMockApis: boolean;
  integrations: IntegrationStatus[];
}

export function AdminIntegrationsClient({ useMockApis, integrations }: Props) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-300 pb-2">
        <h2 className="text-lg font-semibold text-gray-800">Integrations</h2>
        <span className="text-xs text-gray-700 border border-gray-300 bg-gray-100 px-2 py-1 rounded-sm">
          Global mode: {useMockApis ? "Mock (USE_MOCK_APIS=true)" : "Real stub"}
        </span>
      </div>

      <p className="text-sm text-gray-700 bg-gray-100 border border-gray-300 px-3 py-2 rounded-sm">
        External API adapters are placeholders. Real services are not called.
        API keys, usernames, and passwords are kept on the server and are never
        displayed here.
      </p>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse border border-gray-300 text-sm">
          <thead>
            <tr className="bg-gray-100">
              <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                System
              </th>
              <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                Enabled
              </th>
              <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                Mode
              </th>
              <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                Base URL
              </th>
              <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                Last Sync (IST)
              </th>
              <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                Interval / Timeout
              </th>
              <th className="border border-gray-300 px-3 py-2 text-left font-semibold">
                Action
              </th>
            </tr>
          </thead>
          <tbody>
            {integrations.map((item) => (
              <tr key={item.provider}>
                <td className="border border-gray-300 px-3 py-2">
                  <div className="font-medium text-gray-800">
                    {item.displayName}
                  </div>
                  <div className="text-xs text-gray-600">{item.note}</div>
                </td>
                <td className="border border-gray-300 px-3 py-2 whitespace-nowrap">
                  <StatusBadge tone={item.enabled ? "green" : "neutral"}>
                    {item.enabled ? "Enabled" : "Disabled"}
                  </StatusBadge>
                </td>
                <td className="border border-gray-300 px-3 py-2 whitespace-nowrap">
                  <StatusBadge tone={item.mockMode ? "amber" : "neutral"}>
                    {item.mockMode ? "Mock" : "Real stub"}
                  </StatusBadge>
                </td>
                <td className="border border-gray-300 px-3 py-2 font-mono text-xs">
                  {item.baseUrl || "Not configured"}
                </td>
                <td className="border border-gray-300 px-3 py-2 whitespace-nowrap text-xs">
                  {item.lastSyncAt
                    ? formatDateTimeIST(item.lastSyncAt)
                    : "Never"}
                </td>
                <td className="border border-gray-300 px-3 py-2 whitespace-nowrap text-xs text-gray-700">
                  {item.syncIntervalMinutes} min / {item.timeoutMs} ms
                </td>
                <td className="border border-gray-300 px-3 py-2 whitespace-nowrap">
                  <button
                    type="button"
                    disabled
                    title="Disabled while placeholder adapters are in use"
                    className="border border-gray-300 bg-gray-100 text-gray-500 text-xs px-2.5 py-1 rounded-sm cursor-not-allowed"
                  >
                    Test connection
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
