// Parses a Google Takeout YouTube watch history (HTML, the default, or JSON) and summarizes it against the whitelist.
// Takeout has no watch duration, so every figure counts videos opened, not minutes watched.

export interface WatchEntry {
  videoId: string;
  title: string;
  /** Null when Takeout has no channel, e.g. for removed or private videos. */
  channelId: string | null;
  channelName: string | null;
  /** ISO time the video was opened, in whole seconds (HTML exports have no milliseconds). */
  watchedAt: string;
}

export type TakeoutError = "zip" | "invalid" | "no_videos" | "unknown_dates";

export type TakeoutResult =
  /** `undated`: videos skipped because their date could not be read. */
  | { ok: true; entries: WatchEntry[]; adsSkipped: number; undated: number }
  | { ok: false; error: TakeoutError };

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

/** One activity record, before it is known to be a readable, non-ad video. */
interface RawRecord {
  url: unknown;
  title: string | null;
  channelUrl: string | null;
  channelName: string | null;
  time: number;
  isAd: boolean;
}

function fromJson(item: Record<string, unknown>): RawRecord {
  const channel = Array.isArray(item.subtitles) ? item.subtitles.find(isRecord) : undefined;
  return {
    url: item.titleUrl,
    title: typeof item.title === "string" ? cleanTitle(item.title) : null,
    channelUrl: typeof channel?.url === "string" ? channel.url : null,
    channelName: typeof channel?.name === "string" ? channel.name : null,
    time: typeof item.time === "string" ? Date.parse(item.time) : NaN,
    isAd: Array.isArray(item.details) && item.details.some((detail) => isRecord(detail) && detail.name === AD_DETAIL),
  };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", emsp: " " };

function decodeHtml(text: string): string {
  return text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (match, hex?: string, decimal?: string, name?: string) => {
    if (name) return ENTITIES[name] ?? match;
    const code = hex ? parseInt(hex, 16) : Number(decimal);
    return code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

/** Offsets in hours. CST means Taiwan time here, not US Central: this app serves families in Taiwan. */
const ZONE_OFFSETS: Record<string, number> = {
  UTC: 0, GMT: 0, WET: 0, BST: 1, WEST: 1, CET: 1, CEST: 2, EET: 2, EEST: 3,
  CST: 8, HKT: 8, SGT: 8, JST: 9, KST: 9,
  EST: -5, EDT: -4, CDT: -5, MST: -7, MDT: -6, PST: -8, PDT: -7,
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Reads the English and Chinese dates of an HTML export; NaN when the format or time zone is unknown. */
export function parseHtmlDate(text: string): number {
  const value = decodeHtml(text).replace(/[\s\u00a0\u202f]+/g, " ").trim();
  const clock = /(\d{1,2}):(\d{2}):(\d{2}) ?(AM|PM)? ?([A-Z]{3,4})?(?:([+-]\d{1,2})(?::?(\d{2}))?)?$/i.exec(value);
  if (!clock) return NaN;
  const before = value.slice(0, clock.index);

  let year: number, month: number, day: number;
  const numeric = /(\d{4})[年/-] ?(\d{1,2})[月/-] ?(\d{1,2})/.exec(before);
  const monthFirst = /([A-Za-z]{3})[a-z]* (\d{1,2}), (\d{4})/.exec(before);
  const dayFirst = /(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4})/.exec(before);
  if (numeric) [year, month, day] = [Number(numeric[1]), Number(numeric[2]), Number(numeric[3])];
  else if (monthFirst) [year, month, day] = [Number(monthFirst[3]), MONTHS.indexOf(monthFirst[1].toLowerCase()) + 1, Number(monthFirst[2])];
  else if (dayFirst) [year, month, day] = [Number(dayFirst[3]), MONTHS.indexOf(dayFirst[2].toLowerCase()) + 1, Number(dayFirst[1])];
  else return NaN;
  if (month < 1) return NaN;

  let hour = Number(clock[1]);
  const period = clock[4]?.toUpperCase() ?? /(上午|凌晨|清晨|早上|中午|下午|晚上) ?$/.exec(before)?.[1];
  if (period === "PM" || period === "下午" || period === "晚上") hour = (hour % 12) + 12;
  else if (period === "中午") hour = hour < 11 ? hour + 12 : hour;
  else if (period) hour %= 12;

  const zone = clock[5]?.toUpperCase();
  const sign = clock[6]?.startsWith("-") ? -1 : 1;
  const explicit = clock[6] ? Number(clock[6]) + (sign * Number(clock[7] ?? 0)) / 60 : null;
  const offset = explicit ?? (zone ? ZONE_OFFSETS[zone] : undefined);
  if (offset === undefined) return NaN;
  return Date.UTC(year, month - 1, day, hour, Number(clock[2]), Number(clock[3])) - offset * 3_600_000;
}

/** Each activity is one "outer-cell": links to the video and its channel, then the date. */
function fromHtml(html: string): RawRecord[] {
  const records: RawRecord[] = [];
  for (const cell of html.split('<div class="outer-cell').slice(1)) {
    const body = /mdl-typography--body-1">([\s\S]*?)<\/div>/.exec(cell)?.[1];
    if (!body) continue;
    const links = [...body.matchAll(/<a href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map((match) => ({
      url: decodeHtml(match[1]),
      text: decodeHtml(match[2]),
    }));
    if (links.length === 0) continue;
    const channel = links.slice(1).find((link) => CHANNEL_PATH.test(link.url));
    const lines = body.split(/<br\s*\/?>/).filter((line) => line.trim() !== "");
    records.push({
      url: links[0].url,
      title: links[0].text,
      channelUrl: channel?.url ?? null,
      channelName: channel?.text ?? null,
      time: parseHtmlDate(lines[lines.length - 1]),
      isAd: cell.includes(AD_DETAIL),
    });
  }
  return records;
}

export function parseTakeout(text: string): TakeoutResult {
  const body = text.replace(/^\uFEFF/, "").trimStart();
  if (body.startsWith("PK")) return { ok: false, error: "zip" };
  let records: RawRecord[];
  if (body.startsWith("<")) {
    records = fromHtml(body);
  } else {
    try {
      const data: unknown = JSON.parse(body);
      if (!Array.isArray(data)) return { ok: false, error: "invalid" };
      records = data.filter(isRecord).map(fromJson);
    } catch {
      return { ok: false, error: "invalid" };
    }
  }

  const entries: WatchEntry[] = [];
  let adsSkipped = 0;
  let undated = 0;
  for (const record of records) {
    const videoId = videoIdOf(record.url);
    if (!videoId) continue;
    if (record.isAd) {
      adsSkipped += 1;
    } else if (Number.isNaN(record.time)) {
      undated += 1;
    } else {
      entries.push({
        videoId,
        title: record.title ?? videoId,
        channelId: record.channelUrl ? (CHANNEL_PATH.exec(record.channelUrl)?.[1] ?? null) : null,
        channelName: record.channelName,
        watchedAt: new Date(Math.floor(record.time / 1000) * 1000).toISOString(),
      });
    }
  }
  if (entries.length === 0) return { ok: false, error: undated > 0 ? "unknown_dates" : "no_videos" };
  return { ok: true, entries: mergeEntries([], entries), adsSkipped, undated };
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

/** Returns a function giving a time's calendar date and hour in one time zone. */
function localClock(timeZone: string): (iso: string) => { date: string; hour: number } {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  });
  return (iso) => {
    const parts: Record<string, string> = {};
    for (const { type, value } of format.formatToParts(new Date(iso))) parts[type] = value;
    return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
  };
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
  const clock = localClock(options.timeZone);
  const local = entries.map((entry) => ({ entry, ...clock(entry.watchedAt) }));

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

export interface DailyPick {
  /** YYYY-MM-DD in the family's time zone. */
  pickedOn: string;
  videoId: string;
  /** Null when the video's source was deleted. */
  topicSlug: string | null;
}

export interface TopicStats {
  topicSlug: string | null;
  picks: number;
  watchedPicks: number;
  /** Views of the topic's whitelist channels, whether or not the video was picked. */
  views: number;
}

export interface PickSummary {
  picks: number;
  watchedPicks: number;
  /** Most viewed topic first; topics with neither picks nor views are left out. */
  topics: TopicStats[];
}

/**
 * Shows which picks were watched between two dates (inclusive). A pick counts as watched if
 * it was opened on or after the day it was picked; the history cannot tell from where.
 */
export function summarizePicks(
  picks: DailyPick[],
  entries: WatchEntry[],
  topicByChannel: ReadonlyMap<string, string>,
  options: { from: string; to: string; timeZone: string },
): PickSummary {
  const clock = localClock(options.timeZone);
  const topics = new Map<string | null, TopicStats>();
  const statsOf = (topicSlug: string | null): TopicStats => {
    const stats = topics.get(topicSlug) ?? { topicSlug, picks: 0, watchedPicks: 0, views: 0 };
    topics.set(topicSlug, stats);
    return stats;
  };

  const lastWatched = new Map<string, string>();
  for (const entry of entries) {
    const { date } = clock(entry.watchedAt);
    if (date > (lastWatched.get(entry.videoId) ?? "")) lastWatched.set(entry.videoId, date);
    const topic = entry.channelId ? topicByChannel.get(entry.channelId) : undefined;
    if (topic && date >= options.from && date <= options.to) statsOf(topic).views += 1;
  }

  let total = 0;
  let watchedPicks = 0;
  for (const pick of picks) {
    if (pick.pickedOn < options.from || pick.pickedOn > options.to) continue;
    const watched = (lastWatched.get(pick.videoId) ?? "") >= pick.pickedOn;
    const stats = statsOf(pick.topicSlug);
    total += 1;
    stats.picks += 1;
    if (watched) {
      watchedPicks += 1;
      stats.watchedPicks += 1;
    }
  }

  return { picks: total, watchedPicks, topics: [...topics.values()].sort((a, b) => b.views - a.views || b.watchedPicks - a.watchedPicks || b.picks - a.picks) };
}
