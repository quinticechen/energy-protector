import { useTranslation } from "react-i18next";

const SECTIONS = ["stored", "seen", "ai", "kept", "contact"] as const;
const LINKS = [
  { key: "google", url: "https://policies.google.com/privacy" },
  { key: "youtube", url: "https://www.youtube.com/t/terms" },
  { key: "revoke", url: "https://myaccount.google.com/permissions" },
  { key: "issues", url: "https://github.com/quinticechen/energy-protector/issues" },
] as const;

/** What is stored about a viewer. Change CONSENT_VERSION when the meaning changes. */
export function PrivacyNotice() {
  const { t } = useTranslation();
  return (
    <div className="space-y-3">
      <p>{t("privacy.api")}</p>
      {SECTIONS.map((key) => (
        <div key={key}>
          <h3 className="font-medium">{t(`privacy.${key}Title`)}</h3>
          <p className="text-muted-foreground">{t(`privacy.${key}`)}</p>
        </div>
      ))}
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {LINKS.map(({ key, url }) => (
          <li key={key}>
            <a href={url} target="_blank" rel="noreferrer" className="underline">
              {t(`privacy.links.${key}`)}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
