import { FormEvent, useEffect, useState } from "react";
import { Wrench } from "lucide-react";
import { maintenanceApi, quotesApi } from "../../api/client";
import { ErrorText } from "../../components/ui/ErrorText";
import { formatMoney } from "../../lib/format";
import { useLanguage } from "../../context/LanguageContext";

type Request = { id: string; title: string; status: string; quoteAmount?: number | null };
type Quote = { id: string; vendorName: string; amount: number; status: string; note?: string | null };

export function VendorQuotesCard({ propertyId, canManage }: { propertyId: string; canManage: boolean }) {
  const { language } = useLanguage();
  const ar = language === "ar";
  const [requests, setRequests] = useState<Request[]>([]);
  const [requestId, setRequestId] = useState("");
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [vendorName, setVendorName] = useState("");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    maintenanceApi
      .list(propertyId)
      .then((rows: Request[]) => {
        setRequests(rows);
        setRequestId((prev) => prev || rows[0]?.id || "");
      })
      .catch(() => setRequests([]));
  }, [propertyId]);

  function loadQuotes(id: string) {
    if (!id) return setQuotes([]);
    quotesApi.list(propertyId, id).then(setQuotes).catch(() => setQuotes([]));
  }

  useEffect(() => {
    loadQuotes(requestId);
  }, [propertyId, requestId]);

  async function add(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await quotesApi.create(propertyId, requestId, { vendorName, amount: Number(amount) });
      setVendorName("");
      setAmount("");
      loadQuotes(requestId);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function accept(quoteId: string) {
    setError(null);
    setBusy(true);
    try {
      await quotesApi.accept(propertyId, requestId, quoteId);
      loadQuotes(requestId);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card p-5">
      <h2 className="mb-3 flex items-center gap-2 font-display text-lg font-semibold text-ink-800">
        <Wrench className="h-4 w-4" /> {ar ? "مقارنة عروض الصيانة" : "Vendor quote comparison"}
      </h2>
      <ErrorText message={error} />
      {requests.length === 0 ? (
        <p className="text-sm text-ink-400">{ar ? "لا توجد طلبات صيانة." : "No maintenance requests."}</p>
      ) : (
        <>
          <select className="input max-w-md" value={requestId} onChange={(e) => setRequestId(e.target.value)}>
            {requests.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title} — {r.status}
              </option>
            ))}
          </select>

          <div className="mt-3 space-y-2">
            {quotes.length === 0 ? (
              <p className="text-sm text-ink-400">{ar ? "لا توجد عروض لهذا الطلب بعد." : "No quotes for this request yet."}</p>
            ) : (
              quotes.map((q) => (
                <div key={q.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-parchment-100 px-3 py-2">
                  <div>
                    <p className="text-sm font-medium text-ink-700">{q.vendorName}</p>
                    {q.note && <p className="text-xs text-ink-400">{q.note}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="num text-sm font-semibold text-ink-700">{formatMoney(q.amount)}</span>
                    <span className={`text-xs ${q.status === "ACCEPTED" ? "text-sage-600" : q.status === "REJECTED" ? "text-clay-500" : "text-ink-400"}`}>
                      {q.status}
                    </span>
                    {canManage && q.status === "PENDING" && (
                      <button className="btn-brass text-xs" disabled={busy} onClick={() => accept(q.id)}>
                        {ar ? "اعتماد" : "Accept"}
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {canManage && (
            <form onSubmit={add} className="mt-4 grid gap-2 border-t border-ink-100 pt-4 sm:grid-cols-3">
              <input className="input" required placeholder={ar ? "اسم المزوّد" : "Vendor name"} value={vendorName} onChange={(e) => setVendorName(e.target.value)} />
              <input className="input" required type="number" placeholder={ar ? "المبلغ" : "Amount"} value={amount} onChange={(e) => setAmount(e.target.value)} />
              <button className="btn-outline text-sm" disabled={busy}>
                {ar ? "إضافة عرض" : "Add quote"}
              </button>
            </form>
          )}
        </>
      )}
    </section>
  );
}
