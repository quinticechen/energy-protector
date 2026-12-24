// Label suggestions: Claude Code reads the unlabelled channels, writes a file of
// suggestions, and an admin reviews them in the UI (標籤). Nothing here enables a channel.
import { readFileSync, writeFileSync } from "node:fs";
import { AI_LABEL, labelChannels, planSuggestions, type LabelledChannel, type LabelSuggestion } from "../supabase/functions/_shared/labels.ts";
import { sourceFromRow, topicFromRow, type SourceRow, type TopicRow } from "../supabase/functions/_shared/restStore.ts";
import type { Topic } from "../supabase/functions/_shared/types.ts";

/** PostgREST returns at most 1,000 rows per request. */
const PAGE_SIZE = 1000;

interface Database {
  url: string;
  serviceKey: string;
}

interface ViewRow {
  watched_at: string;
  video_id: string;
  title: string;
  channel_id: string | null;
  channel_name: string | null;
}

async function request<T>(db: Database, method: string, path: string, body?: unknown, prefer = "return=representation"): Promise<T> {
  const response = await fetch(`${db.url.replace(/\/$/, "")}/rest/v1/${path}`, {
    method,
    headers: { apikey: db.serviceKey, authorization: `Bearer ${db.serviceKey}`, "content-type": "application/json", prefer },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Database ${method} ${path.split("?")[0]} failed (${response.status}): ${text}`);
  return JSON.parse(text) as T;
}

async function readAll<Row>(db: Database, path: string): Promise<Row[]> {
  const rows: Row[] = [];
  for (;;) {
    const page = await request<Row[]>(db, "GET", `${path}&limit=${PAGE_SIZE}&offset=${rows.length}`);
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

async function load(db: Database): Promise<{ channels: LabelledChannel[]; topics: Topic[] }> {
  const [views, sources, marks, topics] = await Promise.all([
    readAll<ViewRow>(db, "watch_history?select=*&order=watched_at.desc,video_id"),
    readAll<SourceRow>(db, "sources?select=*&order=id"),
    readAll<{ channel_id: string; is_ai: boolean; needs_review: boolean }>(db, "ai_channels?select=*&order=channel_id"),
    readAll<TopicRow>(db, "topics?select=*&order=sort"),
  ]);
  const channels = labelChannels(
    views.map((row) => ({ watchedAt: row.watched_at, videoId: row.video_id, title: row.title, channelId: row.channel_id, channelName: row.channel_name })),
    sources.map(sourceFromRow),
    marks.map((row) => ({ channelId: row.channel_id, isAi: row.is_ai, needsReview: row.needs_review })),
  );
  return { channels, topics: topics.map(topicFromRow) };
}

/** Writes the labels, the admin's past decisions (as examples) and the unlabelled channels to a file. */
export async function exportUnlabelled(db: Database, file: string): Promise<void> {
  const { channels, topics } = await load(db);
  const unlabelled = channels.filter((channel) => channel.state === "unlabelled");
  const examples = channels.filter((channel) => channel.state === "confirmed");
  const brief = ({ channelId, name, count, sampleTitles }: LabelledChannel) => ({ channelId, name, count, sampleTitles });
  const output = {
    labels: [
      ...topics.map(({ slug, name, description }) => ({ label: slug, name, description })),
      { label: AI_LABEL, name: "AI 內容", description: "AI-generated dramas, music or narration" },
    ],
    examples: examples.map((channel) => ({ label: channel.label, name: channel.name, sampleTitles: channel.sampleTitles })),
    unlabelled: unlabelled.map(brief),
  };
  writeFileSync(file, JSON.stringify(output, null, 1));
  console.log(`Wrote ${unlabelled.length} unlabelled channels and ${examples.length} examples to ${file}.`);
}

/** Stores suggestions from a JSON file: [{ "channelId": "UC…", "label": "<topic slug or ai>" }]. */
export async function suggestLabels(db: Database, file: string): Promise<void> {
  const suggestions = JSON.parse(readFileSync(file, "utf8")) as LabelSuggestion[];
  const { channels, topics } = await load(db);
  const plan = planSuggestions(suggestions, channels, topics);

  // ignore-duplicates and the filters below keep a decision an admin made in the meantime.
  const ignore = "resolution=ignore-duplicates,return=representation";
  let saved = 0;
  if (plan.ai.length > 0) {
    const rows = plan.ai.map((channel) => ({ channel_id: channel.channelId, needs_review: true }));
    saved += (await request<unknown[]>(db, "POST", "ai_channels?on_conflict=channel_id", rows, ignore)).length;
  }
  const added = plan.topics.filter(({ channel }) => channel.sourceId === null);
  if (added.length > 0) {
    const rows = added.map(({ channel, topicSlug }) => ({
      kind: "channel",
      youtube_id: channel.channelId,
      title: channel.name,
      topic_slug: topicSlug,
      enabled: false,
      origin: "manual",
      subscribed: false,
      needs_review: true,
    }));
    saved += (await request<unknown[]>(db, "POST", "sources?on_conflict=youtube_id", rows, ignore)).length;
  }
  // Imported subscriptions that never got a topic.
  for (const { channel, topicSlug } of plan.topics) {
    if (channel.sourceId === null) continue;
    const path = `sources?id=eq.${channel.sourceId}&enabled=is.false&topic_slug=is.null`;
    saved += (await request<unknown[]>(db, "PATCH", path, { topic_slug: topicSlug, needs_review: true })).length;
  }
  console.log(`Saved ${saved} suggestions for review in the UI (標籤); left out ${plan.rejected.length}.`);
  for (const reason of plan.rejected) console.log(`  ${reason}`);
}
