import assert from "node:assert/strict";
import test from "node:test";
import { AI_LABEL, labelChannels, planSuggestions, type AiMark } from "../supabase/functions/_shared/labels.ts";
import type { Source, Topic } from "../supabase/functions/_shared/types.ts";
import type { WatchEntry } from "../supabase/functions/_shared/watchHistory.ts";
import { NO_TOPIC_RULES } from "../supabase/functions/_shared/filters.ts";

const view = (channelId: string | null, title = "t"): WatchEntry => ({
  videoId: `${channelId}-${title}`,
  title,
  channelId,
  channelName: channelId && `name ${channelId}`,
  watchedAt: "2026-01-01T00:00:00Z",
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
const mark = (channelId: string, patch: Partial<AiMark> = {}): AiMark => ({ channelId, isAi: true, needsReview: false, ...patch });
const topics: Topic[] = [{ slug: "travel", name: "旅遊", sort: 1, description: "", rules: { ...NO_TOPIC_RULES } }];

function labelOne(sources: Source[], marks: AiMark[]) {
  const [{ label, state }] = labelChannels([view("a")], sources, marks);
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
});

test("labels: a 'not AI' decision keeps the topic, or means no label", () => {
  assert.deepEqual(labelOne([source("a")], [mark("a", { isAi: false })]), ["travel", "confirmed"]);
  assert.deepEqual(labelOne([], [mark("a", { isAi: false })]), [null, "confirmed"]);
});

test("labels: an enabled channel is confirmed even with an open suggestion or AI mark", () => {
  assert.deepEqual(labelOne([source("a", { enabled: true, needsReview: true })], [mark("a", { needsReview: true })]), ["travel", "confirmed"]);
});

test("labels: counts views, samples distinct titles and sorts by views", () => {
  const entries = [view("a", "1"), view("b", "1"), view("b", "1"), view("b", "2"), view(null), ...["3", "4", "5"].map((title) => view("b", title))];
  const channels = labelChannels(entries, [], []);
  assert.deepEqual(channels.map(({ channelId, count }) => [channelId, count]), [["b", 6], ["a", 1]]);
  assert.deepEqual(channels[0].sampleTitles, ["1", "2", "3", "4"]);
});

test("labels: pending suggestions stay listed without history; other sources do not", () => {
  const channels = labelChannels([], [source("a", { needsReview: true }), source("b"), source("p", { kind: "playlist", needsReview: true })], []);
  assert.deepEqual(channels.map((channel) => channel.channelId), ["a"]);
});

test("suggestions: only known labels for channels nobody labelled or reviewed", () => {
  const channels = labelChannels(["a", "b", "c", "d"].map((id) => view(id)), [source("c")], [mark("d", { isAi: false })]);
  const plan = planSuggestions(
    [
      { channelId: "a", label: AI_LABEL },
      { channelId: "b", label: "travel" },
      { channelId: "b", label: AI_LABEL },
      { channelId: "c", label: AI_LABEL },
      { channelId: "d", label: AI_LABEL },
      { channelId: "x", label: "travel" },
    ],
    channels,
    topics,
  );
  assert.deepEqual(plan.ai.map((channel) => channel.channelId), ["a"]);
  assert.deepEqual(plan.topics.map(({ channel, topicSlug }) => [channel.channelId, topicSlug]), [["b", "travel"]]);
  assert.equal(plan.rejected.length, 4);
  assert.match(planSuggestions([{ channelId: "a", label: "nope" }], channels, topics).rejected[0], /unknown label/);
});
