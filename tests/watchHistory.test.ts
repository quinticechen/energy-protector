import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanTitle, mergeEntries, parseTakeout, summarizeHistory, type WatchEntry, type WatchRules } from "../supabase/functions/_shared/watchHistory.ts";

const GOOD = `UC${"g".repeat(22)}`;
const AI = `UC${"a".repeat(22)}`;
const OTHER = `UC${"o".repeat(22)}`;
const NO_RULES: WatchRules = { whitelistChannels: new Set(), whitelistVideos: new Set(), aiChannels: new Set() };

function record(id: string, time: string, extra: Record<string, unknown> = {}) {
  return {
    header: "YouTube",
    title: `Watched Video ${id}`,
    titleUrl: `https://www.youtube.com/watch?v=${id}`,
    subtitles: [{ name: "Good", url: `https://www.youtube.com/channel/${GOOD}` }],
    time,
    products: ["YouTube"],
    ...extra,
  };
}

function entry(videoId: string, watchedAt: string, channelId: string | null): WatchEntry {
  return { videoId, title: `Title ${videoId}`, channelId, channelName: channelId, watchedAt };
}

const summarize = (entries: WatchEntry[], rules: WatchRules, days: number | null = null) =>
  summarizeHistory(entries, rules, { days, timeZone: "Asia/Taipei" });

test("parseTakeout keeps watched videos and skips ads, posts and searches", () => {
  const result = parseTakeout(
    "\uFEFF" +
      JSON.stringify([
        record("aaaaaaaaaaa", "2026-12-01T01:00:00.123Z"),
        record("bbbbbbbbbbb", "2026-12-02T01:00:00Z", { details: [{ name: "From Google Ads" }] }),
        record("ccccccccccc", "2026-12-03T01:00:00Z", { titleUrl: "https://www.youtube.com/results?search_query=x" }),
        record("ddddddddddd", "2026-12-04T01:00:00Z", { subtitles: undefined }),
        record("eeeeeeeeeee", "not a date"),
        null,
      ]),
  );
  assert.ok(result.ok);
  assert.equal(result.adsSkipped, 1);
  assert.deepEqual(result.entries.map((item) => item.videoId), ["ddddddddddd", "aaaaaaaaaaa"], "newest first");
  assert.equal(result.entries[0].channelId, null);
  assert.deepEqual(result.entries[1], {
    videoId: "aaaaaaaaaaa",
    title: "Video aaaaaaaaaaa",
    channelId: GOOD,
    channelName: "Good",
    watchedAt: "2026-12-01T01:00:00.123Z",
  });
});

test("parseTakeout explains files it cannot read", () => {
  const error = (text: string) => {
    const result = parseTakeout(text);
    return result.ok ? null : result.error;
  };
  assert.equal(error("PK\u0003\u0004"), "zip");
  assert.equal(error("<html></html>"), "html");
  assert.equal(error("{oops"), "invalid");
  assert.equal(error("{}"), "invalid");
  assert.equal(error("[]"), "no_videos");
});

test("cleanTitle removes only the localized wrapper", () => {
  assert.equal(cleanTitle("Watched 阿嬤的菜"), "阿嬤的菜");
  assert.equal(cleanTitle("已觀看「阿嬤的菜」"), "阿嬤的菜");
  assert.equal(cleanTitle("「真情」第 1 集「重逢」"), "「真情」第 1 集「重逢」");
});

test("mergeEntries drops duplicates and keeps entries missing from the new export", () => {
  const a = entry("aaaaaaaaaaa", "2026-12-01T00:00:00.000Z", GOOD);
  const b = entry("bbbbbbbbbbb", "2026-12-02T00:00:00.000Z", GOOD);
  const again = entry("aaaaaaaaaaa", "2026-12-03T00:00:00.000Z", GOOD);
  assert.deepEqual(mergeEntries([a, b], [b, again]), [again, b, a]);
});

test("summarizeHistory splits views into whitelist, AI and other", () => {
  const rules: WatchRules = { whitelistChannels: new Set([GOOD]), whitelistVideos: new Set(["episode0001"]), aiChannels: new Set([AI, GOOD]) };
  const summary = summarize(
    [
      entry("aaaaaaaaaaa", "2026-12-03T02:00:00.000Z", GOOD),
      entry("episode0001", "2026-12-02T02:00:00.000Z", OTHER),
      entry("bbbbbbbbbbb", "2026-12-01T02:00:00.000Z", AI),
      entry("ccccccccccc", "2026-12-01T02:00:00.000Z", AI),
      entry("ddddddddddd", "2026-12-01T02:00:00.000Z", null),
    ],
    rules,
  );
  assert.deepEqual(summary.counts, { whitelist: 2, ai: 2, other: 1 }, "the whitelist wins over an AI mark");
  assert.equal(summary.total, 5);
  assert.equal(summary.unknownChannel, 1);
  assert.equal(summary.activeDays, 3);
  assert.equal(summary.whitelistDays, 2);
  assert.deepEqual(summary.channels.map((c) => [c.channelId, c.count, c.category]), [[AI, 2, "ai"], [GOOD, 1, "whitelist"], [OTHER, 1, "other"]]);
});

test("summarizeHistory uses the family's time zone for days and hours", () => {
  const summary = summarize([entry("aaaaaaaaaaa", "2026-12-01T16:30:00.000Z", GOOD)], NO_RULES);
  assert.equal(summary.from, "2026-12-02");
  assert.equal(summary.hours[0], 1);
});

test("a range counts back from the newest entry and fills empty days", () => {
  const entries = [
    entry("aaaaaaaaaaa", "2026-06-10T02:00:00.000Z", GOOD),
    entry("bbbbbbbbbbb", "2026-06-04T02:00:00.000Z", GOOD),
    entry("ccccccccccc", "2026-06-03T02:00:00.000Z", GOOD),
  ];
  const week = summarize(entries, NO_RULES, 7);
  assert.equal(week.total, 2);
  assert.equal(week.from, "2026-06-04");
  assert.equal(week.trend.length, 7);
});

test("the trend switches to weeks and months for longer ranges, without losing views", () => {
  const entries = [entry("aaaaaaaaaaa", "2026-12-20T02:00:00.000Z", GOOD), entry("bbbbbbbbbbb", "2025-01-31T02:00:00.000Z", GOOD)];
  const quarter = summarize(entries, NO_RULES, 90);
  assert.equal(quarter.unit, "week");
  assert.equal(quarter.trend.at(-1)!.start, "2026-12-14", "weeks start on Monday");
  const all = summarize(entries, NO_RULES);
  assert.equal(all.unit, "month");
  assert.equal(all.trend.length, 24);
  assert.equal(all.trend.reduce((sum, bucket) => sum + bucket.counts.other, 0), 2);
});

test("an empty history gives an empty summary", () => {
  const summary = summarize([], NO_RULES, 30);
  assert.equal(summary.total, 0);
  assert.equal(summary.from, null);
});
