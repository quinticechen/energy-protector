import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { setCookieChoice, useCookieChoice } from "@/lib/cookieChoice";

/** Asks once. Refusing is as easy as agreeing, and nothing optional loads before an answer. */
export function CookieBanner() {
  const { t } = useTranslation();
  if (useCookieChoice()) return null;
  return (
    <section aria-label={t("cookieBanner.title")} className="sticky bottom-0 z-20 border-t bg-background p-4 shadow-lg">
      <div className="container flex flex-col gap-3 px-0 sm:flex-row sm:items-center">
        <p className="flex-1 text-sm">
          {t("cookieBanner.body")}{" "}
          <Link to="/cookies" className="underline">
            {t("legal.cookies.title")}
          </Link>
        </p>
        {/* Labelled, not icons: a consent must be clear. Same look, so neither is pushed. */}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" onClick={() => setCookieChoice("essential")}>
            {t("cookieBanner.essential")}
          </Button>
          <Button variant="outline" onClick={() => setCookieChoice("all")}>
            {t("cookieBanner.all")}
          </Button>
        </div>
      </div>
    </section>
  );
}
