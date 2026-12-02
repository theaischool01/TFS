import {
  prisma,
  type AppPrismaClient,
  type AppTransactionClient,
} from "./prisma";
import type { AuditAction, AuditEntityType } from "./constants";

type DbClient = AppPrismaClient | AppTransactionClient;

export interface AuditInput {
  entityType: AuditEntityType;
  entityId: string;
  action: AuditAction;
  actorId: string;
  oldValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
  tx?: DbClient;
}

export async function recordAuditLog({
  entityType,
  entityId,
  action,
  actorId,
  oldValues = null,
  newValues = null,
  tx,
}: AuditInput) {
  const db = tx ?? prisma;
  return db.auditLog.create({
    data: {
      entityType,
      entityId,
      action,
      actorId,
      oldValues: oldValues ? JSON.stringify(oldValues) : null,
      newValues: newValues ? JSON.stringify(newValues) : null,
    },
  });
}

function parseSnapshot(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function getEntityAuditLogs(
  entityType: AuditEntityType,
  entityId: string
) {
  const logs = await prisma.auditLog.findMany({
    where: { entityType, entityId },
    include: {
      actor: {
        select: { id: true, name: true, email: true, role: true },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return logs.map((log) => ({
    id: log.id,
    entityType: log.entityType,
    entityId: log.entityId,
    action: log.action,
    actor: log.actor,
    oldValues: parseSnapshot(log.oldValues),
    newValues: parseSnapshot(log.newValues),
    createdAt: log.createdAt.toISOString(),
  }));
}
