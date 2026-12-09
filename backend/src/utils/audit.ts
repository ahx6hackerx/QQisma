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

// Appends one link to a property's audit chain. The advisory lock is held
// until the transaction commits, so two concurrent writers cannot both read
// the same chain tip and create a fork. The next writer starts after the first
// commit and sees its row.
//
// Exported separately so a test can run it inside a transaction on a scratch
// database without going through the app's shared client.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function appendAuditLog(tx: any, params: AuditParams) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`audit:${params.propertyId}`}))`;

  const previous = await tx.auditLog.findFirst({
    where: { propertyId: params.propertyId },
    orderBy: { seq: "desc" },
    select: { hash: true, seq: true },
  });
  const prevHash = previous?.hash ?? null;
  const seq = (previous?.seq ?? 0) + 1;
  const createdAt = new Date();
  const beforeValue = params.before !== undefined ? JSON.stringify(params.before) : null;
  const afterValue = params.after !== undefined ? JSON.stringify(params.after) : null;

  await tx.auditLog.create({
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
      seq,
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

// Records an immutable audit entry for a sensitive change (amount edits,
// ownership changes, closing overrides, dispute resolutions...).
// This is intentionally separate from ActivityLog: ActivityLog is a
// human-readable feed, AuditLog is the tamper-evident before/after trail.
export async function writeAuditLog(params: AuditParams) {
  await prisma.$transaction((tx) => appendAuditLog(tx, params));
}

// Human-readable activity feed entry (e.g. "Mohammad added 700 JD income").
export async function logActivity(propertyId: string, actorId: string | null, action: string, details?: string) {
  await prisma.activityLog.create({
    data: { propertyId, actorId: actorId ?? undefined, action, details },
  });
}
