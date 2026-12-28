import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { LEGAL_PATHS, OPERATOR } from "@/lib/legal";

export function LegalFooter() {
  const { t } = useTranslation();
  return (
    <footer className="space-y-1 px-4 py-6 text-center text-sm text-muted-foreground">
      <nav aria-label={t("legal.navigation")} className="flex flex-wrap justify-center gap-x-4 gap-y-1">
        {LEGAL_PATHS.map((document) => (
          <Link key={document} to={`/${document}`} className="underline">
            {t(`legal.${document}.title`)}
          </Link>
        ))}
      </nav>
      {OPERATOR && <p>{[OPERATOR.name, OPERATOR.address, OPERATOR.email].filter(Boolean).join(" · ")}</p>}
      <p>{t("legal.notAffiliated")}</p>
    </footer>
  );
}
