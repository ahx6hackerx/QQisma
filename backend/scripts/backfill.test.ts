// Upgrade-path test: a database from before at-rest encryption holds plaintext
// TOTP secrets. The backfill must encrypt them in place, keep the same secret
// so existing authenticator codes still work, leave already-encrypted rows
// alone, and be safe to run twice.
//
// Run against a disposable database server:
//   BACKFILL_TEST_DATABASE_URL=postgresql://.../postgres npm run test:backfill
import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { backfillTotpSecrets } from "../src/utils/secretBackfill";
import { decryptSecret, encryptSecret, isEncrypted } from "../src/utils/secretBox";
import { generateCode, generateSecret, verifyCode } from "../src/utils/totp";

const TEST_DB = "qisma_backfill_test";
const baseUrl = process.env.BACKFILL_TEST_DATABASE_URL;
const TEST_KEY = "c".repeat(64);

function databaseUrl(name: string): string {
  const url = new URL(baseUrl!);
  url.pathname = `/${name}`;
  return url.toString();
}

function pushSchema(url: string) {
  const win = process.platform === "win32";
  execFileSync(win ? "npx.cmd" : "npx", ["prisma", "db", "push", "--skip-generate"], {
    cwd: process.cwd(),
    stdio: "pipe",
    shell: win,
    env: { ...process.env, DATABASE_URL: url },
  });
}

test(
  "backfill encrypts legacy plaintext 2FA secrets and keeps logins working",
  { skip: baseUrl ? false : "set BACKFILL_TEST_DATABASE_URL to a disposable server" },
  async () => {
    process.env.TOTP_ENCRYPTION_KEY = TEST_KEY;
    const admin = new PrismaClient({ datasources: { db: { url: databaseUrl("postgres") } } });
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${TEST_DB}" WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${TEST_DB}"`);

    const url = databaseUrl(TEST_DB);
    const db = new PrismaClient({ datasources: { db: { url } } });

    try {
      pushSchema(url);

      // Three shapes a real upgrade finds: plaintext, already encrypted, none.
      const plainA = generateSecret();
      const plainB = generateSecret();
      const encryptedC = encryptSecret(generateSecret());
      await db.$executeRawUnsafe(
        `INSERT INTO "users" ("id", "fullName", "email", "passwordHash", "twoFactorSecret", "twoFactorEnabled")
         VALUES ('u1', 'Legacy A', 'a@test.local', '', $1, true)`,
        plainA
      );
      await db.$executeRawUnsafe(
        `INSERT INTO "users" ("id", "fullName", "email", "passwordHash", "twoFactorSecret", "twoFactorEnabled")
         VALUES ('u2', 'Legacy B', 'b@test.local', '', $1, false)`,
        plainB
      );
      await db.$executeRawUnsafe(
        `INSERT INTO "users" ("id", "fullName", "email", "passwordHash", "twoFactorSecret", "twoFactorEnabled")
         VALUES ('u3', 'Already Encrypted', 'c@test.local', '', $1, true)`,
        encryptedC
      );
      await db.$executeRawUnsafe(
        `INSERT INTO "users" ("id", "fullName", "email", "passwordHash")
         VALUES ('u4', 'No Factor', 'd@test.local', '')`
      );

      const first = await backfillTotpSecrets(db);
      assert.deepEqual(first, { scanned: 3, reEncrypted: 2, alreadyEncrypted: 1 });

      const rows = await db.user.findMany({ orderBy: { id: "asc" } });
      const byId = new Map(rows.map((r) => [r.id, r]));

      for (const [id, plain] of [["u1", plainA], ["u2", plainB]] as const) {
        const stored = byId.get(id)!.twoFactorSecret!;
        assert.equal(isEncrypted(stored), true, `${id} must be encrypted at rest`);
        assert.equal(decryptSecret(stored), plain, `${id} must keep its original secret`);
      }
      // Old plaintext is gone from the column.
      assert.notEqual(byId.get("u1")!.twoFactorSecret, plainA);

      // The stored secret still accepts a code from the user's authenticator.
      const decryptedA = decryptSecret(byId.get("u1")!.twoFactorSecret!);
      assert.equal(verifyCode(decryptedA, generateCode(decryptedA, 1_800_000_000_000), 1_800_000_000_000), true);

      assert.equal(byId.get("u3")!.twoFactorSecret, encryptedC, "encrypted rows must not change");
      assert.equal(byId.get("u4")!.twoFactorSecret, null);

      // Second run is a no-op, not a double encryption.
      const second = await backfillTotpSecrets(db);
      assert.deepEqual(second, { scanned: 3, reEncrypted: 0, alreadyEncrypted: 3 });
      const after = await db.user.findMany({ orderBy: { id: "asc" } });
      assert.deepEqual(after.map((r) => r.twoFactorSecret), rows.map((r) => r.twoFactorSecret));

      // Missing key fails loudly and changes nothing.
      delete process.env.TOTP_ENCRYPTION_KEY;
      await db.$executeRawUnsafe(
        `UPDATE "users" SET "twoFactorSecret" = 'PLAINTEXT4' WHERE "id" = 'u4'`
      );
      await assert.rejects(() => backfillTotpSecrets(db), /TOTP_ENCRYPTION_KEY is not set/);
      const [u4] = await db.$queryRawUnsafe<{ s: string }[]>(
        `SELECT "twoFactorSecret" AS s FROM "users" WHERE "id" = 'u4'`
      );
      assert.equal(u4.s, "PLAINTEXT4", "a failed run must not leave a half-written row");
      process.env.TOTP_ENCRYPTION_KEY = TEST_KEY;
    } finally {
      delete process.env.TOTP_ENCRYPTION_KEY;
      await db.$disconnect();
      await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${TEST_DB}" WITH (FORCE)`);
      await admin.$disconnect();
    }
  }
);
