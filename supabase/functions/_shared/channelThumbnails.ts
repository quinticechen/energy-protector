import type { SubscriptionStore } from "./subscriptionSync.ts";
import type { YouTubeApi } from "./youtubeClient.ts";

/**
 * Channels added from the watch history have no thumbnail, because Takeout has none.
 * Fills at most `limit` of them and returns how many were filled.
 */
export async function fillMissingThumbnails(
  yt: Pick<YouTubeApi, "listChannels">,
  store: Pick<SubscriptionStore, "getAllSources" | "patchSources">,
  limit = Infinity,
): Promise<number> {
  const missing = (await store.getAllSources()).filter((source) => source.kind === "channel" && !source.thumbnailUrl);
  if (missing.length === 0) return 0;
  const channels = await yt.listChannels(missing.map((source) => source.youtubeId));
  const thumbnails = new Map(channels.map((channel) => [channel.id, channel.thumbnailUrl]));
  const patches = missing.flatMap(({ id, youtubeId }) => {
    const thumbnailUrl = thumbnails.get(youtubeId);
    return thumbnailUrl ? [{ id, thumbnailUrl }] : [];
  });
  const filled = patches.slice(0, limit);
  await store.patchSources(filled);
  return filled.length;
}
