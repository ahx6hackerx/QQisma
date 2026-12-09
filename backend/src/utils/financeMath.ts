import { roundMoney, sumMoney, splitMoney } from "./money";

// Pure finance math, kept out of the route handlers so it can be tested
// directly (see scripts/math.test.ts). Types are structural on purpose.

export interface LedgerRow {
  type: "INCOME" | "EXPENSE";
  amount: number;
  status: string;
}

export interface PeriodSummary {
  reportedIncome: number;
  verifiedIncome: number;
  unverifiedIncome: number;
  reportedExpenses: number;
  verifiedExpenses: number;
  unverifiedExpenses: number;
  netVerifiedIncome: number;
}

export function summarizePeriod(rows: LedgerRow[]): PeriodSummary {
  const income = rows.filter((r) => r.type === "INCOME");
  const expense = rows.filter((r) => r.type === "EXPENSE");
  const reportedIncome = sumMoney(income.map((r) => r.amount));
  const verifiedIncome = sumMoney(income.filter((r) => r.status === "VERIFIED").map((r) => r.amount));
  const reportedExpenses = sumMoney(expense.map((r) => r.amount));
  const verifiedExpenses = sumMoney(expense.filter((r) => r.status === "VERIFIED").map((r) => r.amount));
  return {
    reportedIncome,
    verifiedIncome,
    unverifiedIncome: roundMoney(reportedIncome - verifiedIncome),
    reportedExpenses,
    verifiedExpenses,
    unverifiedExpenses: roundMoney(reportedExpenses - verifiedExpenses),
    netVerifiedIncome: roundMoney(verifiedIncome - verifiedExpenses),
  };
}

export interface Share {
  userId: string;
  sharePercent: number;
}

export interface DistributionLine {
  userId: string;
  sharePercent: number;
  amount: number;
}

// Distributes net verified income by current ownership. The parts always sum
// back to the net income exactly; the last line absorbs the rounding fils.
export function splitDistribution(netIncome: number, shares: Share[]): DistributionLine[] {
  const amounts = splitMoney(netIncome, shares.map((s) => s.sharePercent));
  return shares.map((share, index) => ({
    userId: share.userId,
    sharePercent: share.sharePercent,
    amount: amounts[index] ?? 0,
  }));
}

// Weighted vote result in percent of ownership that approved.
export interface VoteInput {
  userId: string;
  choice: "APPROVE" | "REJECT";
}

export function weightedApprovalPercent(ownership: Share[], votes: VoteInput[]): number {
  const shareByUser = new Map(ownership.map((o) => [o.userId, o.sharePercent]));
  const approve = votes
    .filter((v) => v.choice === "APPROVE")
    .reduce((sum, v) => sum + (shareByUser.get(v.userId) ?? 0), 0);
  return Math.round(approve * 100) / 100;
}
