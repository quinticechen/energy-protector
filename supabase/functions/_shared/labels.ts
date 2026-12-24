// Channel labels: which watched channels have one, and checking suggested ones.
import type { Source, Topic } from "./types.ts";
import { cleanTitle, type WatchEntry } from "./watchHistory.ts";

/** The built-in excluded label; admins can add narrower ones (slug "x-…"). */
export const AI_LABEL = "ai";
const SAMPLES = 4;

/** A label for channels that must not be recommended. It is never a topic or a playlist. */
export interface ExcludedLabel {
  slug: string;
  name: string;
  description: string;
  sort: number;
}

export interface VideoSample {
  videoId: string;
  title: string;
}

export interface AiMark {
  channelId: string;
  /** false = an admin decided the channel is not excluded. */
  isAi: boolean;
  /** Slug of its excluded label; only meaningful when isAi is true. */
  label: string;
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
  /** Most recently watched videos, with distinct titles. */
  samples: VideoSample[];
  /** A topic slug, an excluded label's slug or null. */
  label: string | null;
  state: LabelState;
  sourceId: string | null;
  enabled: boolean;
}

function labelOf(source: Source | undefined, mark: AiMark | undefined): Pick<LabelledChannel, "label" | "state"> {
  const state = (needsReview: boolean | undefined): LabelState => (needsReview ? "pending" : "confirmed");
  // Same precedence as the statistics: whitelist first, then AI.
  if (source?.enabled) return { label: source.topicSlug, state: "confirmed" };
  if (mark?.isAi) return { label: mark.label, state: state(mark.needsReview) };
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
      samples: [],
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
    if (channel.samples.length < SAMPLES && !channel.samples.some((sample) => sample.title === title)) {
      channel.samples.push({ videoId: entry.videoId, title });
    }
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
  excluded: { channel: LabelledChannel; label: string }[];
  topics: { channel: LabelledChannel; topicSlug: string }[];
  /** Human-readable reasons for the suggestions left out. */
  rejected: string[];
}

/** An admin's plain "AI content" may still be narrowed down to a more specific excluded label. */
export function isRefinable(channel: LabelledChannel): boolean {
  return channel.label === AI_LABEL;
}

/**
 * Keeps suggestions with a known label for channels nobody has labelled or reviewed, and
 * narrower excluded labels for channels that only have the general one.
 */
export function planSuggestions(suggestions: LabelSuggestion[], channels: LabelledChannel[], topics: Topic[], excludedLabels: ExcludedLabel[]): SuggestionPlan {
  const byId = new Map(channels.map((channel) => [channel.channelId, channel]));
  const slugs = new Set(topics.map((topic) => topic.slug));
  const excludedSlugs = new Set(excludedLabels.map((item) => item.slug));
  const seen = new Set<string>();
  const plan: SuggestionPlan = { excluded: [], topics: [], rejected: [] };
  for (const { channelId, label } of suggestions) {
    const channel = byId.get(channelId);
    if (!channel) plan.rejected.push(`${channelId}: not in the watch history`);
    else if (channel.state !== "unlabelled" && !(isRefinable(channel) && label !== AI_LABEL && excludedSlugs.has(label))) plan.rejected.push(`${channelId}: already labelled or reviewed`);
    else if (seen.has(channelId)) plan.rejected.push(`${channelId}: suggested twice`);
    else if (!excludedSlugs.has(label) && !slugs.has(label)) plan.rejected.push(`${channelId}: unknown label "${label}"`);
    else {
      seen.add(channelId);
      if (excludedSlugs.has(label)) plan.excluded.push({ channel, label });
      else plan.topics.push({ channel, topicSlug: label });
    }
  }
  return plan;
}
