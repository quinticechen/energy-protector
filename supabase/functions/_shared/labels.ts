// Channel labels: which watched channels have one, and checking suggested ones.
import type { Source } from "./types.ts";
import { cleanTitle } from "./watchHistory.ts";

/** The built-in excluded label; admins can add narrower ones (slug "x-…"). */
export const AI_LABEL = "ai";

/** The topic for music. Built in, but a viewer may have deleted it. */
export const MUSIC_LABEL = "music";
/** YouTube makes these channels for the artists on YouTube Music. */
const ARTIST_CHANNEL = / - Topic$/;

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

/** A channel in the watch history, as get_watched_channels() returns it. */
export interface WatchedChannel {
  channelId: string;
  name: string;
  count: number;
  samples: VideoSample[];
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
 * - automatic: an artist channel of YouTube Music, so its label is music. Worked out here, not stored.
 * - unlabelled: nobody has looked at it yet.
 */
export type LabelState = "pending" | "confirmed" | "automatic" | "unlabelled";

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

/** Every watched or subscribed channel with its label, most watched first. `topics`: the viewer's topics. */
export function labelChannels(watched: WatchedChannel[], sources: Source[], marks: AiMark[], topics: { slug: string }[]): LabelledChannel[] {
  const sourceById = new Map(sources.filter((source) => source.kind === "channel").map((source) => [source.youtubeId, source]));
  const markById = new Map(marks.map((mark) => [mark.channelId, mark]));
  const hasMusic = topics.some((topic) => topic.slug === MUSIC_LABEL);
  const label = (channelId: string, name: string): Pick<LabelledChannel, "label" | "state"> => {
    const stored = labelOf(sourceById.get(channelId), markById.get(channelId));
    return stored.state === "unlabelled" && hasMusic && ARTIST_CHANNEL.test(name) ? { label: MUSIC_LABEL, state: "automatic" } : stored;
  };
  const describe = ({ channelId, name, count, samples }: WatchedChannel): LabelledChannel => {
    const source = sourceById.get(channelId);
    return {
      channelId,
      name,
      count,
      samples: samples.map((sample) => ({ ...sample, title: cleanTitle(sample.title) })),
      ...label(channelId, name),
      sourceId: source?.id ?? null,
      enabled: source?.enabled ?? false,
    };
  };
  const seen = new Set(watched.map((channel) => channel.channelId));
  const unwatched = [...sourceById.values()].filter((source) => !seen.has(source.youtubeId));
  return [...watched, ...unwatched.map((source) => ({ channelId: source.youtubeId, name: source.title, count: 0, samples: [] }))]
    .map(describe)
    .sort((a, b) => b.count - a.count);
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
      ? "neither watched nor subscribed"
      : seen.has(channelId)
        ? "suggested twice"
        : !knownLabels.has(label)
          ? `unknown label "${label}"`
          : !CONFIDENCES.includes(confidence) || !reason
            ? "needs a confidence (high, medium, low) and a reason"
            : channel.enabled
              ? "whitelisted"
              : channel.state === "automatic"
                ? "labelled automatically"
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
