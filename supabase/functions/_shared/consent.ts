// What someone agreed to on the page before linking their YouTube account.

/** Change this with the meaning of the text in `consent.*`, `legal.privacy.*` or `legal.terms.*` (src/i18n/locales). */
export const CONSENT_VERSION = "2026-12-28.3";

/** The optional permissions; the page itself requires agreeing to the privacy policy
 * and the terms, and being an adult or having a guardian's agreement. */
export interface Consent {
  version: string;
  dislike: boolean;
  unsubscribe: boolean;
  /** "Don't recommend channel", done by the Chrome extension. */
  hide: boolean;
}

/** Null unless it is a complete consent to the current text. */
export function parseConsent(value: unknown): Consent | null {
  const consent = value as Partial<Consent> | null | undefined;
  if (consent?.version !== CONSENT_VERSION) return null;
  const { version, dislike, unsubscribe, hide } = consent;
  if (typeof dislike !== "boolean" || typeof unsubscribe !== "boolean" || typeof hide !== "boolean") return null;
  return { version, dislike, unsubscribe, hide };
}

/** A consent with how it was given, as stored. */
export interface ConsentRecord extends Consent {
  givenThrough: "invite" | "owner";
  requestedBy: string;
}
