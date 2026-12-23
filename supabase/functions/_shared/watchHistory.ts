// Parses a Google Takeout YouTube watch history (JSON) and summarizes it against the whitelist.
// Takeout has no watch duration, so every figure counts videos opened, not minutes watched.

export interface WatchEntry {
  videoId: string;
  title: string;
  /** Null when Takeout has no channel, e.g. for removed or private videos. */
  channelId: string | null;
  channelName: string | null;
  /** ISO time the video was opened. */
  watchedAt: string;
}

export type TakeoutError = "zip" | "html" | "invalid" | "no_videos";

export type TakeoutResult = { ok: true; entries: WatchEntry[]; adsSkipped: number } | { ok: false; error: TakeoutError };

export type WatchCategory = "whitelist" | "ai" | "other";

export type CategoryCounts = Record<WatchCategory, number>;

export interface WatchRules {
  /** Enabled whitelist channels. */
  whitelistChannels: ReadonlySet<string>;
  /** Episodes of enabled drama series, whose channel may not be whitelisted. */
  whitelistVideos: ReadonlySet<string>;
  /** Channels the admin marked as AI-generated. */
  aiChannels: ReadonlySet<string>;
}

export interface ChannelStats {
  channelId: string;
  name: string;
  count: number;
  /** By channel: a channel is "whitelist" only if the channel itself is whitelisted. */
  category: WatchCategory;
  lastWatchedAt: string;
  /** Most recent distinct titles. */
  sampleTitles: string[];
}

export type BucketUnit = "day" | "week" | "month";

export interface TrendBucket {
  /** First date of the bucket, YYYY-MM-DD. */
  start: string;
  counts: CategoryCounts;
}

export interface WatchSummary {
  /** First and last date covered, YYYY-MM-DD; null when there is nothing. */
  from: string | null;
  to: string | null;
  counts: CategoryCounts;
  total: number;
  unknownChannel: number;
  activeDays: number;
  /** Days with at least one whitelist video. */
  whitelistDays: number;
  unit: BucketUnit;
  trend: TrendBucket[];
  /** Videos opened per hour of day, index 0–23. */
  hours: number[];
  channels: ChannelStats[];
}

const VIDEO_ID = /^[\w-]{11}$/;
const CHANNEL_PATH = /\/channel\/(UC[\w-]{22})/;
const AD_DETAIL = "From Google Ads";
const MAX_SAMPLE_TITLES = 3;
const MAX_DAY_BUCKETS = 31;
const MAX_WEEK_BUCKETS = 27;
const DAY_MS = 86_400_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function videoIdOf(url: unknown): string | null {
  if (typeof url !== "string") return null;
  try {
    const parsed = new URL(url);
    if (!/(^|\.)youtube\.com$/.test(parsed.hostname) || parsed.pathname !== "/watch") return null;
    const id = parsed.searchParams.get("v");
    return id && VIDEO_ID.test(id) ? id : null;
  } catch {
    return null;
  }
}

/** Removes the localized "Watched …" wrapper around the video title. */
export function cleanTitle(title: string): string {
  const text = title.replace(/^Watched\s+/, "").replace(/^(?:已觀看|觀看了)[\s:：]*/, "").trim();
  const wasWrapped = text !== title.trim();
  return wasWrapped && text.startsWith("「") && text.endsWith("」") ? text.slice(1, -1) : text;
}

function toEntry(item: Record<string, unknown>): WatchEntry | null {
  const videoId = videoIdOf(item.titleUrl);
  if (!videoId || typeof item.time !== "string" || Number.isNaN(Date.parse(item.time))) return null;
  const channel = Array.isArray(item.subtitles) ? item.subtitles.find(isRecord) : undefined;
  return {
    videoId,
    title: typeof item.title === "string" ? cleanTitle(item.title) : videoId,
    channelId: typeof channel?.url === "string" ? (CHANNEL_PATH.exec(channel.url)?.[1] ?? null) : null,
    channelName: typeof channel?.name === "string" ? channel.name : null,
    watchedAt: new Date(item.time).toISOString(),
  };
}

export function parseTakeout(text: string): TakeoutResult {
  const body = text.replace(/^\uFEFF/, "").trimStart();
  if (body.startsWith("PK")) return { ok: false, error: "zip" };
  if (body.startsWith("<")) return { ok: false, error: "html" };
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return { ok: false, error: "invalid" };
  }
  if (!Array.isArray(data)) return { ok: false, error: "invalid" };

  const entries: WatchEntry[] = [];
  let adsSkipped = 0;
  for (const item of data) {
    if (!isRecord(item)) continue;
    const entry = toEntry(item);
    if (!entry) continue;
    if (Array.isArray(item.details) && item.details.some((detail) => isRecord(detail) && detail.name === AD_DETAIL)) {
      adsSkipped += 1;
      continue;
    }
    entries.push(entry);
  }
  return entries.length > 0 ? { ok: true, entries: mergeEntries([], entries), adsSkipped } : { ok: false, error: "no_videos" };
}

