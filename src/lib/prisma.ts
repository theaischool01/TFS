import { PrismaClient } from "@prisma/client";
import { getConfig } from "./config";

const COLD_START_RETRY_DELAYS_MS = [500, 1500] as const;

const TRANSIENT_PRISMA_CODES = new Set([
  "P1001", // Can't reach database server (e.g., Neon waking from idle sleep)
  "P1002", // Database server timed out
  "P1017", // Server has closed the connection
  "P2024", // Timed out fetching a new connection from the pool
]);

const TRANSIENT_MESSAGE_PATTERNS = [
  "can't reach database server",
  "server has closed the connection",
  "connection terminated unexpectedly",
  "connection reset by peer",
  "econnreset",
  "econnrefused",
  "etimedout",
  "socket hang up",
];

function isTransientConnectionError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { code?: unknown; message?: unknown };
  if (typeof record.code === "string" && TRANSIENT_PRISMA_CODES.has(record.code)) {
    return true;
  }
  if (typeof record.message === "string") {
    const lower = record.message.toLowerCase();
    return TRANSIENT_MESSAGE_PATTERNS.some((pattern) => lower.includes(pattern));
  }
  return false;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withDbRetry<T>(operation: () => Promise<T>): Promise<T> {
  let attempt = 0;
  for (;;) {
    try {
      return await operation();
    } catch (error) {
      if (
        attempt >= COLD_START_RETRY_DELAYS_MS.length ||
        !isTransientConnectionError(error)
      ) {
        throw error;
      }
      const delayMs = COLD_START_RETRY_DELAYS_MS[attempt];
      attempt += 1;
      await sleep(delayMs);
    }
  }
}

function createPrismaClient() {
  // Ensure env config (DATABASE_URL, DIRECT_URL, etc.) is validated before initializing DB connections
  const config = getConfig();
  const baseClient = new PrismaClient({
    log: config.appEnv === "development" ? ["error", "warn"] : ["error"],
    // Allow sufficient wait time for Neon serverless wake-up after 5 minutes of idle sleep
    transactionOptions: {
      maxWait: 10000,
      timeout: 15000,
    },
  });

  return baseClient.$extends({
    query: {
      $allModels: {
        async $allOperations({ args, query }) {
          return withDbRetry(() => query(args));
        },
      },
    },
  });
}

export type AppPrismaClient = ReturnType<typeof createPrismaClient>;
export type AppTransactionClient = Parameters<
  Parameters<AppPrismaClient["$transaction"]>[0]
>[0];

const globalForPrisma = globalThis as unknown as {
  prisma: AppPrismaClient | undefined;
};

let cachedClient: AppPrismaClient | undefined;

function getPrismaClient(): AppPrismaClient {
  if (globalForPrisma.prisma) {
    return globalForPrisma.prisma;
  }
  if (!cachedClient) {
    cachedClient = createPrismaClient();
    if (process.env.NODE_ENV !== "production") {
      globalForPrisma.prisma = cachedClient;
    }
  }
  return cachedClient;
}

// Lazy proxy so Next.js build-time route collection ("Collecting page data")
// does not eagerly validate runtime-only env vars (DATABASE_URL, DIRECT_URL, AUTH_SECRET)
// or open DB connections before the server actually starts.
export const prisma: AppPrismaClient = new Proxy({} as AppPrismaClient, {
  get(_target, prop) {
    if (
      prop === "then" ||
      prop === "__esModule" ||
      prop === "$$typeof" ||
      typeof prop === "symbol"
    ) {
      return undefined;
    }
    const client = getPrismaClient();
    const value = Reflect.get(client, prop, client);
    return typeof value === "function" ? value.bind(client) : value;
  },
});
