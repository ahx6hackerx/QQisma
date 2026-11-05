import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Trash2 } from "lucide-react";
import { propertiesApi } from "../api/client";
import { Modal } from "./ui/Modal";
import { Spinner } from "./ui/Spinner";
import { ErrorText } from "./ui/ErrorText";
import { useLanguage } from "../context/LanguageContext";

// "Danger zone" shown to property owners. Deleting is a soft delete: the
// property disappears for every partner, but nothing is erased and any owner
// can restore it from the properties page for 30 days.
export default function DeletePropertyCard({ propertyId, propertyName }: { propertyId: string; propertyName: string }) {
  const { language } = useLanguage();
  const ar = language === "ar";
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function close() {
    setOpen(false);
    setTyped("");
    setReason("");
    setError(null);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await propertiesApi.remove(propertyId, { confirmName: typed.trim(), reason: reason.trim() || undefined });
      navigate("/app/properties");
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const matches = typed.trim() === propertyName.trim();

  return (
    <>
      <div className="card border-clay-200 p-5">
        <h2 className="font-display text-base font-semibold text-clay-600">{ar ? "منطقة الخطر" : "Danger zone"}</h2>
        <p className="mb-4 mt-1 text-sm text-ink-500">
          {ar
            ? "حذف العقار يخفيه عن جميع الشركاء. تبقى كل السجلات محفوظة، ويمكن لأي مالك استرجاعه خلال 30 يوماً."
            : "Deleting hides the property from all partners. All records are kept, and any owner can restore it within 30 days."}
        </p>
        <button className="btn-danger" onClick={() => setOpen(true)}>
          <Trash2 className="h-4 w-4" />
          {ar ? "حذف العقار" : "Delete property"}
        </button>
      </div>

      <Modal open={open} onClose={close} title={ar ? "حذف العقار" : "Delete property"}>
        <form onSubmit={submit} className="space-y-4">
          <ul className="list-disc space-y-1 ps-5 text-sm text-ink-500">
            <li>{ar ? "سيختفي العقار من حسابات كل الشركاء، وسيصلهم إشعار بذلك." : "The property disappears for every partner, and they are notified."}</li>
            <li>{ar ? "روابط تأكيد الإثباتات وبوابة المستأجرين ستتوقف عن العمل." : "Confirmation links and tenant portals stop working."}</li>
            <li>{ar ? "لا يُمسح أي سجل، ويمكن لأي مالك استرجاعه خلال 30 يوماً من صفحة العقارات." : "Nothing is erased; any owner can restore it within 30 days from the properties page."}</li>
          </ul>
          <ErrorText message={error} />
          <div>
            <label className="label">{ar ? "سبب الحذف (اختياري، يراه الشركاء)" : "Reason (optional, visible to partners)"}</label>
            <textarea className="input" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <div>
            <label className="label">
              {ar ? "للتأكيد اكتب اسم العقار:" : "To confirm, type the property name:"} <strong>{propertyName}</strong>
            </label>
            <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} required />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={close}>
              {ar ? "إلغاء" : "Cancel"}
            </button>
            <button className="btn-danger" disabled={!matches || busy}>
              {busy && <Spinner className="h-4 w-4 border-white/40 border-t-white" />}
              {ar ? "حذف العقار" : "Delete property"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
