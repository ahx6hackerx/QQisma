-- Production hardening migration.
--
-- 1. Money moves from double precision to numeric(18,3), the fixed-point JOD
--    unit (1 JOD = 1000 fils). Existing values are rounded once, to the fils.
-- 2. audit_logs gets a strict per-property sequence so concurrent writers are
--    ordered instead of forking the hash chain. Existing rows are numbered in
--    the same order the old verifier used (createdAt, then id).

ALTER TABLE "properties"
  ALTER COLUMN "estimatedValue" TYPE numeric(18, 3) USING round("estimatedValue"::numeric, 3),
  ALTER COLUMN "noApprovalBelowAmount" TYPE numeric(18, 3) USING round("noApprovalBelowAmount"::numeric, 3),
  ALTER COLUMN "managerApprovalBelowAmount" TYPE numeric(18, 3) USING round("managerApprovalBelowAmount"::numeric, 3);

ALTER TABLE "transactions"
  ALTER COLUMN "amount" TYPE numeric(18, 3) USING round("amount"::numeric, 3);

ALTER TABLE "confirmations"
  ALTER COLUMN "confirmedAmount" TYPE numeric(18, 3) USING round("confirmedAmount"::numeric, 3);

ALTER TABLE "monthly_closings"
  ALTER COLUMN "reportedIncome" TYPE numeric(18, 3) USING round("reportedIncome"::numeric, 3),
  ALTER COLUMN "verifiedIncome" TYPE numeric(18, 3) USING round("verifiedIncome"::numeric, 3),
  ALTER COLUMN "unverifiedIncome" TYPE numeric(18, 3) USING round("unverifiedIncome"::numeric, 3),
  ALTER COLUMN "reportedExpenses" TYPE numeric(18, 3) USING round("reportedExpenses"::numeric, 3),
  ALTER COLUMN "verifiedExpenses" TYPE numeric(18, 3) USING round("verifiedExpenses"::numeric, 3),
  ALTER COLUMN "unverifiedExpenses" TYPE numeric(18, 3) USING round("unverifiedExpenses"::numeric, 3),
  ALTER COLUMN "netVerifiedIncome" TYPE numeric(18, 3) USING round("netVerifiedIncome"::numeric, 3);

ALTER TABLE "distributions"
  ALTER COLUMN "netIncome" TYPE numeric(18, 3) USING round("netIncome"::numeric, 3);

ALTER TABLE "distribution_items"
  ALTER COLUMN "amount" TYPE numeric(18, 3) USING round("amount"::numeric, 3);

ALTER TABLE "decisions"
  ALTER COLUMN "amount" TYPE numeric(18, 3) USING round("amount"::numeric, 3);

ALTER TABLE "tenants"
  ALTER COLUMN "rentAmount" TYPE numeric(18, 3) USING round("rentAmount"::numeric, 3);

ALTER TABLE "maintenance_requests"
  ALTER COLUMN "quoteAmount" TYPE numeric(18, 3) USING round("quoteAmount"::numeric, 3);

ALTER TABLE "vendor_quotes"
  ALTER COLUMN "amount" TYPE numeric(18, 3) USING round("amount"::numeric, 3);

ALTER TABLE "recurring_rules"
  ALTER COLUMN "amount" TYPE numeric(18, 3) USING round("amount"::numeric, 3);

ALTER TABLE "listings"
  ALTER COLUMN "price" TYPE numeric(18, 3) USING round("price"::numeric, 3);

ALTER TABLE "leads"
  ALTER COLUMN "budgetMin" TYPE numeric(18, 3) USING round("budgetMin"::numeric, 3),
  ALTER COLUMN "budgetMax" TYPE numeric(18, 3) USING round("budgetMax"::numeric, 3);

ALTER TABLE "audit_logs" ADD COLUMN "seq" INTEGER;

WITH ranked AS (
  SELECT "id", row_number() OVER (PARTITION BY "propertyId" ORDER BY "createdAt" ASC, "id" ASC) AS rn
  FROM "audit_logs"
)
UPDATE "audit_logs" AS a
SET "seq" = ranked.rn
FROM ranked
WHERE a."id" = ranked."id";

ALTER TABLE "audit_logs" ALTER COLUMN "seq" SET NOT NULL;

CREATE UNIQUE INDEX "audit_logs_propertyId_seq_key" ON "audit_logs"("propertyId", "seq");
