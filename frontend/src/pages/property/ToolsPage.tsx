import { FormEvent, useEffect, useState } from "react";
import { useOutletContext, useParams } from "react-router-dom";
import { Download, Link2, RefreshCw, ShieldCheck, Wallet } from "lucide-react";
import { growthApi } from "../../api/client";
import { ErrorText } from "../../components/ui/ErrorText";
import { Spinner } from "../../components/ui/Spinner";
import { formatMoney } from "../../lib/format";
import { useLanguage } from "../../context/LanguageContext";
import type { PropertyContext } from "../../components/layout/PropertyLayout";
import { VendorQuotesCard } from "./VendorQuotesCard";

type Own = { userId: string; sharePercent: number; user?: { fullName: string } };
type RentDue = {
  tenantId: string;
  fullName: string;
  unitLabel: string;
  rentAmount: number;
  totalOutstanding: number;
  oldestDays: number;
  monthsOutstanding: { period: string; shortfall: number; dueDate: string }[];
};
type Rule = { id: string; type: string; category: string; amount: number; dayOfMonth: number; active: boolean; lastRunAt?: string | null };

export default function ToolsPage() {
  const { propertyId } = useParams<{ propertyId: string }>();
  const { myRole, ownership } = useOutletContext<PropertyContext>();
  const { language } = useLanguage();
  const ar = language === "ar";
  const canManage = ["OWNER", "MANAGER"].includes(myRole);
  const isOwner = myRole === "OWNER";
  const partners = (ownership as unknown as Own[]) ?? [];

  const [error, setError] = useState<string | null>(null);
  const [dues, setDues] = useState<{ tenants: RentDue[]; totalOutstanding: number } | null>(null);
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [quote, setQuote] = useState<{ userId: string; sharePercent: number; shareValue: number; pendingDistributions: number; suggestedPrice: number } | null>(null);
  const [buyoutUser, setBuyoutUser] = useState(partners[0]?.userId ?? "");
  const [statementLink, setStatementLink] = useState<string | null>(null);
  const [audit, setAudit] = useState<{ ok: boolean; count: number } | null>(null);
  const [busy, setBusy] = useState(false);

  function load() {
    if (!propertyId) return;
    growthApi.rentDues(propertyId).then(setDues).catch(() => setDues({ tenants: [], totalOutstanding: 0 }));
    growthApi.recurring.list(propertyId).then(setRules).catch(() => setRules([]));
  }
  useEffect(load, [propertyId]);

  async function withBusy(fn: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remind(tenantId: string) {
    if (!propertyId) return;
    await withBusy(async () => {
      const data = await growthApi.remindRent(propertyId, tenantId);
      if (data.link) window.open(data.link, "_blank");
    });
  }

  async function quoteFor(userId: string) {
    if (!propertyId) return;
    await withBusy(async () => setQuote(await growthApi.buyoutQuote(propertyId, { userId })));
  }

  async function proposeBuyout() {
    if (!propertyId || !quote) return;
    await withBusy(async () => {
      await growthApi.proposeBuyout(propertyId, { userId: quote.userId });
      setQuote(null);
      alert(ar ? "تم طرح قرار الاستحواذ للتصويت." : "Buyout decision created for voting.");
    });
  }

  async function makeStatement() {
    if (!propertyId) return;
    await withBusy(async () => {
      const data = await growthApi.publicStatement(propertyId);
      setStatementLink(`${window.location.origin}${data.path}`);
    });
  }

  async function exportJson() {
    if (!propertyId) return;
    await withBusy(async () => {
      const data = await growthApi.exportProperty(propertyId);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `qisma-export-${propertyId}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    });
  }

  async function verifyAudit() {
    if (!propertyId) return;
    await withBusy(async () => setAudit(await growthApi.verifyAudit(propertyId)));
  }

  async function runRecurring() {
    if (!propertyId) return;
    await withBusy(async () => {
      const result = await growthApi.recurring.run(propertyId);
      alert(ar ? `تم إنشاء ${result.created} قيد.` : `Created ${result.created} entries.`);
      load();
    });
  }

  return (
    <div className="space-y-6">
      <ErrorText message={error} />

      <section className="card p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-ink-800">
            <Wallet className="h-4 w-4" /> {ar ? "مستحقات الإيجار" : "Rent dues"}
          </h2>
          <p className="num text-sm font-semibold text-clay-500">{dues ? formatMoney(dues.totalOutstanding) : "—"}</p>
        </div>
        {!dues ? (
          <p className="text-sm text-ink-400">{ar ? "جارٍ التحميل…" : "Loading…"}</p>
        ) : dues.tenants.length === 0 ? (
          <p className="text-sm text-ink-400">
            {ar ? "لا توجد مستحقات مسجّلة. أضف مبلغ الإيجار لكل مستأجر من تبويب المستأجرين." : "No dues recorded. Set a rent amount per tenant first."}
          </p>
        ) : (
          <div className="space-y-2">
            {dues.tenants.map((t) => (
              <div key={t.tenantId} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-parchment-100 px-3 py-2">
                <div>
                  <p className="text-sm font-medium text-ink-700">{t.fullName} — {t.unitLabel}</p>
                  <p className="text-xs text-ink-400">
                    {t.monthsOutstanding.length} {ar ? "شهر متأخر" : "months overdue"}
                    {t.oldestDays > 0 ? ` · ${ar ? "أقدم" : "oldest"} ${t.oldestDays} ${ar ? "يوم" : "days"}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="num text-sm font-semibold text-ink-700">{formatMoney(t.totalOutstanding)}</span>
                  {canManage && (
                    <button className="btn-outline text-xs" disabled={busy} onClick={() => remind(t.tenantId)}>
                      {ar ? "تذكير واتساب" : "WhatsApp reminder"}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-ink-800">
            <RefreshCw className="h-4 w-4" /> {ar ? "القيود المتكررة" : "Recurring entries"}
          </h2>
          {canManage && (
            <button className="btn-brass text-xs" disabled={busy} onClick={runRecurring}>
              {ar ? "تشغيل لهذا الشهر" : "Run for this month"}
            </button>
          )}
        </div>
        {!rules ? (
          <p className="text-sm text-ink-400">{ar ? "جارٍ التحميل…" : "Loading…"}</p>
        ) : rules.length === 0 ? (
          <p className="text-sm text-ink-400">{ar ? "لا توجد قيود متكررة." : "No recurring entries."}</p>
        ) : (
          <div className="space-y-2">
            {rules.map((r) => (
              <div key={r.id} className="flex items-center justify-between rounded-md bg-parchment-100 px-3 py-2 text-sm">
                <span className="text-ink-700">{r.category} · {r.dayOfMonth}</span>
                <span className="num font-semibold text-ink-700">{formatMoney(r.amount)}</span>
              </div>
            ))}
          </div>
        )}
        {canManage && <RecurringForm propertyId={propertyId!} onDone={load} />}
      </section>

      <section className="card p-5">
        <h2 className="mb-3 flex items-center gap-2 font-display text-lg font-semibold text-ink-800">
          <ShieldCheck className="h-4 w-4" /> {ar ? "استحواذ على حصة (خروج شريك)" : "Share buyout"}
        </h2>
        <div className="flex flex-wrap items-end gap-2">
          <select className="input max-w-xs" value={buyoutUser} onChange={(e) => setBuyoutUser(e.target.value)}>
            <option value="">{ar ? "اختر شريكًا" : "Choose a partner"}</option>
            {partners.map((p) => (
              <option key={p.userId} value={p.userId}>{p.user?.fullName ?? p.userId} — {p.sharePercent}%</option>
            ))}
          </select>
          <button className="btn-outline text-sm" disabled={busy || !buyoutUser} onClick={() => quoteFor(buyoutUser)}>
            {ar ? "احسب القيمة" : "Value share"}
          </button>
        </div>
        {quote && (
          <div className="mt-3 rounded-md bg-parchment-100 p-3 text-sm text-ink-700">
            <p>{ar ? "الحصة" : "Share"}: <span className="num font-semibold">{quote.sharePercent}%</span></p>
            <p>{ar ? "قيمة الحصة" : "Share value"}: <span className="num font-semibold">{formatMoney(quote.shareValue)}</span></p>
            <p>{ar ? "مستحقات غير مدفوعة" : "Unpaid distributions"}: <span className="num font-semibold">{formatMoney(quote.pendingDistributions)}</span></p>
            <p>{ar ? "السعر المقترح" : "Suggested price"}: <span className="num font-bold">{formatMoney(quote.suggestedPrice)}</span></p>
            {isOwner && (
              <button className="btn-brass mt-3 text-sm" disabled={busy} onClick={proposeBuyout}>
                {ar ? "طرح قرار استحواذ" : "Propose buyout decision"}
              </button>
            )}
          </div>
        )}
      </section>

      <section className="card p-5">
        <h2 className="mb-3 flex items-center gap-2 font-display text-lg font-semibold text-ink-800">
          <Link2 className="h-4 w-4" /> {ar ? "كشف عام للبنك أو المحكمة" : "Public statement link"}
        </h2>
        <p className="mb-3 text-sm text-ink-500">
          {ar ? "رابط للقراءة فقط، بدون تسجيل دخول، يعرض الملكية والإقفالات الأخيرة." : "Read-only link, no login, showing ownership and recent closings."}
        </p>
        {isOwner ? (
          <button className="btn-outline text-sm" disabled={busy} onClick={makeStatement}>
            {ar ? "إنشاء الرابط" : "Create link"}
          </button>
        ) : (
          <p className="text-sm text-ink-400">{ar ? "المالك فقط يمكنه إنشاء الرابط." : "Only an owner can create the link."}</p>
        )}
        {statementLink && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <code className="max-w-full break-all rounded-md bg-parchment-100 px-2 py-1 text-xs">{statementLink}</code>
            <button className="btn-outline text-xs" onClick={() => navigator.clipboard?.writeText(statementLink)}>
              {ar ? "نسخ" : "Copy"}
            </button>
          </div>
        )}
      </section>

      <VendorQuotesCard propertyId={propertyId!} canManage={canManage} />

      <section className="card p-5">
        <h2 className="mb-3 flex items-center gap-2 font-display text-lg font-semibold text-ink-800">
          <Download className="h-4 w-4" /> {ar ? "تصدير البيانات" : "Data export"}
        </h2>
        <p className="mb-3 text-sm text-ink-500">
          {ar ? "نسخة كاملة من العقار بصيغة JSON — للاحتفاظ أو النقل." : "A complete JSON copy of this property — keep it or move it."}
        </p>
        {isOwner ? (
          <button className="btn-outline text-sm" disabled={busy} onClick={exportJson}>
            {ar ? "تنزيل JSON" : "Download JSON"}
          </button>
        ) : (
          <p className="text-sm text-ink-400">{ar ? "المالك فقط يمكنه التصدير." : "Only an owner can export."}</p>
        )}
      </section>

      <section className="card p-5">
        <h2 className="mb-3 flex items-center gap-2 font-display text-lg font-semibold text-ink-800">
          <ShieldCheck className="h-4 w-4" /> {ar ? "فحص سجل التدقيق" : "Audit trail check"}
        </h2>
        <p className="mb-3 text-sm text-ink-500">
          {ar ? "يتأكد أن سجل التعديلات لم يُعبث به. أي تعديل قديم يكسر السلسلة." : "Confirms the audit trail was not altered. Any old edit breaks the chain."}
        </p>
        {isOwner ? (
          <button className="btn-outline text-sm" disabled={busy} onClick={verifyAudit}>
            {busy ? <Spinner className="h-4 w-4" /> : null}
            {ar ? "فحص الآن" : "Check now"}
          </button>
        ) : null}
        {audit && (
          <p className={`mt-3 text-sm font-medium ${audit.ok ? "text-sage-600" : "text-clay-500"}`}>
            {audit.ok
              ? ar ? `سليم ✓ (${audit.count} قيدًا)` : `Intact ✓ (${audit.count} entries)`
              : ar ? "السلسلة مكسورة — راجع سجل التدقيق." : "Chain broken — review the audit log."}
          </p>
        )}
      </section>
    </div>
  );
}

function RecurringForm({ propertyId, onDone }: { propertyId: string; onDone: () => void }) {
  const { language } = useLanguage();
  const ar = language === "ar";
  const [type, setType] = useState("EXPENSE");
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState("");
  const [day, setDay] = useState("1");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await growthApi.recurring.create(propertyId, {
        type,
        category,
        amount: Number(amount),
        dayOfMonth: Number(day),
      });
      setCategory("");
      setAmount("");
      onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <form onSubmit={submit} className="mt-4 grid gap-2 border-t border-ink-100 pt-4 sm:grid-cols-2">
      <ErrorText message={error} />
      <select className="input" value={type} onChange={(e) => setType(e.target.value)}>
        <option value="EXPENSE">{ar ? "مصروف" : "Expense"}</option>
        <option value="INCOME">{ar ? "إيراد" : "Income"}</option>
      </select>
      <input className="input" required placeholder={ar ? "التصنيف (مثال: إيجار)" : "Category"} value={category} onChange={(e) => setCategory(e.target.value)} />
      <input className="input" required type="number" placeholder={ar ? "المبلغ" : "Amount"} value={amount} onChange={(e) => setAmount(e.target.value)} />
      <input className="input" required type="number" min={1} max={28} placeholder={ar ? "يوم الشهر" : "Day of month"} value={day} onChange={(e) => setDay(e.target.value)} />
      <button className="btn-brass text-sm sm:col-span-2">{ar ? "إضافة قاعدة" : "Add rule"}</button>
    </form>
  );
}
