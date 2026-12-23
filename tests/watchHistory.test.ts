import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanTitle, mergeEntries, parseHtmlDate, parseTakeout, summarizeHistory, summarizePicks, type WatchEntry, type WatchRules } from "../supabase/functions/_shared/watchHistory.ts";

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
  assert.equal(result.undated, 1);
  assert.deepEqual(result.entries.map((item) => item.videoId), ["ddddddddddd", "aaaaaaaaaaa"], "newest first");
  assert.equal(result.entries[0].channelId, null);
  assert.deepEqual(result.entries[1], {
    videoId: "aaaaaaaaaaa",
    title: "Video aaaaaaaaaaa",
    channelId: GOOD,
    channelName: "Good",
    watchedAt: "2026-12-01T01:00:00.000Z",
  });
});

/** Same markup as a real Takeout export. */
function htmlCell(id: string, date: string, { channel = true, ad = false, path = "watch?v=" } = {}): string {
  return (
    '<div class="outer-cell mdl-cell mdl-cell--12-col mdl-shadow--2dp"><div class="mdl-grid"><div class="header-cell mdl-cell mdl-cell--12-col"><p class="mdl-typography--title">YouTube<br></p></div>' +
    `<div class="content-cell mdl-cell mdl-cell--6-col mdl-typography--body-1">Watched\u00a0<a href="https://www.youtube.com/${path}${id}">A &amp; B &#39;${id}&#39;</a><br>` +
    (channel ? `<a href="https://www.youtube.com/channel/${GOOD}">Good &amp; Co</a><br>` : "") +
    `${date}<br></div><div class="content-cell mdl-cell mdl-cell--12-col mdl-typography--caption"><b>Products:</b><br>&emsp;YouTube<br>${ad ? "<b>Details:</b><br>&emsp;From Google Ads<br>" : ""}</div></div></div>`
  );
}

const htmlExport = (...cells: string[]) => `<html><head><style>.outer-cell{}</style></head><body>${cells.join("")}</body></html>`;

test("parseTakeout reads the default HTML export", () => {
  const result = parseTakeout(
    htmlExport(
      htmlCell("aaaaaaaaaaa", "Dec 23, 2026, 9:00:47\u202fPM CST"),
      htmlCell("bbbbbbbbbbb", "Dec 22, 2026, 12:12:08\u202fAM CST", { channel: false }),
      htmlCell("ccccccccccc", "Dec 21, 2026, 9:00:47\u202fPM CST", { ad: true }),
      htmlCell("ddddddddddd", "Dec 20, 2026, 9:00:47\u202fPM CST", { path: "post/" }),
    ),
  );
  assert.ok(result.ok);
  assert.equal(result.adsSkipped, 1);
  assert.deepEqual(result.entries, [
    { videoId: "aaaaaaaaaaa", title: "A & B 'aaaaaaaaaaa'", channelId: GOOD, channelName: "Good & Co", watchedAt: "2026-12-23T13:00:47.000Z" },
    { videoId: "bbbbbbbbbbb", title: "A & B 'bbbbbbbbbbb'", channelId: null, channelName: null, watchedAt: "2026-12-21T16:12:08.000Z" },
  ]);
});

test("parseHtmlDate reads English and Chinese dates and rejects unknown zones", () => {
  const iso = (text: string) => new Date(parseHtmlDate(text)).toISOString();
  assert.equal(iso("Dec 23, 2026, 12:00:01 PM CST"), "2026-12-23T04:00:01.000Z");
  assert.equal(iso("23 Dec 2026, 21:00:47 GMT"), "2026-12-23T21:00:47.000Z");
  assert.equal(iso("2026年12月23日 下午9:00:47 CST"), "2026-12-23T13:00:47.000Z");
  assert.equal(iso("2026/12/23 上午12:05:00 [GMT+8]".replace(/[[\]]/g, "")), "2026-12-22T16:05:00.000Z");
  assert.equal(iso("Dec 23, 2026, 9:00:00 AM GMT+05:30"), "2026-12-23T03:30:00.000Z");
  assert.ok(Number.isNaN(parseHtmlDate("Dec 23, 2026, 9:00:00 AM XYZ")));
  assert.ok(Number.isNaN(parseHtmlDate("yesterday")));
});

test("the HTML and JSON exports of the same view merge into one", () => {
  const html = parseTakeout(htmlExport(htmlCell("aaaaaaaaaaa", "Dec 23, 2026, 9:00:47 PM CST")));
  const json = parseTakeout(JSON.stringify([record("aaaaaaaaaaa", "2026-12-23T13:00:47.812Z")]));
  assert.ok(html.ok && json.ok);
  assert.equal(mergeEntries(html.entries, json.entries).length, 1);
});

test("parseTakeout explains files it cannot read", () => {
  const error = (text: string) => {
    const result = parseTakeout(text);
    return result.ok ? null : result.error;
  };
  assert.equal(error("PK\u0003\u0004"), "zip");
  assert.equal(error("<html></html>"), "no_videos");
  assert.equal(error(htmlExport(htmlCell("aaaaaaaaaaa", "someday"))), "unknown_dates");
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

test("summarizePicks counts a pick as watched only from the day it was picked", () => {
  const entries = [
    entry("aaaaaaaaaaa", "2026-12-02T02:00:00.000Z", GOOD),
    entry("bbbbbbbbbbb", "2026-12-01T02:00:00.000Z", GOOD),
    entry("zzzzzzzzzzz", "2026-11-01T02:00:00.000Z", GOOD),
    entry("yyyyyyyyyyy", "2026-12-02T02:00:00.000Z", OTHER),
  ];
  const picks = [
    { pickedOn: "2026-12-01", videoId: "aaaaaaaaaaa", topicSlug: "health" },
    { pickedOn: "2026-12-02", videoId: "bbbbbbbbbbb", topicSlug: "health" },
    { pickedOn: "2026-12-02", videoId: "ccccccccccc", topicSlug: "news" },
    { pickedOn: "2026-12-02", videoId: "ddddddddddd", topicSlug: null },
    { pickedOn: "2026-11-30", videoId: "aaaaaaaaaaa", topicSlug: "health" },
  ];
  const summary = summarizePicks(picks, entries, new Map([[GOOD, "health"]]), { from: "2026-12-01", to: "2026-12-02", timeZone: "Asia/Taipei" });
  assert.equal(summary.picks, 4);
  assert.equal(summary.watchedPicks, 1);
  assert.deepEqual(summary.topics, [
    { topicSlug: "health", picks: 2, watchedPicks: 1, views: 2 },
    { topicSlug: "news", picks: 1, watchedPicks: 0, views: 0 },
    { topicSlug: null, picks: 1, watchedPicks: 0, views: 0 },
  ]);
});
