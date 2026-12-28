import { useTranslation } from "react-i18next";
import { Settings2 } from "lucide-react";
import { IconButton } from "@/components/IconButton";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { LegalFooter } from "@/components/LegalFooter";
import { LegalText } from "@/components/LegalText";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { setCookieChoice, useCookieChoice } from "@/lib/cookieChoice";
import { TERMS_VERSION, type LegalDocument } from "@/lib/legal";

/** Open to everyone, without signing in. */
export function LegalPage({ document }: { document: LegalDocument }) {
  const { t } = useTranslation();
  const choice = useCookieChoice();
  return (
    <div className="flex min-h-screen flex-col items-center bg-muted/40 p-4">
      <main className="w-full max-w-xl flex-1">
        <Card>
          <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
            <div className="space-y-1.5">
              <CardTitle as="h1">{t(`legal.${document}.title`)}</CardTitle>
              <CardDescription>{t("legal.updated", { date: TERMS_VERSION })}</CardDescription>
            </div>
            <LanguageSwitcher />
          </CardHeader>
          <CardContent className="space-y-4">
            <LegalText document={document} heading="h2" />
            {document === "cookies" && choice && (
              <div className="flex items-center gap-2 rounded-md border px-3 py-2">
                <span className="flex-1">{t(`cookieBanner.chosen.${choice}`)}</span>
                <IconButton icon={Settings2} label={t("cookieBanner.change")} variant="outline" onClick={() => setCookieChoice(null)} />
              </div>
            )}
          </CardContent>
        </Card>
      </main>
      <LegalFooter />
    </div>
  );
}
