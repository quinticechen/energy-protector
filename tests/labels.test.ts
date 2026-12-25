import assert from "node:assert/strict";
import test from "node:test";
import { AI_LABEL, labelChannels, planSuggestions, type AiMark, type LabelSuggestion, type WatchedChannel } from "../supabase/functions/_shared/labels.ts";
import type { Source } from "../supabase/functions/_shared/types.ts";

const view = (channelId: string, count = 1, title = "t"): WatchedChannel => ({
  channelId,
  name: `name ${channelId}`,
  count,
  samples: [{ videoId: "v", title }],
});
const source = (youtubeId: string, patch: Partial<Source> = {}): Source => ({
  id: `id-${youtubeId}`,
  kind: "channel",
  youtubeId,
  title: youtubeId,
  thumbnailUrl: null,
  topicSlug: "travel",
  enabled: false,
  origin: "manual",
  subscribed: false,
  ...patch,
});
const mark = (channelId: string, patch: Partial<AiMark> = {}): AiMark => ({ channelId, isAi: true, label: AI_LABEL, needsReview: false, ...patch });

function labelOne(sources: Source[], marks: AiMark[]) {
  const [{ label, state }] = labelChannels([view("a")], sources, marks, []);
  return [label, state];
}

test("labels: a channel nobody looked at is unlabelled", () => {
  assert.deepEqual(labelOne([], []), [null, "unlabelled"]);
  // An imported subscription without a topic has not been labelled either.
  assert.deepEqual(labelOne([source("a", { topicSlug: null, origin: "subscription" })], []), [null, "unlabelled"]);
});

test("labels: suggestions are pending until confirmed", () => {
  assert.deepEqual(labelOne([source("a", { needsReview: true })], []), ["travel", "pending"]);
  assert.deepEqual(labelOne([source("a")], []), ["travel", "confirmed"]);
  assert.deepEqual(labelOne([], [mark("a", { needsReview: true })]), [AI_LABEL, "pending"]);
  assert.deepEqual(labelOne([], [mark("a")]), [AI_LABEL, "confirmed"]);
  assert.deepEqual(labelOne([], [mark("a", { label: "x-drama" })]), ["x-drama", "confirmed"]);
});

test("labels: a 'not AI' decision keeps the topic, or means no label", () => {
  assert.deepEqual(labelOne([source("a")], [mark("a", { isAi: false })]), ["travel", "confirmed"]);
  assert.deepEqual(labelOne([], [mark("a", { isAi: false })]), [null, "confirmed"]);
});

test("labels: an enabled channel is confirmed even with an open suggestion or AI mark", () => {
  assert.deepEqual(labelOne([source("a", { enabled: true, needsReview: true })], [mark("a", { needsReview: true })]), ["travel", "confirmed"]);
});

test("labels: most watched first, with clean titles", () => {
  const channels = labelChannels([view("a"), view("b", 6, "Watched 登山")], [], [], []);
  assert.deepEqual(channels.map(({ channelId, count }) => [channelId, count]), [["b", 6], ["a", 1]]);
  assert.equal(channels[0].samples[0].title, "登山");
});

test("labels: channels that were never watched are listed too; playlists are not", () => {
  const channels = labelChannels([], [source("a", { needsReview: true }), source("b"), source("p", { kind: "playlist", needsReview: true })], [], []);
  assert.deepEqual(channels.map(({ channelId, count, state }) => [channelId, count, state]), [["a", 0, "pending"], ["b", 0, "confirmed"]]);
});

test("labels: artist channels of YouTube Music are music, unless someone decided otherwise", () => {
  const artist = (id: string): WatchedChannel => ({ ...view(id), name: "Coldplay - Topic" });
  const music = [{ slug: "music" }];
  const labelsOf = (...args: Parameters<typeof labelChannels>) => labelChannels(...args).map(({ label, state }) => [label, state]);
  assert.deepEqual(labelsOf([artist("a")], [], [], music), [["music", "automatic"]]);
  assert.deepEqual(labelsOf([artist("a")], [], [], [{ slug: "travel" }]), [[null, "unlabelled"]], "the viewer has no music label");
  assert.deepEqual(labelsOf([{ ...view("a"), name: "Topic - News" }], [], [], music), [[null, "unlabelled"]]);
  assert.deepEqual(labelsOf([artist("a")], [source("a", { needsReview: true })], [], music), [["travel", "pending"]]);
  assert.deepEqual(labelsOf([artist("a")], [], [mark("a", { isAi: false })], music), [[null, "confirmed"]]);
  assert.match(planSuggestions([suggest("a", "travel")], labelChannels([artist("a")], [], [], music), KNOWN).rejected[0], /automatically/);
});

const KNOWN = new Set(["travel", "craft", AI_LABEL]);
const suggest = (channelId: string, label: string, patch: Partial<LabelSuggestion> = {}): LabelSuggestion => ({
  channelId,
  label,
  confidence: "high",
  reason: "因為",
  ...patch,
});

test("suggestions: accepted for unlabelled and unreviewed channels", () => {
  const channels = labelChannels(["a", "b"].map((id) => view(id)), [source("b", { needsReview: true })], [], []);
  const plan = planSuggestions([suggest("a", AI_LABEL), suggest("b", "craft")], channels, KNOWN);
  assert.deepEqual(plan.accepted.map(({ channel, suggestion }) => [channel.channelId, suggestion.label]), [["a", AI_LABEL], ["b", "craft"]]);
  assert.deepEqual(plan.rejected, []);
});

test("suggestions: a confirmed label is only questioned by naming it, a whitelisted channel never", () => {
  const channels = labelChannels(
    ["a", "b", "c"].map((id) => view(id)),
    [source("a"), source("b", { enabled: true })],
    [mark("c", { isAi: false })],
    [],
  );
  const accepted = (item: LabelSuggestion) => planSuggestions([item], channels, KNOWN).accepted.length;
  assert.equal(accepted(suggest("a", "craft")), 0);
  assert.equal(accepted(suggest("a", "craft", { replaces: AI_LABEL })), 0);
  assert.equal(accepted(suggest("a", "craft", { replaces: "travel" })), 1);
  assert.equal(accepted(suggest("a", "travel", { replaces: "travel" })), 0);
  assert.equal(accepted(suggest("b", "craft", { replaces: "travel" })), 0);
  assert.equal(accepted(suggest("c", "craft")), 0, "a decision for no label stands");
});

test("suggestions: malformed ones are left out with a reason", () => {
  const channels = labelChannels([view("a")], [], [], []);
  const problem = (...items: LabelSuggestion[]) => planSuggestions(items, channels, KNOWN).rejected[0];
  assert.match(problem(suggest("x", "travel")), /neither watched nor subscribed/);
  assert.match(problem(suggest("a", "nope")), /unknown label/);
  assert.match(problem(suggest("a", "travel"), suggest("a", AI_LABEL)), /twice/);
  assert.match(problem(suggest("a", "travel", { reason: "" })), /reason/);
});
