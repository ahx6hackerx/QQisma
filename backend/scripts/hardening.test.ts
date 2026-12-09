// End-to-end test for the production-hardening migration and the audit lock.
//
// It builds a scratch database with the pre-change schema (captured in
// prisma/legacy/pre-hardening.sql), inserts rows with real floating-point
// artifacts, applies the real migration SQL, and then checks:
//   - every money column is numeric(18,3) and the values are rounded once
//   - audit rows are numbered 1..n and the old chain still verifies
//   - 15 concurrent audit writes produce a single unbroken chain
//
// Run against a disposable database server:
//   HARDENING_TEST_DATABASE_URL=postgresql://.../qisma_test npm run test:hardening
import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { appendAuditLog, auditHash } from "../src/utils/audit";

const TEST_DB = "qisma_hardening_test";
const baseUrl = process.env.HARDENING_TEST_DATABASE_URL;

function databaseUrl(name: string): string {
  const url = new URL(baseUrl!);
  url.pathname = `/${name}`;
  return url.toString();
}

function runSqlFile(file: string, url: string) {
  const win = process.platform === "win32";
  execFileSync(
    win ? "npx.cmd" : "npx",
    ["prisma", "db", "execute", "--file", file, "--url", url],
    { cwd: process.cwd(), stdio: "pipe", shell: win }
  );
}

function verifyChain(logs: { prevHash: string | null; hash: string | null; createdAt: Date; propertyId: string; actorId: string; entityType: string; entityId: string; action: string; beforeValue: string | null; afterValue: string | null; reason: string | null }[]) {
  let prev: string | null = null;
  for (const log of logs) {
    const expected = auditHash(prev, {
      propertyId: log.propertyId,
      actorId: log.actorId,
      entityType: log.entityType,
      entityId: log.entityId,
      action: log.action,
      beforeValue: log.beforeValue,
      afterValue: log.afterValue,
      reason: log.reason,
      createdAt: log.createdAt,
    });
    assert.equal(log.prevHash, prev, "each row must point at the previous row");
    assert.equal(log.hash, expected, "each row hash must match its content");
    prev = log.hash;
  }
}

const MONEY_COLUMNS: [string, string][] = [
  ["properties", "estimatedValue"],
  ["properties", "noApprovalBelowAmount"],
  ["properties", "managerApprovalBelowAmount"],
  ["transactions", "amount"],
  ["confirmations", "confirmedAmount"],
  ["monthly_closings", "reportedIncome"],
  ["monthly_closings", "verifiedIncome"],
  ["monthly_closings", "unverifiedIncome"],
  ["monthly_closings", "reportedExpenses"],
  ["monthly_closings", "verifiedExpenses"],
  ["monthly_closings", "unverifiedExpenses"],
  ["monthly_closings", "netVerifiedIncome"],
  ["distributions", "netIncome"],
  ["distribution_items", "amount"],
  ["decisions", "amount"],
  ["tenants", "rentAmount"],
  ["maintenance_requests", "quoteAmount"],
  ["vendor_quotes", "amount"],
  ["recurring_rules", "amount"],
  ["listings", "price"],
  ["leads", "budgetMin"],
  ["leads", "budgetMax"],
];

