import { FormEvent, useEffect, useState } from "react";
import { useOutletContext, useParams, Link } from "react-router-dom";
import { AlertTriangle, Vote, FileWarning, TrendingUp, TrendingDown, Sparkles, Search, Send } from "lucide-react";
import { financeApi, propertiesApi, reportsApi } from "../../api/client";
import { Stat } from "../../components/ui/Stat";
import { formatMoney, monthLabel } from "../../lib/format";
import { CURRENCIES } from "../../i18n/currency";
import { ErrorText } from "../../components/ui/ErrorText";
import { useLanguage } from "../../context/LanguageContext";
import { answerQuestion } from "../../lib/assistant";
import type { PropertyContext } from "../../components/layout/PropertyLayout";
import DeletePropertyCard from "../../components/DeletePropertyCard";
import type { ActivityItem, Anomaly } from "../../types";

export default function OverviewPage() {
  const { ownership, stats, property, myRole, refresh } = useOutletContext<PropertyContext>();
  const { propertyId } = useParams<{ propertyId: string }>();
  const { t, language } = useLanguage();
  const [moneyFlow, setMoneyFlow] = useState<{ income: number; expense: number; net: number } | null>(null);
  const [activity, setActivity] = useState<ActivityItem[] | null>(null);
  const [anomalies, setAnomalies] = useState<Anomaly[]>([]);

  const now = new Date();

  useEffect(() => {
    if (!propertyId) return;
    financeApi.whereDidTheMoneyGo(propertyId, now.getFullYear(), now.getMonth() + 1).then(setMoneyFlow);
    reportsApi.activity(propertyId).then((items) => setActivity(items.slice(0, 6)));
    financeApi.anomalies(propertyId).then(setAnomalies);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId]);

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat
          label={t("عمليات غير موثقة")}
          value={stats.unverifiedCount}
          tone={stats.unverifiedCount > 0 ? "brass" : "default"}
          icon={<FileWarning className="h-4 w-4" />}
        />
        <Stat
          label={t("اعتراضات مفتوحة")}
          value={stats.openDisputes}
          tone={stats.openDisputes > 0 ? "clay" : "default"}
          icon={<AlertTriangle className="h-4 w-4" />}
        />
        <Stat
          label={t("قرارات قيد التصويت")}
          value={stats.pendingDecisions}
          tone={stats.pendingDecisions > 0 ? "brass" : "default"}
          icon={<Vote className="h-4 w-4" />}
        />
        <Stat label={t("عدد الشركاء")} value={ownership.length} />
      </div>

      {anomalies.length > 0 && (
        <div className="card border-clay-100 bg-clay-50/40 p-5">
          <div className="mb-3 flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-clay-500" />
            <h2 className="font-display text-base font-semibold text-ink-800">
              {language === "ar" ? "تنبيهات ذكية" : "Smart alerts"}
            </h2>
          </div>
          <div className="space-y-2">
            {anomalies.map((a) => (
              <p key={a.transactionId} className="text-sm text-clay-600">
                {language === "ar"
                  ? `مصروف "${a.category}" هذا الشهر (${formatMoney(a.amount)}) أعلى من المعتاد بنسبة ${a.percentAbove}% (المتوسط ${formatMoney(a.average)}).`
                  : `This month's "${a.category}" expense (${formatMoney(a.amount)}) is ${a.percentAbove}% above the usual average of ${formatMoney(a.average)}.`}
              </p>
            ))}
          </div>
        </div>
      )}

      <AskQismaWidget />

      <div className="grid gap-6 md:grid-cols-2">
        <div className="card p-5">
          <h2 className="mb-4 font-display text-base font-semibold text-ink-800">{t("هيكل الملكية")}</h2>
          <div className="space-y-3">
            {ownership.map((o) => (
              <div key={o.id}>
                <div className="mb-1 flex items-center justify-between text-sm">
                  <span className="font-medium text-ink-700">{o.user.fullName}</span>
                  <span className="num font-semibold text-ink-700">{o.sharePercent}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-ink-100">
                  <div className="h-full rounded-full bg-brass-400" style={{ width: `${o.sharePercent}%` }} />
                </div>
              </div>
            ))}
          </div>
          <Link to={`/app/properties/${propertyId}/ownership`} className="mt-4 inline-block text-sm font-medium text-brass-600 hover:underline">
            {language === "ar" ? "عرض تفاصيل الملكية والشركاء ←" : "View ownership & partner details →"}
          </Link>
        </div>

        <div className="card p-5">
          <h2 className="mb-1 font-display text-base font-semibold text-ink-800">{t("أين ذهبت الأموال؟")}</h2>
          <p className="mb-4 text-xs text-ink-400">
            {t(monthLabel(now.getMonth() + 1))} {now.getFullYear()}
          </p>
          {moneyFlow && (
            <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-3">
              <div className="rounded-md bg-sage-50 p-3">
                <p className="flex items-center gap-1 text-xs text-sage-600">
                  <TrendingUp className="h-3.5 w-3.5" /> {t("الدخل")}
                </p>
                <p className="num mt-1 text-lg font-bold text-sage-600">{formatMoney(moneyFlow.income)}</p>
              </div>
              <div className="rounded-md bg-clay-50 p-3">
                <p className="flex items-center gap-1 text-xs text-clay-500">
                  <TrendingDown className="h-3.5 w-3.5" /> {t("المصاريف")}
                </p>
                <p className="num mt-1 text-lg font-bold text-clay-500">{formatMoney(moneyFlow.expense)}</p>
              </div>
              <div className="rounded-md bg-ink-50 p-3">
                <p className="text-xs text-ink-500">{t("الصافي")}</p>
                <p className="num mt-1 text-lg font-bold text-ink-800">{formatMoney(moneyFlow.net)}</p>
              </div>
            </div>
          )}
          <Link to={`/app/properties/${propertyId}/finance`} className="mt-4 inline-block text-sm font-medium text-brass-600 hover:underline">
            {language === "ar" ? "عرض السجل المالي الكامل ←" : "View the full financial ledger →"}
          </Link>
        </div>
      </div>

      <div className="card p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-base font-semibold text-ink-800">{t("آخر النشاطات")}</h2>
          <Link to={`/app/properties/${propertyId}/activity`} className="text-sm font-medium text-brass-600 hover:underline">
            {language === "ar" ? "عرض الكل ←" : "View all →"}
          </Link>
        </div>
        <div className="space-y-3">
          {activity?.length === 0 && <p className="text-sm text-ink-400">{t("لا يوجد نشاط بعد.")}</p>}
          {activity?.map((a) => (
            <div key={a.id} className="flex items-start gap-3 text-sm">
              <div className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brass-400" />
              <div>
                <p className="text-ink-700">
                  <span className="font-medium">{a.actorName}</span> — {a.details}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {myRole === "OWNER" && propertyId && (
        <PropertyCurrencyCard propertyId={propertyId} current={property.currency ?? "JOD"} onSaved={refresh} />
      )}

      {myRole === "OWNER" && propertyId && <DeletePropertyCard propertyId={propertyId} propertyName={property.name} />}
    </div>
  );
}

function PropertyCurrencyCard({
  propertyId,
  current,
  onSaved,
}: {
  propertyId: string;
  current: string;
  onSaved: () => void;
}) {
  const { language } = useLanguage();
  const ar = language === "ar";
  const [currency, setCurrency] = useState(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    setBusy(true);
    try {
      await propertiesApi.update(propertyId, { currency });
      onSaved();
      setSaved(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card p-5">
      <h2 className="font-display text-base font-semibold text-ink-800">
        {ar ? "عملة عرض العقار" : "Property reporting currency"}
      </h2>
      <p className="mt-1 mb-3 text-sm text-ink-500">
        {ar
          ? "كل المبالغ محفوظة بالدينار الأردني. اختيار عملة أخرى يحوّل المعروض في صفحات هذا العقار بسعر تقديري ثابت."
          : "All amounts are stored in JOD. Choosing another currency converts the totals shown on this property's pages at a fixed estimated rate."}
      </p>
      <ErrorText message={error} />
      {saved && (
        <p className="mb-2 rounded-md bg-sage-50 px-3 py-2 text-sm text-sage-600">
          {ar ? "تم تحديث عملة العرض." : "Reporting currency updated."}
        </p>
      )}
      <form onSubmit={save} className="flex flex-wrap items-end gap-2">
        <select className="input w-auto" value={currency} onChange={(e) => setCurrency(e.target.value)}>
          {Object.values(CURRENCIES).map((c) => (
            <option key={c.code} value={c.code}>
              {c.code} — {ar ? c.nameAr : c.nameEn}
            </option>
          ))}
        </select>
        <button className="btn-outline text-sm" disabled={busy}>
          {ar ? "حفظ العملة" : "Save currency"}
        </button>
      </form>
    </div>
  );
}

function AskQismaWidget() {
  const { propertyId } = useParams<{ propertyId: string }>();
  const { language } = useLanguage();
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleAsk(e: FormEvent) {
    e.preventDefault();
    if (!propertyId || !question.trim()) return;
    setLoading(true);
    setAnswer(null);
    const result = await answerQuestion(propertyId, question, language);
    setAnswer(result);
    setLoading(false);
  }

  const suggestions =
    language === "ar" ? ["كم بقي لي؟", "نسبة ملكيتي؟", "اعتراضات مفتوحة؟"] : ["How much is left?", "My ownership share?", "Open disputes?"];

  return (
    <div className="card p-5">
      <div className="mb-3 flex items-center gap-2">
        <Search className="h-4 w-4 text-brass-600" />
        <h2 className="font-display text-base font-semibold text-ink-800">
          {language === "ar" ? "اسأل قِسمة" : "Ask Qisma"}
        </h2>
      </div>
      <form onSubmit={handleAsk} className="flex gap-2">
        <input
          className="input"
          placeholder={language === "ar" ? "اكتب سؤالك عن هذا العقار..." : "Ask a question about this property..."}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <button className="btn-outline shrink-0 text-sm" disabled={loading}>
          <Send className="h-4 w-4" />
        </button>
      </form>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {suggestions.map((s) => (
          <button key={s} onClick={() => setQuestion(s)} className="rounded-full bg-parchment-100 px-2.5 py-1 text-xs text-ink-500 hover:bg-parchment-200">
            {s}
          </button>
        ))}
      </div>
      {loading && <p className="mt-3 text-sm text-ink-400">{language === "ar" ? "جارٍ البحث..." : "Looking it up..."}</p>}
      {answer && <p className="mt-3 rounded-md bg-parchment-100 p-3 text-sm text-ink-700">{answer}</p>}
    </div>
  );
}
