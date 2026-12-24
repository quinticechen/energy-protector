// Channel labels: which watched channels have one, and checking suggested ones.
import type { Source, Topic } from "./types.ts";
import { cleanTitle, type WatchEntry } from "./watchHistory.ts";

/** The label of AI-generated content; every other label is a topic slug. */
export const AI_LABEL = "ai";
const SAMPLE_TITLES = 4;

export interface AiMark {
  channelId: string;
  /** false = an admin decided it is not AI content. */
  isAi: boolean;
  needsReview: boolean;
}

/**
 * - pending: suggested, waiting for an admin.
 * - confirmed: decided by an admin (a null label means "no label").
 * - unlabelled: nobody has looked at it yet.
 */
export type LabelState = "pending" | "confirmed" | "unlabelled";

export interface LabelledChannel {
  channelId: string;
  name: string;
  /** Views in the whole stored history. */
  count: number;
  /** Most recent distinct titles. */
  sampleTitles: string[];
  /** A topic slug, "ai" or null. */
  label: string | null;
  state: LabelState;
  sourceId: string | null;
  enabled: boolean;
}

function labelOf(source: Source | undefined, mark: AiMark | undefined): Pick<LabelledChannel, "label" | "state"> {
  const state = (needsReview: boolean | undefined): LabelState => (needsReview ? "pending" : "confirmed");
  // Same precedence as the statistics: whitelist first, then AI.
  if (source?.enabled) return { label: source.topicSlug, state: "confirmed" };
  if (mark?.isAi) return { label: AI_LABEL, state: state(mark.needsReview) };
  if (source?.topicSlug) return { label: source.topicSlug, state: state(source.needsReview) };
  return { label: null, state: mark ? "confirmed" : "unlabelled" };
}

/** Every watched channel with its label, most watched first. `entries` must be newest first. */
export function labelChannels(entries: WatchEntry[], sources: Source[], marks: AiMark[]): LabelledChannel[] {
  const sourceById = new Map(sources.filter((source) => source.kind === "channel").map((source) => [source.youtubeId, source]));
  const markById = new Map(marks.map((mark) => [mark.channelId, mark]));
  const channels = new Map<string, LabelledChannel>();
  const add = (channelId: string, name: string): LabelledChannel => {
    const source = sourceById.get(channelId);
    const channel: LabelledChannel = {
      channelId,
      name,
      count: 0,
      sampleTitles: [],
      ...labelOf(source, markById.get(channelId)),
      sourceId: source?.id ?? null,
      enabled: source?.enabled ?? false,
    };
    channels.set(channelId, channel);
    return channel;
  };

  for (const entry of entries) {
    if (!entry.channelId) continue;
    const channel = channels.get(entry.channelId) ?? add(entry.channelId, entry.channelName ?? entry.channelId);
    channel.count += 1;
    const title = cleanTitle(entry.title);
    if (channel.sampleTitles.length < SAMPLE_TITLES && !channel.sampleTitles.includes(title)) channel.sampleTitles.push(title);
  }
  // A suggestion stays reviewable after the history is cleared.
  for (const source of sourceById.values()) {
    if (source.needsReview && !channels.has(source.youtubeId)) add(source.youtubeId, source.title);
  }
  return [...channels.values()].sort((a, b) => b.count - a.count);
}

export interface LabelSuggestion {
  channelId: string;
  label: string;
}

export interface SuggestionPlan {
  ai: LabelledChannel[];
  topics: { channel: LabelledChannel; topicSlug: string }[];
  /** Human-readable reasons for the suggestions left out. */
  rejected: string[];
}

/** Keeps suggestions with a known label for channels nobody has labelled or reviewed. */
export function planSuggestions(suggestions: LabelSuggestion[], channels: LabelledChannel[], topics: Topic[]): SuggestionPlan {
  const byId = new Map(channels.map((channel) => [channel.channelId, channel]));
  const slugs = new Set(topics.map((topic) => topic.slug));
  const seen = new Set<string>();
  const plan: SuggestionPlan = { ai: [], topics: [], rejected: [] };
  for (const { channelId, label } of suggestions) {
    const channel = byId.get(channelId);
    if (!channel) plan.rejected.push(`${channelId}: not in the watch history`);
    else if (channel.state !== "unlabelled") plan.rejected.push(`${channelId}: already labelled or reviewed`);
    else if (seen.has(channelId)) plan.rejected.push(`${channelId}: suggested twice`);
    else if (label !== AI_LABEL && !slugs.has(label)) plan.rejected.push(`${channelId}: unknown label "${label}"`);
    else {
      seen.add(channelId);
      if (label === AI_LABEL) plan.ai.push(channel);
      else plan.topics.push({ channel, topicSlug: label });
    }
  }
  return plan;
}
