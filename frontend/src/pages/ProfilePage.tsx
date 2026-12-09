import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Camera } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useLanguage } from "../context/LanguageContext";
import { authApi } from "../api/client";
import { ErrorText } from "../components/ui/ErrorText";
import { Spinner } from "../components/ui/Spinner";
import { fileUrl } from "../lib/fileUrl";

export default function ProfilePage() {
  const { user, setUser, logout } = useAuth();
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const [fullName, setFullName] = useState(user?.fullName ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(user?.avatarUrl ? fileUrl(user.avatarUrl) : null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  function handleFileChange(file: File) {
    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(false);
    setLoading(true);
    try {
      const updated = await authApi.updateMe({ fullName, phone, avatar: avatarFile ?? undefined });
      setUser(updated);
      setSuccess(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-lg">
      <h1 className="mb-6 font-display text-2xl font-bold text-ink-800">
        {language === "ar" ? "الملف الشخصي" : "Profile"}
      </h1>

      <form onSubmit={handleSubmit} className="card space-y-5 p-6">
        <ErrorText message={error} />
        {success && (
          <p className="rounded-md bg-sage-50 px-3 py-2 text-sm text-sage-600">
            {language === "ar" ? "تم حفظ التعديلات بنجاح." : "Changes saved successfully."}
          </p>
        )}

        <div className="flex items-center gap-4">
          <div className="relative">
            {avatarPreview ? (
              <img src={avatarPreview} alt="" className="h-20 w-20 rounded-full object-cover" />
            ) : (
              <div className="flex h-20 w-20 items-center justify-center rounded-full bg-brass-500 font-display text-2xl font-bold text-ink-900">
                {fullName.charAt(0)}
              </div>
            )}
            <label className="absolute -bottom-1 -right-1 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-2 border-white bg-ink-800 text-parchment-50 hover:bg-ink-700">
              <Camera className="h-3.5 w-3.5" />
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => e.target.files?.[0] && handleFileChange(e.target.files[0])}
              />
            </label>
          </div>
          <div>
            <p className="text-sm font-medium text-ink-700">{language === "ar" ? "الصورة الشخصية" : "Profile photo"}</p>
            <p className="text-xs text-ink-400">{language === "ar" ? "اضغط على الأيقونة لتغييرها" : "Click the icon to change it"}</p>
          </div>
        </div>

        <div>
          <label className="label">{t("الاسم الكامل")}</label>
          <input className="input" required value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </div>
        <div>
          <label className="label">{t("رقم الهاتف (اختياري)")}</label>
          <input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </div>
        <div>
          <label className="label">{t("البريد الإلكتروني")}</label>
          <input className="input bg-parchment-100" value={user?.email ?? ""} disabled />
        </div>
        <div>
          <label className="label">{language === "ar" ? "نوع الحساب" : "Account type"}</label>
          <input
            className="input bg-parchment-100"
            disabled
            value={user?.accountType === "BROKER" ? (language === "ar" ? "وسيط عقاري" : "Real estate broker") : language === "ar" ? "مالك عقاري" : "Property owner"}
          />
        </div>

        <button className="btn-brass w-full" disabled={loading}>
          {loading && <Spinner className="h-4 w-4 border-white/40 border-t-white" />}
          {t("حفظ")}
        </button>
      </form>

      <TwoFactorCard />
      <DeleteAccountCard onDeleted={() => { logout(); navigate("/login"); }} />
    </div>
  );
}

// Optional second login factor. Setup shows the secret to type into any
// authenticator app; the factor only turns on after the first valid code.
function TwoFactorCard() {
  const { user, setUser } = useAuth();
  const { language } = useLanguage();
  const [enabled, setEnabled] = useState(Boolean(user?.twoFactorEnabled));
  const [secret, setSecret] = useState<string | null>(null);
  const [otpauth, setOtpauth] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function start() {
    setError(null);
    setBusy(true);
    try {
      const data = await authApi.twoFactor.setup();
      setSecret(data.secret);
      setOtpauth(data.otpauthUrl);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function enable() {
    setError(null);
    setBusy(true);
    try {
      await authApi.twoFactor.enable(code.trim());
      setEnabled(true);
      setSecret(null);
      setOtpauth(null);
      setCode("");
      if (user) setUser({ ...user, twoFactorEnabled: true });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setError(null);
    setBusy(true);
    try {
      await authApi.twoFactor.disable(password);
      setEnabled(false);
      setPassword("");
      if (user) setUser({ ...user, twoFactorEnabled: false });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card mt-6 space-y-4 p-6">
      <div>
        <h2 className="font-display text-lg font-semibold text-ink-800">
          {language === "ar" ? "التحقق بخطوتين" : "Two-factor login"}
        </h2>
        <p className="mt-1 text-sm text-ink-500">
          {language === "ar"
            ? "رمز إضافي من تطبيق المصادقة عند كل دخول. يزيد حماية سجل العائلة."
            : "An extra code from an authenticator app at every sign-in."}
        </p>
      </div>
      <ErrorText message={error} />
      <p className="text-sm font-medium text-ink-700">
        {enabled
          ? language === "ar"
            ? "مفعّل ✓"
            : "Enabled ✓"
          : language === "ar"
          ? "غير مفعّل"
          : "Not enabled"}
      </p>

      {!enabled && !secret && (
        <button type="button" className="btn-outline" disabled={busy} onClick={start}>
          {language === "ar" ? "بدء الإعداد" : "Start setup"}
        </button>
      )}

      {!enabled && secret && (
        <div className="space-y-3">
          <p className="text-sm text-ink-600">
            {language === "ar"
              ? "أضف هذا المفتاح إلى تطبيق المصادقة (Google Authenticator أو ما يعادله):"
              : "Add this key to your authenticator app:"}
          </p>
          <code className="block break-all rounded-md bg-parchment-100 px-3 py-2 font-mono text-sm">{secret}</code>
          {otpauth && (
            <a href={otpauth} className="block truncate text-xs text-brass-600 hover:underline">
              {otpauth}
            </a>
          )}
          <input
            className="input text-center font-mono tracking-[0.3em]"
            inputMode="numeric"
            maxLength={6}
            placeholder="000000"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          />
          <button type="button" className="btn-brass w-full" disabled={busy || code.length !== 6} onClick={enable}>
            {language === "ar" ? "تأكيد وتفعيل" : "Confirm and enable"}
          </button>
        </div>
      )}

      {enabled && (
        <div className="space-y-3">
          <input
            className="input"
            type="password"
            placeholder={language === "ar" ? "كلمة المرور لإلغاء التفعيل" : "Password to disable"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button type="button" className="btn-outline w-full" disabled={busy || !password} onClick={disable}>
            {language === "ar" ? "إلغاء التحقق بخطوتين" : "Disable two-factor login"}
          </button>
        </div>
      )}
    </div>
  );
}

function DeleteAccountCard({ onDeleted }: { onDeleted: () => void }) {
  const { language } = useLanguage();
  const ar = language === "ar";
  const [confirming, setConfirming] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function remove(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await authApi.deleteMe(password);
      onDeleted();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card mt-6 space-y-3 border-clay-200 p-6">
      <h2 className="font-display text-lg font-semibold text-clay-500">{ar ? "حذف الحساب" : "Delete account"}</h2>
      <p className="text-sm text-ink-500">
        {ar
          ? "حذف حسابك يعطّل الدخول ويُلغي كل الجلسات. تبقى سجلات العقارات المشتركة مع بقية الملاك."
          : "Deleting your account disables sign-in and ends every session. Shared property records stay with the other owners."}
      </p>
      <ErrorText message={error} />
      {!confirming ? (
        <button type="button" className="btn-outline text-sm" onClick={() => setConfirming(true)}>
          {ar ? "حذف حسابي" : "Delete my account"}
        </button>
      ) : (
        <form onSubmit={remove} className="space-y-2">
          <input
            className="input"
            type="password"
            required
            placeholder={ar ? "كلمة المرور للتأكيد" : "Password to confirm"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <div className="flex gap-2">
            <button className="btn-brass text-sm" disabled={busy}>
              {ar ? "تأكيد الحذف" : "Confirm delete"}
            </button>
            <button
              type="button"
              className="btn-outline text-sm"
              onClick={() => {
                setConfirming(false);
                setPassword("");
              }}
            >
              {ar ? "إلغاء" : "Cancel"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
