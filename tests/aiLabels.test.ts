import { test } from "node:test";
import assert from "node:assert/strict";
import { channelsToLabel, channelsToPropose, chunk, HISTORY_RUN, labelRequest, proposalRequest, readLabels, readProposal, unlabelledIn } from "../supabase/functions/_shared/aiLabels.ts";
import { loadLabelData, saveSuggestions, type LabelData, type LabelDatabase } from "../supabase/functions/_shared/labelData.ts";
import type { LabelledChannel } from "../supabase/functions/_shared/labels.ts";

const channel = (channelId: string, patch: Partial<LabelledChannel> = {}): LabelledChannel => ({
  channelId, name: `name ${channelId}`, count: 0, samples: [], label: null, state: "unlabelled", sourceId: null, enabled: false, ...patch,
});
const rules = { minDurationSeconds: null, allowLiveRecordings: false, allowedKeywords: [], extraBlockedKeywords: [] };
const data: LabelData = {
  channels: [
    channel("done", { state: "confirmed", label: "travel", samples: [{ videoId: "v", title: "登山" }] }),
    channel("wrong", { state: "confirmed", label: "travel" }),
  ],
  topics: [{ slug: "travel", name: "旅遊", sort: 1, description: "旅行", rules }, { slug: "fortune", name: "命理", sort: 2, description: "", rules }],
  excludedLabels: [{ slug: "ai", name: "AI 內容", description: "", sort: 0 }],
  corrections: [{ channelId: "wrong", suggested: "fortune", chosen: "travel" }, { channelId: "gone", suggested: "ai", chosen: null }],
  unusedLabels: new Set(["fortune"]),
};

test("each button labels its own channels, and not the ones tried before", () => {
  const channels = [channel("sub", { sourceId: "s1" }), channel("seen", { count: 2 }), channel("both", { sourceId: "s2", count: 1 }), channel("ok", { count: 1, state: "pending" })];
  const ids = (list: LabelledChannel[]) => list.map((item) => item.channelId);
  assert.deepEqual(ids(channelsToLabel(channels, "sources")), ["sub", "both"]);
  assert.deepEqual(ids(channelsToLabel(channels, "history")), ["seen", "both"]);
  assert.deepEqual(ids(channelsToLabel(channels, "history", new Set(["both"]))), ["seen"]);
  assert.deepEqual(ids(channelsToPropose(channels, "history")), ["seen", "both", "ok"]);
  const artist = channel("artist", { count: 9, label: "music", state: "automatic" });
  assert.deepEqual([channelsToPropose([artist], "history"), channelsToLabel([artist], "history")], [[], []]);
  assert.deepEqual(chunk([1, 2, 3], 2), [[1, 2], [3]]);
});

test("a run over a long history stops after the most watched channels", () => {
  const channels = Array.from({ length: HISTORY_RUN + 50 }, (_, index) => channel(`c${index}`, { count: 1000 - index, sourceId: "s" }));
  const first = channelsToLabel(channels, "history");
  assert.equal(first.length, HISTORY_RUN);
  assert.equal(first[0].channelId, "c0");
  // Failed parts are repeated, but the run does not go on to the next hundred.
  const tried = new Set(first.slice(0, 75).map((item) => item.channelId));
  assert.deepEqual(channelsToLabel(channels, "history", tried), first.slice(75));
  assert.equal(channelsToLabel(channels, "history", new Set(first.map((item) => item.channelId))).length, 0);
  assert.equal(channelsToLabel(channels, "sources").length, HISTORY_RUN + 50);
  assert.equal(unlabelledIn(channels, "history").length, HISTORY_RUN + 50);
});

