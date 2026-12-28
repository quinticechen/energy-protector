// The public documents. Their text is in `legal.*` (src/i18n/locales); keep it true to what the app does.

/** Change when the terms or the manager's part of the privacy policy change, so that managers are asked again. */
export const TERMS_VERSION = "2026-12-28";

export const LEGAL_DOCUMENTS = {
  privacy: ["operator", "api", "stored", "managers", "use", "seen", "processors", "ai", "kept", "rights", "children", "contact"],
  terms: ["service", "account", "viewer", "automation", "ai", "rules", "stop", "liability", "changes", "contact"],
  refunds: ["free", "charges", "contact"],
  cookies: ["essential", "optional", "none", "change"],
} as const;

export type LegalDocument = keyof typeof LEGAL_DOCUMENTS;
export const LEGAL_PATHS = Object.keys(LEGAL_DOCUMENTS) as LegalDocument[];

/** Who runs this site. The law wants a name and a private way to reach them; until set, the pages point to GitHub. */
export const OPERATOR: { name: string; email: string; address?: string } | null = {
  name: "QWiz AI",
  email: "quinticechen@gmail.com",
};
