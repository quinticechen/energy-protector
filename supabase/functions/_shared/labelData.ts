// Reads and stores what labelling needs for one viewer. Server-side only (service role key).
// Used by the ai-labels Edge Function and the CLI.
import { AI_LABEL, labelChannels, planSuggestions, type ExcludedLabel, type LabelledChannel, type LabelSuggestion } from "./labels.ts";
import { sourceFromRow, topicFromRow, type SourceRow, type TopicRow } from "./restStore.ts";
import type { Topic } from "./types.ts";
import type { FetchFn } from "./youtubeClient.ts";

/** PostgREST returns at most 1,000 rows per request. */
const PAGE_SIZE = 1000;

export interface LabelDatabase {
  url: string;
  serviceKey: string;
  viewerId: string;
  fetchFn?: FetchFn;
}

interface ViewRow {
  watched_at: string;
  video_id: string;
  title: string;
  channel_id: string | null;
  channel_name: string | null;
}

/** A suggestion the user changed. */
export interface LabelCorrection {
  channelId: string;
  suggested: string | null;
  chosen: string | null;
}

export interface LabelData {
  /** Watched and subscribed channels, most watched first. */
  channels: LabelledChannel[];
  topics: Topic[];
  excludedLabels: ExcludedLabel[];
  /** Newest first. */
  corrections: LabelCorrection[];
  /** Slugs that no channel has, so they can be deleted. */
  unusedLabels: ReadonlySet<string>;
}

export async function databaseRequest<T>(db: LabelDatabase, method: string, path: string, body?: unknown, prefer = "return=representation"): Promise<T> {
  const response = await (db.fetchFn ?? fetch)(`${db.url.replace(/\/$/, "")}/rest/v1/${path}`, {
    method,
    headers: { apikey: db.serviceKey, authorization: `Bearer ${db.serviceKey}`, "content-type": "application/json", prefer },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Database ${method} ${path.split("?")[0]} failed (${response.status}): ${text}`);
  return (text ? JSON.parse(text) : undefined) as T;
}

async function readAll<Row>(db: LabelDatabase, path: string): Promise<Row[]> {
  const rows: Row[] = [];
  for (;;) {
    const page = await databaseRequest<Row[]>(db, "GET", `${path}&viewer_id=eq.${encodeURIComponent(db.viewerId)}&limit=${PAGE_SIZE}&offset=${rows.length}`);
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

export async function loadLabelData(db: LabelDatabase): Promise<LabelData> {
  const [views, sources, marks, topics, excludedLabels, corrections] = await Promise.all([
    readAll<ViewRow>(db, "watch_history?select=*&order=watched_at.desc,video_id"),
    readAll<SourceRow>(db, "sources?select=*&order=id"),
    readAll<{ channel_id: string; is_ai: boolean; label_slug: string; needs_review: boolean }>(db, "ai_channels?select=*&order=channel_id"),
    readAll<TopicRow>(db, "topics?select=*&order=sort,slug"),
    readAll<ExcludedLabel>(db, "excluded_labels?select=*&order=sort,slug"),
    readAll<{ channel_id: string; suggested_label: string | null; final_label: string | null }>(
      db,
      "label_reviews?select=channel_id,suggested_label,final_label&accepted=is.false&order=reviewed_at.desc,channel_id",
    ),
  ]);
  const used = new Set<string | null>([AI_LABEL, ...sources.map((row) => row.topic_slug), ...marks.map((row) => row.label_slug)]);
  return {
    channels: labelChannels(
      views.map((row) => ({ watchedAt: row.watched_at, videoId: row.video_id, title: row.title, channelId: row.channel_id, channelName: row.channel_name })),
      sources.map(sourceFromRow),
      marks.map((row) => ({ channelId: row.channel_id, isAi: row.is_ai, label: row.label_slug, needsReview: row.needs_review })),
    ),
    topics: topics.map(topicFromRow),
    excludedLabels,
    corrections: corrections.map((row) => ({ channelId: row.channel_id, suggested: row.suggested_label, chosen: row.final_label })),
    unusedLabels: new Set([...topics, ...excludedLabels].map((label) => label.slug).filter((slug) => !used.has(slug))),
  };
}

/** Stores suggestions for review. Returns the saved channel IDs and why others were left out. */
export async function saveSuggestions(
  db: LabelDatabase,
  data: LabelData,
  { model, batch, suggestions }: { model: string; batch: string; suggestions: LabelSuggestion[] },
): Promise<{ saved: string[]; rejected: string[] }> {
  const known = new Set([...data.topics, ...data.excludedLabels].map((label) => label.slug));
  const { accepted, rejected } = planSuggestions(suggestions, data.channels, known);
  if (accepted.length === 0) return { saved: [], rejected };

  // The database checks the expected state again, so a decision made in the meantime is kept.
  const saved = await databaseRequest<string[]>(db, "POST", "rpc/suggest_channel_labels", {
    p_viewer_id: db.viewerId,
    p_model: model,
    p_batch: batch,
    p_items: accepted.map(({ channel, suggestion }) => ({
      channel_id: channel.channelId,
      title: channel.name,
      label: suggestion.label,
      confidence: suggestion.confidence,
      reason: suggestion.reason,
      expected_label: channel.label,
      expected_state: { pending: "suggested", confirmed: "confirmed", unlabelled: "none" }[channel.state],
    })),
  });
  const savedIds = new Set(saved);
  for (const { channel } of accepted) if (!savedIds.has(channel.channelId)) rejected.push(`${channel.channelId}: changed while saving`);
  return { saved, rejected };
}