test("a proposal never repeats a label or removes one that is used or built in", () => {
  const item = (name: string, kind = "recommend") => ({ name, description: " d ", kind, examples: ["1", "2", "3", "4", "5"] });
  const proposal = readProposal({ add: [item("程式開發"), item("旅遊"), item("程式開發"), item(" "), item("洗腦短片", "exclude")], remove: ["travel", "fortune", "ai", "nope"] }, data);
  assert.deepEqual(proposal.add.map(({ name, excluded, examples }) => [name, excluded, examples.length]), [["程式開發", false, 4], ["洗腦短片", true, 4]]);
  assert.deepEqual(proposal.remove, [{ slug: "fortune", name: "命理", excluded: false }]);
});

test("the prompt holds the viewer's labels, decisions and corrections, and is the same for every batch", () => {
  const info = new Map([["new", { description: "a\n b", recentTitles: ["最新影片"] }]]);
  const first = labelRequest(data, [channel("new")], info, "English");
  assert.equal(first.system, labelRequest(data, [channel("other")], info, "English").system);
  for (const text of ["旅行", "登山", "name wrong"]) assert.ok(first.system.includes(text), text);
  assert.deepEqual(JSON.parse(first.user), [{ n: 0, name: "name new", about: "a b", videoTitles: ["最新影片"] }]);
  assert.ok(proposalRequest(data, [channel("new")], info, "English").user.includes('"slug":"fortune","name":"命理","description":"","kind":"recommend","removable":true'));
});

test("answers without a label or for unknown numbers are dropped", () => {
  const answer = { channels: [{ n: 0, label: "travel", confidence: "high", reason: " 因為 " }, { n: 1, label: null, confidence: "low", reason: "" }, { n: 9, label: "travel", confidence: "high", reason: "x" }] };
  assert.deepEqual(readLabels(answer, [channel("a"), channel("b")]), [{ channelId: "a", label: "travel", confidence: "high", reason: "因為" }]);
});

test("label data is read for one viewer, and only valid suggestions are stored", async () => {
  const urls: string[] = [];
  let stored: { p_viewer_id: string; p_items: { channel_id: string }[] } | undefined;
  const tables: Record<string, unknown[]> = {
    sources: [{ id: "s", kind: "channel", youtube_id: "sub", title: "訂閱", thumbnail_url: null, topic_slug: null, enabled: false, origin: "subscription", subscribed: true }],
    topics: [{ slug: "travel", name: "旅遊", sort: 1, description: "" }],
    excluded_labels: [{ slug: "ai", name: "AI", description: "", sort: 0 }],
  };
  const db: LabelDatabase = {
    url: "https://x.supabase.co",
    serviceKey: "k",
    viewerId: "v1",
    fetchFn: async (url, init) => {
      if (url.endsWith("/rpc/get_watched_channels")) {
        assert.deepEqual(JSON.parse(init?.body as string), { p_viewer_id: "v1" });
        return new Response(JSON.stringify([{ channelId: "seen", name: "看過", count: 3, samples: [] }]));
      }
      if (init?.method === "POST") {
        stored = JSON.parse(init.body as string);
        return new Response(JSON.stringify(["sub"]));
      }
      urls.push(url);
      return new Response(JSON.stringify(tables[url.split("/").at(-1)?.split("?")[0] ?? ""] ?? []));
    },
  };
  const loaded = await loadLabelData(db);
  assert.ok(urls.length === 5 && urls.every((url) => url.includes("viewer_id=eq.v1")));
  assert.deepEqual(loaded.channels.map(({ channelId, count }) => [channelId, count]), [["seen", 3], ["sub", 0]]);
  assert.deepEqual([...loaded.unusedLabels], ["travel"]);
  const suggestion = { label: "travel", confidence: "high" as const, reason: "r" };
  const result = await saveSuggestions(db, loaded, { model: "m", batch: "b", suggestions: [{ channelId: "sub", ...suggestion }, { channelId: "x", ...suggestion }] });
  assert.deepEqual([result.saved, result.rejected.length], [["sub"], 1]);
  assert.deepEqual([stored?.p_viewer_id, stored?.p_items.length], ["v1", 1]);
});
