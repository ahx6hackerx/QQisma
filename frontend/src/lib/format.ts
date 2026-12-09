import { currentLang, t } from "../i18n";
import { CURRENCIES, convertFromJod, currentCurrency, activePropertyCurrency } from "../i18n/currency";

// Locale-aware formatting helpers. Every number and date uses Western digits
// in one consistent shape — "5 كانون الأول 2026" and "05/12/2026" — so a date
// is never ambiguous and columns of money always line up, in either language.
// Amounts stay in a .num (LTR, tabular) span; dates use dd/MM/yyyy order.

const ARABIC_MONTHS = [
  "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
  "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر",
];

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function toDate(value: string | Date) {
  const date = typeof value === "string" ? new Date(value) : value;
  return Number.isNaN(date.getTime()) ? null : date;
}

// `amount` is always the underlying value in JOD (the ledger's base
// currency) — this converts + formats it in whichever currency the user
// has picked (see context/CurrencyContext.tsx).
export function formatMoney(amount: number | null | undefined) {
  if (amount === null || amount === undefined) return "—";
  // Inside a property, its reporting currency wins over the global display
  // choice. The ledger stores JOD, so the number is converted, not relabeled.
  const code = activePropertyCurrency ?? currentCurrency;
  const converted = activePropertyCurrency
    ? amount * CURRENCIES[activePropertyCurrency].rateFromJod
    : convertFromJod(amount);
  const info = CURRENCIES[code];
  const formatted = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: info.decimals,
  }).format(converted);
  return `${formatted} ${info.code}`;
}

// "5 كانون الأول 2026" / "5 December 2026"
export function formatDate(value: string | Date | null | undefined) {
  if (!value) return "—";
  const date = toDate(value);
  if (!date) return "—";
  const monthName =
    currentLang === "en"
      ? new Intl.DateTimeFormat("en-US", { month: "long" }).format(date)
      : ARABIC_MONTHS[date.getMonth()];
  return `${date.getDate()} ${monthName} ${date.getFullYear()}`;
}

// "05/12/2026" — always day/month/year, never the machine's own order.
export function formatDateShort(value: string | Date | null | undefined) {
  if (!value) return "—";
  const date = toDate(value);
  if (!date) return "—";
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

// "05/12/2026 14:30"
export function formatDateTime(value: string | Date | null | undefined) {
  if (!value) return "—";
  const date = toDate(value);
  if (!date) return "—";
  return `${formatDateShort(date)} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// Shown under a native <input type="date">: the browser draws that field in
// the computer's own order (12/04/2026), which is ambiguous — this spells the
// chosen day out instead.
export function formatDateHint(value: string) {
  if (!value) return "";
  return formatDate(value);
}

export function monthLabel(month: number) {
  return t(ARABIC_MONTHS[month - 1] ?? String(month));
}
