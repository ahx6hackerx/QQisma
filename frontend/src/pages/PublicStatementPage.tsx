import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { statementApi } from "../api/client";
import { ErrorText } from "../components/ui/ErrorText";
import { PageSpinner } from "../components/ui/Spinner";
import { formatDate, formatMoney } from "../lib/format";
import { useLanguage } from "../context/LanguageContext";
import { setPropertyCurrency } from "../i18n/currency";

interface Statement {
  property: { name: string; address?: string | null; estimatedValue?: number | null; currency?: string; createdAt: string };
  ownership: { name: string; sharePercent: number }[];
  latestClosing: {
    periodYear: number;
    periodMonth: number;
    verifiedIncome: number;
    verifiedExpenses: number;
    netVerifiedIncome: number;
  } | null;
}

export default function PublicStatementPage() {
  const { token } = useParams<{ token: string }>();
  const { language } = useLanguage();
  const ar = language === "ar";
  const [data, setData] = useState<Statement | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    statementApi
      .get(token)
      .then(setData)
      .catch((err) => setError((err as Error).message));
    return () => setPropertyCurrency(null);
  }, [token]);

  // A public statement must show the property's own reporting currency.
  if (data) setPropertyCurrency(data.property.currency ?? null);

  if (error) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <ErrorText message={error} />
      </div>
    );
  }
  if (!data) return <PageSpinner />;

  const closing = data.latestClosing;

  return (
    <div className="min-h-screen bg-parchment-100 px-4 py-10">
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="text-center">
          <p className="font-display text-2xl font-bold text-ink-800">{ar ? "قِسمة" : "Qisma"}</p>
          <p className="mt-1 text-sm text-ink-400">
            {ar ? "كشف حالة عقار — للقراءة فقط" : "Property statement — read only"}
          </p>
        </div>

        <div className="card p-6">
          <h1 className="font-display text-xl font-bold text-ink-800">{data.property.name}</h1>
          {data.property.address && <p className="mt-1 text-sm text-ink-400">{data.property.address}</p>}
          <p className="mt-1 text-xs text-ink-400">{ar ? "أُنشئ في" : "Created"} {formatDate(data.property.createdAt)}</p>

          <h2 className="mt-5 font-display text-base font-semibold text-ink-700">{ar ? "الملكية" : "Ownership"}</h2>
          <div className="mt-2 divide-y divide-ink-100">
            {data.ownership.map((o) => (
              <div key={o.name} className="flex items-center justify-between py-2 text-sm">
                <span className="text-ink-700">{o.name}</span>
                <span className="num font-semibold text-ink-700">{o.sharePercent}%</span>
              </div>
            ))}
          </div>

          {closing && (
            <>
              <h2 className="mt-5 font-display text-base font-semibold text-ink-700">
                {ar ? "آخر إقفال شهري" : "Latest monthly closing"} — {closing.periodMonth}/{closing.periodYear}
              </h2>
              <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-md bg-parchment-100 p-3">
                  <p className="text-xs text-ink-400">{ar ? "إيراد موثق" : "Verified income"}</p>
                  <p className="num text-sm font-semibold text-ink-700">{formatMoney(closing.verifiedIncome)}</p>
                </div>
                <div className="rounded-md bg-parchment-100 p-3">
                  <p className="text-xs text-ink-400">{ar ? "مصروف موثق" : "Verified expense"}</p>
                  <p className="num text-sm font-semibold text-ink-700">{formatMoney(closing.verifiedExpenses)}</p>
                </div>
                <div className="rounded-md bg-parchment-100 p-3">
                  <p className="text-xs text-ink-400">{ar ? "الصافي" : "Net"}</p>
                  <p className="num text-sm font-semibold text-ink-800">{formatMoney(closing.netVerifiedIncome)}</p>
                </div>
              </div>
            </>
          )}

          <p className="mt-6 border-t border-ink-100 pt-3 text-xs text-ink-400">
            {ar
              ? "هذا الكشف صادر من منصة قِسمة. لا يحتوي على بيانات دخول أو مستندات خاصة."
              : "This statement is issued by Qisma. It contains no login data or private documents."}
          </p>
        </div>
      </div>
    </div>
  );
}
