import type { IntegrationKey } from "../constants";

export interface IntegrationStatus {
  provider: IntegrationKey;
  displayName: string;
  enabled: boolean;
  mockMode: boolean;
  baseUrl: string;
  timeoutMs: number;
  syncIntervalMinutes: number;
  hasCredentials: boolean;
  lastSyncAt: string | null;
  note: string;
}
