import { useSyncExternalStore } from "react";

/** "all" also allows YouTube's player inside this site; nothing else here needs consent. */
export type CookieChoice = "all" | "essential";

const STORAGE_KEY = "handpicked.cookies";
const listeners = new Set<() => void>();

function read(): CookieChoice | null {
  const saved = localStorage.getItem(STORAGE_KEY);
  return saved === "all" || saved === "essential" ? saved : null;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Null forgets the choice, so the question is shown again. */
export function setCookieChoice(choice: CookieChoice | null): void {
  if (choice) localStorage.setItem(STORAGE_KEY, choice);
  else localStorage.removeItem(STORAGE_KEY);
  listeners.forEach((listener) => listener());
}

export function useCookieChoice(): CookieChoice | null {
  return useSyncExternalStore(subscribe, read);
}
