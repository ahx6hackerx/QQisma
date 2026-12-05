import { LayoutDashboard, Building2, Users, ShieldCheck } from "lucide-react";
import Shell from "./Shell";
import { useLanguage } from "../../context/LanguageContext";
import { useAuth } from "../../context/AuthContext";

export default function BrokerLayout() {
  const { t } = useLanguage();
  const { user } = useAuth();
  return (
    <Shell
      brandTagline={t("QISMA — منصة الوسطاء العقاريين")}
      homePath="/broker"
      profilePath="/broker/profile"
      navItems={[
        { to: "/broker", end: true, icon: <LayoutDashboard className="h-4 w-4" />, label: t("لوحة التحكم") },
        { to: "/broker/listings", icon: <Building2 className="h-4 w-4" />, label: t("الإعلانات العقارية") },
        { to: "/broker/leads", icon: <Users className="h-4 w-4" />, label: t("العملاء المحتملون") },
        ...(user?.isAdmin ? [{ to: "/admin", icon: <ShieldCheck className="h-4 w-4" />, label: t("لوحة الأدمن") }] : []),
      ]}
    />
  );
}
