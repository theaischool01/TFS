import { z } from "zod";
import type { IntegrationKey } from "./constants";

const booleanString = z
  .string()
  .trim()
  .transform((val) => val.toLowerCase())
  .refine((val) => val === "true" || val === "false", {
    message: 'Must be "true" or "false"',
  })
  .transform((val) => val === "true");

const optionalUrl = z
  .string()
  .optional()
  .default("")
  .transform((val) => val.trim())
  .refine(
    (val) => {
      if (!val) return true;
      try {
        const parsed = new URL(val);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "Must be empty or a valid http(s) URL" }
  );

const positiveInt = (defaultVal: number) =>
  z
    .string()
    .optional()
    .default(String(defaultVal))
    .transform((val) => Number(val))
    .refine((n) => Number.isInteger(n) && n > 0, {
      message: "Must be a positive integer",
    });

const paymentLinkUrl = z
  .string()
  .optional()
  .default("/payment/compliance")
  .transform((val) => val.trim() || "/payment/compliance")
  .refine(
    (val) => {
      if (val.startsWith("/")) return true;
      try {
        const parsed = new URL(val);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "Must be a relative path starting with / or an http(s) URL" }
  );

const postgresUrl = (varName: string) =>
  z
    .string()
    .trim()
    .min(1, `${varName} is required`)
    .refine(
      (val) => {
        try {
          const parsed = new URL(val);
          const validProtocol =
            parsed.protocol === "postgresql:" ||
            parsed.protocol === "postgres:";
          return (
            validProtocol &&
            Boolean(parsed.hostname) &&
            parsed.pathname.length > 1
          );
        } catch {
          return false;
        }
      },
      {
        message: `${varName} must be a valid PostgreSQL connection URL (postgresql://... or postgres://...)`,
      }
    );

const rawEnvSchema = z.object({
  APP_NAME: z
    .string()
    .trim()
    .min(1, "APP_NAME is required")
    .default("Finance Secretary's Integrated Management System"),
  APP_ENV: z
    .enum(["development", "staging", "production", "test"])
    .default("development"),
  DATABASE_URL: postgresUrl("DATABASE_URL"),
  DIRECT_URL: postgresUrl("DIRECT_URL"),
  AUTH_SECRET: z
    .string()
    .trim()
    .min(16, "AUTH_SECRET must be at least 16 characters long"),
  USE_MOCK_APIS: booleanString.default("true"),
  ALERT_HEARING_DAYS: positiveInt(3),
  ALERT_FILE_PENDING_DAYS: positiveInt(5),
  ALERT_MEETING_HOURS: positiveInt(24),
  PAYMENT_LINK_BASE_URL: paymentLinkUrl,
  UPLOAD_STORAGE_DIR: z.string().trim().optional().default("./storage"),
  STORAGE_MODE: z.enum(["hybrid", "local", "database"]).default("hybrid"),

  GOOGLE_FORMS_INTEGRATION_ENABLED: booleanString.default("false"),
  GOOGLE_FORMS_WEBHOOK_SECRET: z.string().trim().optional().default(""),
  GOOGLE_FORMS_ALLOWED_FORM_ID: z.string().trim().optional().default(""),
  GOOGLE_FORMS_MAX_SKEW_SECONDS: positiveInt(300),

  ECOURTS_API_ENABLED: booleanString.default("false"),
  ECOURTS_API_BASE_URL: optionalUrl,
  ECOURTS_API_KEY: z.string().optional().default(""),
  ECOURTS_API_USERNAME: z.string().optional().default(""),
  ECOURTS_API_PASSWORD: z.string().optional().default(""),
  ECOURTS_API_TIMEOUT_MS: positiveInt(10000),
  ECOURTS_SYNC_INTERVAL_MINUTES: positiveInt(60),

  HIGHCOURT_API_ENABLED: booleanString.default("false"),
  HIGHCOURT_API_BASE_URL: optionalUrl,
  HIGHCOURT_API_KEY: z.string().optional().default(""),
  HIGHCOURT_API_USERNAME: z.string().optional().default(""),
  HIGHCOURT_API_PASSWORD: z.string().optional().default(""),
  HIGHCOURT_API_TIMEOUT_MS: positiveInt(10000),
  HIGHCOURT_SYNC_INTERVAL_MINUTES: positiveInt(60),

  EOFFICE_API_ENABLED: booleanString.default("false"),
  EOFFICE_API_BASE_URL: optionalUrl,
  EOFFICE_API_KEY: z.string().optional().default(""),
  EOFFICE_API_USERNAME: z.string().optional().default(""),
  EOFFICE_API_PASSWORD: z.string().optional().default(""),
  EOFFICE_API_TIMEOUT_MS: positiveInt(10000),
  EOFFICE_SYNC_INTERVAL_MINUTES: positiveInt(60),

  IFMIS_API_ENABLED: booleanString.default("false"),
  IFMIS_API_BASE_URL: optionalUrl,
  IFMIS_API_KEY: z.string().optional().default(""),
  IFMIS_API_USERNAME: z.string().optional().default(""),
  IFMIS_API_PASSWORD: z.string().optional().default(""),
  IFMIS_API_TIMEOUT_MS: positiveInt(10000),
  IFMIS_SYNC_INTERVAL_MINUTES: positiveInt(60),
});

export interface ExternalServiceConfig {
  key: IntegrationKey;
  displayName: string;
  enabled: boolean;
  mockMode: boolean;
  baseUrl: string;
  apiKey: string;
  username: string;
  password: string;
  timeoutMs: number;
  syncIntervalMinutes: number;
}

export interface SafeServiceConfig {
  key: IntegrationKey;
  displayName: string;
  enabled: boolean;
  mockMode: boolean;
  baseUrl: string;
  timeoutMs: number;
  syncIntervalMinutes: number;
  hasCredentials: boolean;
}

export interface AppConfig {
  appName: string;
  appEnv: "development" | "staging" | "production" | "test";
  databaseUrl: string;
  directUrl: string;
  authSecret: string;
  useMockApis: boolean;
  alerts: {
    hearingDays: number;
    filePendingDays: number;
    meetingHours: number;
  };
  paymentLinkBaseUrl: string;
  uploadStorageDir: string;
  storageMode: "hybrid" | "local" | "database";
  googleForms: {
    enabled: boolean;
    webhookSecret: string;
    allowedFormId: string;
    maxSkewSeconds: number;
  };
  integrations: Record<IntegrationKey, ExternalServiceConfig>;
}

let cachedConfig: AppConfig | null = null;

export function loadAndValidateConfig(
  env: NodeJS.ProcessEnv = process.env
): AppConfig {
  const result = rawEnvSchema.safeParse(env);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Environment validation failed:\n${details}`);
  }

  const parsed = result.data;

  if (
    parsed.GOOGLE_FORMS_INTEGRATION_ENABLED &&
    parsed.GOOGLE_FORMS_WEBHOOK_SECRET.length < 24
  ) {
    throw new Error(
      "Environment validation failed:\n  - GOOGLE_FORMS_WEBHOOK_SECRET: Must be at least 24 characters long when GOOGLE_FORMS_INTEGRATION_ENABLED=true"
    );
  }

  return {
    appName: parsed.APP_NAME,
    appEnv: parsed.APP_ENV,
    databaseUrl: parsed.DATABASE_URL,
    directUrl: parsed.DIRECT_URL,
    authSecret: parsed.AUTH_SECRET,
    useMockApis: parsed.USE_MOCK_APIS,
    alerts: {
      hearingDays: parsed.ALERT_HEARING_DAYS,
      filePendingDays: parsed.ALERT_FILE_PENDING_DAYS,
      meetingHours: parsed.ALERT_MEETING_HOURS,
    },
    paymentLinkBaseUrl: parsed.PAYMENT_LINK_BASE_URL,
    uploadStorageDir: parsed.UPLOAD_STORAGE_DIR,
    storageMode: parsed.STORAGE_MODE,
    googleForms: {
      enabled: parsed.GOOGLE_FORMS_INTEGRATION_ENABLED,
      webhookSecret: parsed.GOOGLE_FORMS_WEBHOOK_SECRET,
      allowedFormId: parsed.GOOGLE_FORMS_ALLOWED_FORM_ID,
      maxSkewSeconds: parsed.GOOGLE_FORMS_MAX_SKEW_SECONDS,
    },
    integrations: {
      ecourts: {
        key: "ecourts",
        displayName: "eCourts",
        enabled: parsed.ECOURTS_API_ENABLED,
        mockMode: parsed.USE_MOCK_APIS,
        baseUrl: parsed.ECOURTS_API_BASE_URL,
        apiKey: parsed.ECOURTS_API_KEY,
        username: parsed.ECOURTS_API_USERNAME,
        password: parsed.ECOURTS_API_PASSWORD,
        timeoutMs: parsed.ECOURTS_API_TIMEOUT_MS,
        syncIntervalMinutes: parsed.ECOURTS_SYNC_INTERVAL_MINUTES,
      },
      highcourt: {
        key: "highcourt",
        displayName: "High Court Portal",
        enabled: parsed.HIGHCOURT_API_ENABLED,
        mockMode: parsed.USE_MOCK_APIS,
        baseUrl: parsed.HIGHCOURT_API_BASE_URL,
        apiKey: parsed.HIGHCOURT_API_KEY,
        username: parsed.HIGHCOURT_API_USERNAME,
        password: parsed.HIGHCOURT_API_PASSWORD,
        timeoutMs: parsed.HIGHCOURT_API_TIMEOUT_MS,
        syncIntervalMinutes: parsed.HIGHCOURT_SYNC_INTERVAL_MINUTES,
      },
      eoffice: {
        key: "eoffice",
        displayName: "e-Office (NIC)",
        enabled: parsed.EOFFICE_API_ENABLED,
        mockMode: parsed.USE_MOCK_APIS,
        baseUrl: parsed.EOFFICE_API_BASE_URL,
        apiKey: parsed.EOFFICE_API_KEY,
        username: parsed.EOFFICE_API_USERNAME,
        password: parsed.EOFFICE_API_PASSWORD,
        timeoutMs: parsed.EOFFICE_API_TIMEOUT_MS,
        syncIntervalMinutes: parsed.EOFFICE_SYNC_INTERVAL_MINUTES,
      },
      ifmis: {
        key: "ifmis",
        displayName: "IFMIS",
        enabled: parsed.IFMIS_API_ENABLED,
        mockMode: parsed.USE_MOCK_APIS,
        baseUrl: parsed.IFMIS_API_BASE_URL,
        apiKey: parsed.IFMIS_API_KEY,
        username: parsed.IFMIS_API_USERNAME,
        password: parsed.IFMIS_API_PASSWORD,
        timeoutMs: parsed.IFMIS_API_TIMEOUT_MS,
        syncIntervalMinutes: parsed.IFMIS_SYNC_INTERVAL_MINUTES,
      },
    },
  };
}

export function getConfig(): AppConfig {
  if (!cachedConfig) {
    cachedConfig = loadAndValidateConfig(process.env);
  }
  return cachedConfig;
}

// Excludes apiKey, username, and password before sending to admin UI.
export function getSafeIntegrationConfigs(): SafeServiceConfig[] {
  const cfg = getConfig();
  return Object.values(cfg.integrations).map((svc) => ({
    key: svc.key,
    displayName: svc.displayName,
    enabled: svc.enabled,
    mockMode: svc.mockMode,
    baseUrl: svc.baseUrl,
    timeoutMs: svc.timeoutMs,
    syncIntervalMinutes: svc.syncIntervalMinutes,
    hasCredentials: Boolean(svc.apiKey || (svc.username && svc.password)),
  }));
}
