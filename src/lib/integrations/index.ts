import { getConfig, getSafeIntegrationConfigs } from "../config";
import type { IntegrationKey } from "../constants";
import {
  MockECourtsAdapter,
  RealECourtsAdapter,
  type ECourtsAdapter,
} from "./ecourts";
import {
  MockHighCourtAdapter,
  RealHighCourtAdapter,
  type HighCourtAdapter,
} from "./highcourt";
import {
  MockEOfficeAdapter,
  RealEOfficeAdapter,
  type EOfficeAdapter,
} from "./eoffice";
import {
  MockIFMISAdapter,
  RealIFMISAdapter,
  type IFMISAdapter,
} from "./ifmis";
import type { IntegrationStatus } from "./types";

export function getECourtsAdapter(): ECourtsAdapter {
  const cfg = getConfig();
  return cfg.useMockApis
    ? new MockECourtsAdapter(cfg.integrations.ecourts)
    : new RealECourtsAdapter(cfg.integrations.ecourts);
}

export function getHighCourtAdapter(): HighCourtAdapter {
  const cfg = getConfig();
  return cfg.useMockApis
    ? new MockHighCourtAdapter(cfg.integrations.highcourt)
    : new RealHighCourtAdapter(cfg.integrations.highcourt);
}

export function getEOfficeAdapter(): EOfficeAdapter {
  const cfg = getConfig();
  return cfg.useMockApis
    ? new MockEOfficeAdapter(cfg.integrations.eoffice)
    : new RealEOfficeAdapter(cfg.integrations.eoffice);
}

export function getIFMISAdapter(): IFMISAdapter {
  const cfg = getConfig();
  return cfg.useMockApis
    ? new MockIFMISAdapter(cfg.integrations.ifmis)
    : new RealIFMISAdapter(cfg.integrations.ifmis);
}

async function getMockLastSync(key: IntegrationKey): Promise<string | null> {
  switch (key) {
    case "ecourts":
      return getECourtsAdapter().getLastSyncTime();
    case "highcourt":
      return getHighCourtAdapter().getLastSyncTime();
    case "eoffice":
      return getEOfficeAdapter().getLastSyncTime();
    case "ifmis":
      return getIFMISAdapter().getLastSyncTime();
  }
}

export async function getIntegrationsStatusList(): Promise<IntegrationStatus[]> {
  const configs = getSafeIntegrationConfigs();
  const rows: IntegrationStatus[] = [];

  for (const svc of configs) {
    const lastSyncAt = svc.mockMode ? await getMockLastSync(svc.key) : null;
    rows.push({
      provider: svc.key,
      displayName: svc.displayName,
      enabled: svc.enabled,
      mockMode: svc.mockMode,
      baseUrl: svc.baseUrl,
      timeoutMs: svc.timeoutMs,
      syncIntervalMinutes: svc.syncIntervalMinutes,
      hasCredentials: svc.hasCredentials,
      lastSyncAt,
      note: svc.mockMode
        ? "Using mock adapter (sample data)"
        : "Real adapter stub (not implemented)",
    });
  }

  return rows;
}

export * from "./types";
export * from "./ecourts";
export * from "./highcourt";
export * from "./eoffice";
export * from "./ifmis";
