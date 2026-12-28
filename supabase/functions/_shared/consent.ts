// What someone agreed to on the page before linking their YouTube account.

/** Change this with the meaning of the text in `consent.*` or `privacy.*` (src/i18n/locales). */
export const CONSENT_VERSION = "2026-12-28";

/** The optional permissions; the page itself requires agreeing to the privacy notice. */
export interface Consent {
  version: string;
  dislike: boolean;
  unsubscribe: boolean;
}

/** Null unless it is a complete consent to the current text. */
export function parseConsent(value: unknown): Consent | null {
  const consent = value as Partial<Consent> | null | undefined;
  if (consent?.version !== CONSENT_VERSION || typeof consent.dislike !== "boolean" || typeof consent.unsubscribe !== "boolean") return null;
  return { version: consent.version, dislike: consent.dislike, unsubscribe: consent.unsubscribe };
}

/** A consent with how it was given, as stored. */
export interface ConsentRecord extends Consent {
  givenThrough: "invite" | "owner";
  requestedBy: string;
}
