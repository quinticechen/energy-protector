import type { WatchCategory } from "@shared/watchHistory.ts";

/** Stack order (bottom to top) and legend order. */
export const WATCH_CATEGORIES: WatchCategory[] = ["whitelist", "ai", "other"];

/** Blue and orange are a colour-blind-safe pair; gray recedes as "everything else". */
export const CATEGORY_COLORS: Record<WatchCategory, string> = {
  whitelist: "bg-[#257de0]",
  ai: "bg-[#f47230]",
  other: "bg-[#a3a29c]",
};

/** Days and hours are counted in the parents' time zone, wherever the admin is. */
export const FAMILY_TIME_ZONE = "Asia/Taipei";

/** Formats a YYYY-MM-DD calendar date without shifting it to the browser's time zone. */
export function formatCalendarDate(date: string, language: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(language, { ...options, timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
}

export function percent(part: number, total: number): number {
  return total === 0 ? 0 : Math.round((part / total) * 100);
}
