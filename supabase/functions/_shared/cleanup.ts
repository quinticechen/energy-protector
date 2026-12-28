// Dislikes watched videos of 不推薦 channels and unsubscribes from those channels.
// The YouTube API has no "don't recommend this channel"; the Chrome extension (extension/) does that.
import { YouTubeError, type YouTubeApi } from "./youtubeClient.ts";

/**
 * Actions a day for all viewers together. Each costs about 50 of the project's 10,000 daily units,
 * so 40 fit in the 2,000 that the daily job (QUOTA_BUDGET, default 8,000) leaves free.
 */
export const DEFAULT_CLEANUP_DAILY_LIMIT = 40;

export interface CleanupAction {
  kind: "dislike" | "unsubscribe";
  targetId: string;
  channelId: string;
}

export interface CleanupStore {
  /** Empty without the viewer's consent. */
  nextCleanup(dailyLimit: number): Promise<CleanupAction[]>;
  recordCleanup(action: CleanupAction, result: "done" | "skipped"): Promise<void>;
}

export interface CleanupSummary {
  disliked: number;
  unsubscribed: number;
  skipped: number;
  /** Why it stopped early; the rest is tried again on the next run. */
  error: string | null;
}

const MAX_FAILURES_IN_A_ROW = 3;
/** Nothing else will work either until tomorrow, or until the account is linked again. */
const STOP_REASONS = ["quotaExceeded", "dailyLimitExceeded", "rateLimitExceeded", "userRateLimitExceeded"];
/** It can never work for this video or channel. */
const SKIP_REASONS = ["videoNotFound", "videoRatingDisabled", "videoPurchaseRequired", "subscriptionNotFound"];

export async function runCleanup(options: {
  yt: Pick<YouTubeApi, "dislikeVideo" | "unsubscribe">;
  store: CleanupStore;
  dailyLimit: number;
  timeBudgetMs: number;
  clock?: () => number;
}): Promise<CleanupSummary> {
  const { yt, store } = options;
  const clock = options.clock ?? Date.now;
  const deadline = clock() + options.timeBudgetMs;
  const summary: CleanupSummary = { disliked: 0, unsubscribed: 0, skipped: 0, error: null };
  let failures = 0;

  for (const action of await store.nextCleanup(options.dailyLimit)) {
    if (clock() >= deadline) break;
    let done = true;
    try {
      if (action.kind === "dislike") await yt.dislikeVideo(action.targetId);
      else done = await yt.unsubscribe(action.targetId);
    } catch (error) {
      if (!(error instanceof YouTubeError)) throw error;
      if (!error.reason || !SKIP_REASONS.includes(error.reason)) {
        summary.error = error.message;
        failures += 1;
        if (error.status === 401 || STOP_REASONS.includes(error.reason ?? "") || failures >= MAX_FAILURES_IN_A_ROW) break;
        continue;
      }
      done = false;
    }
    failures = 0;
    await store.recordCleanup(action, done ? "done" : "skipped");
    if (!done) summary.skipped += 1;
    else if (action.kind === "dislike") summary.disliked += 1;
    else summary.unsubscribed += 1;
  }
  return summary;
}
