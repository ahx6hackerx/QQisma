import test from "node:test";
import assert from "node:assert/strict";
import { roundMoney, sumMoney, splitMoney } from "../src/utils/money";
import { summarizePeriod, splitDistribution, weightedApprovalPercent } from "../src/utils/financeMath";
import { evaluateDecisionVotes } from "../src/utils/decisionRules";
import { generateSecret, generateCode, verifyCode } from "../src/utils/totp";

test("roundMoney removes float drift", () => {
  assert.equal(roundMoney(0.1 + 0.2), 0.3);
  assert.equal(roundMoney(1.0005), 1.001);
  assert.equal(roundMoney(Number.NaN), 0);
});

test("sumMoney adds a long ledger without drift", () => {
  const rows = Array.from({ length: 1000 }, () => 0.001);
  assert.equal(sumMoney(rows), 1);
});

test("splitMoney parts add back to the whole", () => {
  const parts = splitMoney(1000, [33.33, 33.33, 33.34]);
  assert.equal(sumMoney(parts), 1000);
  assert.equal(parts.length, 3);
});

test("summarizePeriod separates reported and verified money", () => {
  const summary = summarizePeriod([
    { type: "INCOME", amount: 700, status: "VERIFIED" },
    { type: "INCOME", amount: 300, status: "REPORTED" },
    { type: "EXPENSE", amount: 200, status: "VERIFIED" },
    { type: "EXPENSE", amount: 50, status: "REPORTED" },
  ]);
  assert.equal(summary.reportedIncome, 1000);
  assert.equal(summary.verifiedIncome, 700);
  assert.equal(summary.unverifiedIncome, 300);
  assert.equal(summary.reportedExpenses, 250);
  assert.equal(summary.verifiedExpenses, 200);
  assert.equal(summary.netVerifiedIncome, 500);
});

test("splitDistribution follows ownership and keeps the total exact", () => {
  const lines = splitDistribution(1000, [
    { userId: "a", sharePercent: 33.33 },
    { userId: "b", sharePercent: 33.33 },
    { userId: "c", sharePercent: 33.34 },
  ]);
  assert.equal(sumMoney(lines.map((l) => l.amount)), 1000);
  assert.equal(lines[2].amount, 333.4);
});

test("weighted voting counts ownership, not head count", () => {
  const ownership = [
    { userId: "big", sharePercent: 70 },
    { userId: "small", sharePercent: 30 },
  ];
  assert.equal(
    weightedApprovalPercent(ownership, [
      { userId: "big", choice: "APPROVE" },
      { userId: "small", choice: "REJECT" },
    ]),
    70
  );
});

test("majority rule passes at 50 percent and fails below it", () => {
  const ownership = [
    { userId: "a", sharePercent: 40 },
    { userId: "b", sharePercent: 35 },
    { userId: "c", sharePercent: 25 },
  ];
  const passed = evaluateDecisionVotes("MAJORITY_VOTE", ownership, [
    { userId: "a", choice: "APPROVE" },
    { userId: "b", choice: "APPROVE" },
  ]);
  assert.equal(passed.passed, true);
  assert.equal(passed.resultPercent, 75);

  const failed = evaluateDecisionVotes("MAJORITY_VOTE", ownership, [
    { userId: "b", choice: "APPROVE" },
    { userId: "c", choice: "REJECT" },
  ]);
  assert.equal(failed.passed, false);
});

test("unanimous rule needs every share", () => {
  const ownership = [
    { userId: "a", sharePercent: 60 },
    { userId: "b", sharePercent: 40 },
  ];
  const partial = evaluateDecisionVotes("UNANIMOUS_VOTE", ownership, [{ userId: "a", choice: "APPROVE" }]);
  assert.equal(partial.passed, false);
  const full = evaluateDecisionVotes("UNANIMOUS_VOTE", ownership, [
    { userId: "a", choice: "APPROVE" },
    { userId: "b", choice: "APPROVE" },
  ]);
  assert.equal(full.passed, true);
});

test("TOTP codes verify and reject a wrong code", () => {
  const secret = generateSecret();
  const code = generateCode(secret);
  assert.equal(verifyCode(secret, code), true);
  assert.equal(verifyCode(secret, code === "000000" ? "111111" : "000000"), false);
});
