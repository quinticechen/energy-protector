import { useTranslation } from "react-i18next";
import { LEGAL_DOCUMENTS, OPERATOR, type LegalDocument } from "@/lib/legal";

const ISSUES_URL = "https://github.com/quinticechen/energy-protector/issues";
const LINKS: Record<LegalDocument, { key: string; url: string }[]> = {
  privacy: [
    { key: "google", url: "https://policies.google.com/privacy" },
    { key: "youtube", url: "https://www.youtube.com/t/terms" },
    { key: "revoke", url: "https://myaccount.google.com/permissions" },
  ],
  terms: [
    { key: "youtube", url: "https://www.youtube.com/t/terms" },
    { key: "licenses", url: "/licenses.txt" },
  ],
  refunds: [],
  cookies: [{ key: "google", url: "https://policies.google.com/privacy" }],
};

/** One document. Change CONSENT_VERSION when the meaning of the privacy policy or the terms changes. */
export function LegalText({ document, heading: Heading }: { document: LegalDocument; heading: "h2" | "h3" }) {
  const { t } = useTranslation();
  const contact = OPERATOR ? { key: "email", url: `mailto:${OPERATOR.email}` } : { key: "issues", url: ISSUES_URL };
  const operator = OPERATOR ? t("legal.operator", { name: OPERATOR.name, email: OPERATOR.email }) : t("legal.operatorUnset");
  return (
    <div className="space-y-3">
      {LEGAL_DOCUMENTS[document].map((section) => (
        <div key={section}>
          <Heading className="font-medium">{t(`legal.${document}.${section}Title`)}</Heading>
          <p className="text-muted-foreground">
            {t(`legal.${document}.${section}`, { operator, contact: t(OPERATOR ? "legal.contactEmail" : "legal.contactIssues", { email: OPERATOR?.email }) })}
          </p>
        </div>
      ))}
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {[...LINKS[document], contact].map(({ key, url }) => (
          <li key={key}>
            <a href={url} target="_blank" rel="noreferrer" className="underline">
              {t(`legal.links.${key}`)}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