/** Joins two exports without duplicates, newest first. Keeps entries since deleted on YouTube. */
export function mergeEntries(current: WatchEntry[], incoming: WatchEntry[]): WatchEntry[] {
  const byKey = new Map<string, WatchEntry>();
  for (const entry of [...current, ...incoming]) byKey.set(`${entry.watchedAt}|${entry.videoId}`, entry);
  return [...byKey.values()].sort((a, b) => b.watchedAt.localeCompare(a.watchedAt));
}

export function categorize(entry: WatchEntry, rules: WatchRules): WatchCategory {
  if (rules.whitelistVideos.has(entry.videoId)) return "whitelist";
  if (!entry.channelId) return "other";
  if (rules.whitelistChannels.has(entry.channelId)) return "whitelist";
  return rules.aiChannels.has(entry.channelId) ? "ai" : "other";
}

const emptyCounts = (): CategoryCounts => ({ whitelist: 0, ai: 0, other: 0 });

const addDays = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

function bucketStart(date: string, unit: BucketUnit): string {
  if (unit === "day") return date;
  if (unit === "month") return `${date.slice(0, 7)}-01`;
  const weekday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
  return addDays(date, -weekday);
}

function nextBucket(start: string, unit: BucketUnit): string {
  if (unit === "day") return addDays(start, 1);
  if (unit === "week") return addDays(start, 7);
  return bucketStart(addDays(start, 31), "month");
}

/**
 * Summarizes the last `days` days, counted back from the newest entry (an export is a
 * snapshot, so counting from today would leave older files empty). null = everything.
 */
export function summarizeHistory(
  entries: WatchEntry[],
  rules: WatchRules,
  options: { days: number | null; timeZone: string },
): WatchSummary {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone: options.timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  });
  const local = entries.map((entry) => {
    const parts: Record<string, string> = {};
    for (const { type, value } of format.formatToParts(new Date(entry.watchedAt))) parts[type] = value;
    return { entry, date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
  });

  const hours = new Array<number>(24).fill(0);
  const counts = emptyCounts();
  if (local.length === 0) {
    return { from: null, to: null, counts, total: 0, unknownChannel: 0, activeDays: 0, whitelistDays: 0, unit: "day", trend: [], hours, channels: [] };
  }

  let first = local[0].date;
  let to = local[0].date;
  for (const { date } of local) {
    if (date < first) first = date;
    if (date > to) to = date;
  }
  const from = options.days === null ? first : addDays(to, 1 - options.days);
  const span = daysBetween(from, to) + 1;
  const unit: BucketUnit = span <= MAX_DAY_BUCKETS ? "day" : span <= MAX_WEEK_BUCKETS * 7 ? "week" : "month";

  const buckets = new Map<string, CategoryCounts>();
  for (let start = bucketStart(from, unit); start <= to; start = nextBucket(start, unit)) buckets.set(start, emptyCounts());

  const activeDays = new Set<string>();
  const whitelistDays = new Set<string>();
  const channels = new Map<string, ChannelStats>();
  let total = 0;
  let unknownChannel = 0;

  for (const { entry, date, hour } of local) {
    if (date < from) continue;
    const category = categorize(entry, rules);
    total += 1;
    counts[category] += 1;
    hours[hour] += 1;
    activeDays.add(date);
    if (category === "whitelist") whitelistDays.add(date);
    buckets.get(bucketStart(date, unit))![category] += 1;

    if (!entry.channelId) {
      unknownChannel += 1;
      continue;
    }
    const stats = channels.get(entry.channelId) ?? {
      channelId: entry.channelId,
      name: entry.channelName ?? entry.channelId,
      count: 0,
      category: rules.whitelistChannels.has(entry.channelId) ? "whitelist" : rules.aiChannels.has(entry.channelId) ? "ai" : "other",
      lastWatchedAt: entry.watchedAt,
      sampleTitles: [],
    };
    stats.count += 1;
    if (entry.watchedAt > stats.lastWatchedAt) stats.lastWatchedAt = entry.watchedAt;
    if (stats.sampleTitles.length < MAX_SAMPLE_TITLES && !stats.sampleTitles.includes(entry.title)) stats.sampleTitles.push(entry.title);
    channels.set(entry.channelId, stats);
  }

  return {
    from,
    to,
    counts,
    total,
    unknownChannel,
    activeDays: activeDays.size,
    whitelistDays: whitelistDays.size,
    unit,
    trend: [...buckets].map(([start, bucket]) => ({ start, counts: bucket })),
    hours,
    channels: [...channels.values()].sort((a, b) => b.count - a.count || b.lastWatchedAt.localeCompare(a.lastWatchedAt)),
  };
}
