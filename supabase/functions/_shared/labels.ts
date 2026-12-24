// Channel labels: which watched channels have one, and checking suggested ones.
import type { Source } from "./types.ts";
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

export const CONFIDENCES = ["high", "medium", "low"] as const;
export type Confidence = (typeof CONFIDENCES)[number];

export interface LabelSuggestion {
  channelId: string;
  /** A topic or excluded label slug. */
  label: string;
  confidence: Confidence;
  /** Shown to the admin, so in their language. */
  reason: string;
  /** Required to question a confirmed label: the label the admin chose. */
  replaces?: string;
}

export interface SuggestionPlan {
  accepted: { channel: LabelledChannel; suggestion: LabelSuggestion }[];
  /** Human-readable reasons for the suggestions left out. */
  rejected: string[];
}

/**
 * Keeps well-formed suggestions for unlabelled channels and for earlier suggestions nobody
 * reviewed. A confirmed label is only questioned when the suggestion names it, and a
 * whitelisted channel never is.
 */
export function planSuggestions(suggestions: LabelSuggestion[], channels: LabelledChannel[], knownLabels: ReadonlySet<string>): SuggestionPlan {
  const byId = new Map(channels.map((channel) => [channel.channelId, channel]));
  const seen = new Set<string>();
  const plan: SuggestionPlan = { accepted: [], rejected: [] };
  for (const suggestion of suggestions) {
    const { channelId, label, confidence, reason, replaces } = suggestion;
    const channel = byId.get(channelId);
    const problem = !channel
      ? "not in the watch history"
      : seen.has(channelId)
        ? "suggested twice"
        : !knownLabels.has(label)
          ? `unknown label "${label}"`
          : !CONFIDENCES.includes(confidence) || !reason
            ? "needs a confidence (high, medium, low) and a reason"
            : channel.enabled
              ? "whitelisted"
              : channel.state === "confirmed" && (channel.label === null || replaces !== channel.label || label === channel.label)
                ? "an admin already decided"
                : null;
    if (problem || !channel) {
      plan.rejected.push(`${channelId}: ${problem}`);
      continue;
    }
    seen.add(channelId);
    plan.accepted.push({ channel, suggestion });
  }
  return plan;
}