test(
  "hardening migration keeps money exact and audit writes serialized",
  { skip: baseUrl ? false : "set HARDENING_TEST_DATABASE_URL to a disposable server" },
  async () => {
    const admin = new PrismaClient({ datasources: { db: { url: databaseUrl("postgres") } } });
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${TEST_DB}" WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${TEST_DB}"`);

    const url = databaseUrl(TEST_DB);
    const db = new PrismaClient({ datasources: { db: { url } } });

    try {
      runSqlFile("prisma/legacy/pre-hardening.sql", url);

      // Legacy data with the kind of float noise the old columns allowed.
      await db.$executeRawUnsafe(
        `INSERT INTO "organizations" ("id", "name") VALUES ('o1', 'Test Org')`
      );
      await db.$executeRawUnsafe(
        `INSERT INTO "users" ("id", "fullName", "email", "passwordHash") VALUES ('u1', 'Test User', 'u1@test.local', '')`
      );
      await db.$executeRawUnsafe(
        `INSERT INTO "properties" ("id", "organizationId", "name", "estimatedValue", "noApprovalBelowAmount", "managerApprovalBelowAmount")
         VALUES ('p1', 'o1', 'Legacy Property', 1234567.8912, 500.0004, 1999.9996)`
      );
      await db.$executeRawUnsafe(
        `INSERT INTO "transactions" ("id", "propertyId", "type", "category", "amount", "date", "createdById", "updatedAt")
         VALUES ('t1', 'p1', 'INCOME', 'rent', (0.1::float8 + 0.2::float8), now(), 'u1', now())`
      );

      let prev: string | null = null;
      for (let i = 0; i < 3; i += 1) {
        const createdAt = new Date(Date.UTC(2026, 0, 1, 0, 0, i));
        const hash = auditHash(prev, {
          propertyId: "p1",
          actorId: "u1",
          entityType: "TEST",
          entityId: `e${i}`,
          action: "TEST",
          beforeValue: null,
          afterValue: null,
          reason: null,
          createdAt,
        });
        // Pass a wall-clock timestamp (no zone): the column is timestamp(3),
        // and a zoned literal would be shifted by the server's session time zone.
        const wallTime = createdAt.toISOString().slice(0, 23).replace("T", " ");
        await db.$executeRaw`
          INSERT INTO "audit_logs" ("id", "propertyId", "actorId", "entityType", "entityId", "action", "beforeValue", "afterValue", "reason", "prevHash", "hash", "createdAt")
          VALUES (${`a${i}`}, 'p1', 'u1', 'TEST', ${`e${i}`}, 'TEST', NULL, NULL, NULL, ${prev}, ${hash}, ${wallTime}::timestamp)
        `;
        prev = hash;
      }

      runSqlFile("prisma/migrations/20261209000000_money_decimal_and_audit_seq/migration.sql", url);

      for (const [table, column] of MONEY_COLUMNS) {
        const rows = await db.$queryRawUnsafe<
          { data_type: string; numeric_precision: number; numeric_scale: number }[]
        >(
          `SELECT data_type, numeric_precision, numeric_scale
           FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = '${table}' AND column_name = '${column}'`
        );
        assert.equal(rows.length, 1, `${table}.${column} must exist`);
        assert.equal(rows[0].data_type, "numeric", `${table}.${column} must be fixed point`);
        assert.equal(rows[0].numeric_precision, 18);
        assert.equal(rows[0].numeric_scale, 3);
      }

      const [tx] = await db.$queryRawUnsafe<{ v: string }[]>(
        `SELECT "amount"::text AS v FROM "transactions" WHERE "id" = 't1'`
      );
      assert.equal(tx.v, "0.300", "0.1 + 0.2 must land on 300 fils, not 0.30000000000000004");

      const [p] = await db.$queryRawUnsafe<{ v: string; a: string; b: string }[]>(
        `SELECT "estimatedValue"::text AS v, "noApprovalBelowAmount"::text AS a, "managerApprovalBelowAmount"::text AS b
         FROM "properties" WHERE "id" = 'p1'`
      );
      assert.equal(p.v, "1234567.891");
      assert.equal(p.a, "500.000");
      assert.equal(p.b, "2000.000");

      const legacyLogs = await db.auditLog.findMany({
        where: { propertyId: "p1" },
        orderBy: { seq: "asc" },
      });
      assert.deepEqual(legacyLogs.map((l) => l.seq), [1, 2, 3]);
      verifyChain(legacyLogs);

      const writes = Array.from({ length: 15 }, (_, i) =>
        db.$transaction(
          (tx2) =>
            appendAuditLog(tx2, {
              propertyId: "p1",
              actorId: "u1",
              entityType: "CONCURRENT",
              entityId: `c${i}`,
              action: "CONCURRENT",
              after: { i },
            }),
          { maxWait: 15_000, timeout: 60_000 }
        )
      );
      await Promise.all(writes);

      const allLogs = await db.auditLog.findMany({
        where: { propertyId: "p1" },
        orderBy: { seq: "asc" },
      });
      assert.deepEqual(
        allLogs.map((l) => l.seq),
        Array.from({ length: 18 }, (_, i) => i + 1),
        "concurrent writers must take one sequence number each, with no gaps or forks"
      );
      verifyChain(allLogs);
    } finally {
      await db.$disconnect();
      await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${TEST_DB}" WITH (FORCE)`);
      await admin.$disconnect();
    }
  }
);
