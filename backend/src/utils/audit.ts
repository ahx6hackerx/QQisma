import crypto from "crypto";
import { prisma } from "../lib/prisma";

interface AuditParams {
  propertyId: string;
  actorId: string;
  entityType: string;
  entityId: string;
  action: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
}

interface HashInput {
  propertyId: string;
  actorId: string;
  entityType: string;
  entityId: string;
  action: string;
  beforeValue: string | null;
  afterValue: string | null;
  reason: string | null;
  createdAt: Date;
}

// A row's hash covers its own content plus the previous row's hash. Editing
// or deleting any entry therefore breaks the chain for every later entry,
// which is what makes the trail tamper-evident rather than just append-only
// by convention.
export function auditHash(prevHash: string | null, data: HashInput): string {
  return crypto
    .createHash("sha256")
    .update(
      [
        prevHash ?? "",
        data.propertyId,
        data.actorId,
        data.entityType,
        data.entityId,
        data.action,
        data.beforeValue ?? "",
        data.afterValue ?? "",
        data.reason ?? "",
        data.createdAt.toISOString(),
      ].join("|")
    )
    .digest("hex");
}

// Records an immutable audit entry for a sensitive change (amount edits,
// ownership changes, closing overrides, dispute resolutions...).
// This is intentionally separate from ActivityLog: ActivityLog is a
// human-readable feed, AuditLog is the tamper-evident before/after trail.
export async function writeAuditLog(params: AuditParams) {
  const previous = await prisma.auditLog.findFirst({
    where: { propertyId: params.propertyId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { hash: true },
  });
  const prevHash = previous?.hash ?? null;
  const createdAt = new Date();
  const beforeValue = params.before !== undefined ? JSON.stringify(params.before) : null;
  const afterValue = params.after !== undefined ? JSON.stringify(params.after) : null;

  await prisma.auditLog.create({
    data: {
      propertyId: params.propertyId,
      actorId: params.actorId,
      entityType: params.entityType,
      entityId: params.entityId,
      action: params.action,
      beforeValue,
      afterValue,
      reason: params.reason,
      prevHash,
      hash: auditHash(prevHash, {
        propertyId: params.propertyId,
        actorId: params.actorId,
        entityType: params.entityType,
        entityId: params.entityId,
        action: params.action,
        beforeValue,
        afterValue,
        reason: params.reason ?? null,
        createdAt,
      }),
      createdAt,
    },
  });
}

// Human-readable activity feed entry (e.g. "Mohammad added 700 JD income").
export async function logActivity(propertyId: string, actorId: string | null, action: string, details?: string) {
  await prisma.activityLog.create({
    data: { propertyId, actorId: actorId ?? undefined, action, details },
  });
}
