// One-time upgrade path for databases created before at-rest encryption.
//
// Rows that still hold a plaintext TOTP secret are encrypted in place, so a
// later database dump cannot clone anyone's authenticator. The run is safe to
// repeat: encrypted rows are left untouched, and each update only succeeds if
// the row still holds the same plaintext (so a login that encrypted it first
// is not double-encrypted).
import type { PrismaClient } from "@prisma/client";
import { encryptSecret, getKey, isEncrypted } from "./secretBox";

export type BackfillResult = {
  scanned: number;
  reEncrypted: number;
  alreadyEncrypted: number;
};

export async function backfillTotpSecrets(db: PrismaClient): Promise<BackfillResult> {
  // Fail before touching the database if the key is missing or invalid, so a
  // run with no key never reports success and never writes a partial result.
  getKey();

  const users = await db.user.findMany({
    where: { twoFactorSecret: { not: null } },
    select: { id: true, twoFactorSecret: true },
  });

  let scanned = 0;
  let reEncrypted = 0;
  let alreadyEncrypted = 0;

  for (const user of users) {
    const stored = user.twoFactorSecret;
    if (!stored) continue;
    scanned += 1;

    if (isEncrypted(stored)) {
      alreadyEncrypted += 1;
      continue;
    }
    // Compare-and-swap on the plaintext value: if another writer changed the
    // row between the read and this update, count 0 and leave its value alone.
    const { count } = await db.user.updateMany({
      where: { id: user.id, twoFactorSecret: stored },
      data: { twoFactorSecret: encryptSecret(stored) },
    });
    if (count === 1) {
      reEncrypted += 1;
    } else {
      // A concurrent writer got there first (or changed the value): report it
      // as already encrypted when that is what happened, not as a silent miss.
      const current = await db.user.findUnique({
        where: { id: user.id },
        select: { twoFactorSecret: true },
      });
      if (current?.twoFactorSecret && isEncrypted(current.twoFactorSecret)) {
        alreadyEncrypted += 1;
      }
    }
  }

  return { scanned, reEncrypted, alreadyEncrypted };
}