// Keeps stored YouTube data younger than the 30 days YouTube's API policy allows.
// purge_expired_youtube_data() in the database deletes what could not be refreshed in time.
import type { Source } from "./types.ts";
import type { YouTubeApi } from "./youtubeClient.ts";

/** Leaves three weeks of retries before the data expires. */
const REFRESH_AFTER_MS = 7 * 24 * 60 * 60_000;

export interface RefreshedSource {
  id: string;
  title: string;
  thumbnailUrl: string | null;
}

export interface RetentionStore {
  /** Channels and series last read from YouTube before this time. */
  getSourcesReadBefore(time: Date): Promise<Source[]>;
  refreshSources(sources: RefreshedSource[]): Promise<void>;
}

/**
 * Reads the names and pictures of sources again (1 quota unit per 50 channels, 1 per series) and
 * returns how many were refreshed. Those YouTube no longer returns are left to expire.
 */
export async function refreshSources(yt: Pick<YouTubeApi, "listChannels" | "getPlaylist">, store: RetentionStore, now: Date): Promise<number> {
  const due = await store.getSourcesReadBefore(new Date(now.getTime() - REFRESH_AFTER_MS));
  const channels = due.filter((source) => source.kind === "channel");
  const found = new Map((channels.length > 0 ? await yt.listChannels(channels.map((source) => source.youtubeId)) : []).map((item) => [item.id, item]));
  for (const { youtubeId } of due.filter((source) => source.kind === "playlist")) {
    const playlist = await yt.getPlaylist(youtubeId);
    if (playlist) found.set(youtubeId, playlist);
  }
  const refreshed = due.flatMap(({ id, youtubeId }) => {
    const item = found.get(youtubeId);
    return item ? [{ id, title: item.title, thumbnailUrl: item.thumbnailUrl }] : [];
  });
  if (refreshed.length > 0) await store.refreshSources(refreshed);
  return refreshed.length;
}
