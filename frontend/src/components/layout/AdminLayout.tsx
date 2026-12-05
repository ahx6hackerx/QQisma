import { LayoutDashboard, Users, Megaphone, ShieldAlert, ScrollText, Home } from "lucide-react";
import Shell from "./Shell";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";

export default function AdminLayout() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const appHome = user?.accountType === "BROKER" ? "/broker" : "/app";
  return (
    <Shell
      brandTagline={t("QISMA — لوحة الأدمن")}
      homePath="/admin"
      profilePath="/admin/profile"
      navItems={[
        { to: "/admin", end: true, icon: <LayoutDashboard className="h-4 w-4" />, label: t("نظرة عامة") },
        { to: "/admin/users", icon: <Users className="h-4 w-4" />, label: t("الحسابات") },
        { to: "/admin/announcements", icon: <Megaphone className="h-4 w-4" />, label: t("التعاميم") },
        { to: "/admin/security", icon: <ShieldAlert className="h-4 w-4" />, label: t("الأمان والمنصة") },
        { to: "/admin/audit", icon: <ScrollText className="h-4 w-4" />, label: t("سجل العمليات") },
        { to: appHome, icon: <Home className="h-4 w-4" />, label: t("العودة للتطبيق") },
      ]}
    />
  );
}
