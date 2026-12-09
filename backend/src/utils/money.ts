// Money is stored as JOD with three decimal places (1 JOD = 1000 fils).
// JavaScript numbers are binary floats, so naive addition drifts: 0.1 + 0.2
// is not 0.3. Every amount that leaves the ledger goes through roundMoney()
// first, which keeps the arithmetic stable and the displayed totals exact to
// the fils. This is a rounding boundary, not a replacement for a fixed-point
// database type; it removes the visible drift without a schema-wide rewrite.
export const MONEY_DECIMALS = 3;
const FACTOR = 10 ** MONEY_DECIMALS;

export function roundMoney(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round((amount + Number.EPSILON) * FACTOR) / FACTOR;
}

export function sumMoney(amounts: number[]): number {
  return roundMoney(amounts.reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0));
}

// Splits a total by percentages and fixes the rounding remainder on the last
// item, so the parts always add back to the whole (no missing fils).
export function splitMoney(total: number, percentages: number[]): number[] {
  const safeTotal = roundMoney(total);
  const amounts = percentages.map((pct) => roundMoney((safeTotal * pct) / 100));
  const diff = roundMoney(safeTotal - sumMoney(amounts));
  if (amounts.length > 0 && diff !== 0) {
    amounts[amounts.length - 1] = roundMoney(amounts[amounts.length - 1] + diff);
  }
  return amounts;
}
