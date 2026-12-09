import { FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import { ErrorText } from "../../components/ui/ErrorText";
import { Spinner } from "../../components/ui/Spinner";

export default function LoginPage() {
  const { login, verifyTwoFactor } = useAuth();
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [tempToken, setTempToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function go(user: { isAdmin?: boolean; accountType: string }) {
    navigate(user.isAdmin ? "/admin" : user.accountType === "BROKER" ? "/broker" : "/app");
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const result = await login(email, password);
      if (result.twoFactorRequired && result.tempToken) {
        setTempToken(result.tempToken);
      } else if (result.user) {
        go(result.user);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function handleVerify(e: FormEvent) {
    e.preventDefault();
    if (!tempToken) return;
    setError(null);
    setLoading(true);
    try {
      const user = await verifyTwoFactor(tempToken, code.trim());
      go(user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-parchment-100 px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <p className="font-display text-3xl font-bold text-ink-800">{t("قِسمة")}</p>
          <p className="mt-1 text-sm text-ink-400">{t("سجل مشترك وشفاف لعقارك")}</p>
        </div>

        {tempToken ? (
          <form onSubmit={handleVerify} className="card space-y-4 p-6">
            <h1 className="font-display text-lg font-semibold text-ink-800">
              {language === "ar" ? "التحقق بخطوتين" : "Two-factor check"}
            </h1>
            <p className="text-sm text-ink-500">
              {language === "ar"
                ? "أدخل الرمز المكوّن من 6 أرقام من تطبيق المصادقة."
                : "Enter the 6-digit code from your authenticator app."}
            </p>
            <ErrorText message={error} />
            <div>
              <label className="label">{language === "ar" ? "رمز التحقق" : "Verification code"}</label>
              <input
                className="input text-center font-mono text-lg tracking-[0.4em]"
                inputMode="numeric"
                maxLength={6}
                required
                autoFocus
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              />
            </div>
            <button className="btn-brass w-full" disabled={loading}>
              {loading && <Spinner className="h-4 w-4 border-white/40 border-t-white" />}
              {language === "ar" ? "تأكيد" : "Confirm"}
            </button>
            <button
              type="button"
              className="w-full text-center text-sm text-ink-400 hover:text-brass-600"
              onClick={() => {
                setTempToken(null);
                setCode("");
                setError(null);
              }}
            >
              {language === "ar" ? "العودة لتسجيل الدخول" : "Back to sign in"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleSubmit} className="card space-y-4 p-6">
            <h1 className="font-display text-lg font-semibold text-ink-800">{t("تسجيل الدخول")}</h1>
            <ErrorText message={error} />
            <div>
              <label className="label">{t("البريد الإلكتروني")}</label>
              <input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div>
              <label className="label">{t("كلمة المرور")}</label>
              <input
                className="input"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <button className="btn-brass w-full" disabled={loading}>
              {loading && <Spinner className="h-4 w-4 border-white/40 border-t-white" />}
              {t("دخول")}
            </button>
            <div className="flex items-center justify-between text-sm">
              <Link to="/forgot-password" className="text-ink-400 hover:text-brass-600">
                {language === "ar" ? "نسيت كلمة المرور؟" : "Forgot password?"}
              </Link>
            </div>
            <p className="text-center text-sm text-ink-400">
              {t("ليس لديك حساب؟")}{" "}
              <Link to="/register" className="font-medium text-brass-600 hover:underline">
                {t("إنشاء حساب")}
              </Link>
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
