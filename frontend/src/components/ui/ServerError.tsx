import { RefreshCw, WifiOff } from "lucide-react";
import { useLanguage } from "../../context/LanguageContext";

/**
 * Shown when the app cannot reach the API (offline, 429, 5xx). Keeping the
 * session and offering a retry beats silently signing the person out.
 */
export function ServerError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useLanguage();
  return (
    <div className="flex min-h-[70vh] items-center justify-center px-4">
      <div className="card w-full max-w-md p-6 text-center">
        <WifiOff className="mx-auto h-8 w-8 text-ink-300" />
        <h1 className="mt-3 font-display text-lg font-semibold text-ink-800">{t("تعذّر الوصول إلى الخادم")}</h1>
        <p className="mt-2 text-sm text-ink-500">{message}</p>
        <button onClick={onRetry} className="btn-brass mt-5 w-full sm:w-auto">
          <RefreshCw className="h-4 w-4" />
          {t("إعادة المحاولة")}
        </button>
      </div>
    </div>
  );
}
