import { databaseRequest, type LabelDatabase } from "./labelData.ts";
import type { VideoSample } from "./labels.ts";
import { YouTubeError, type YouTubeApi } from "./youtubeClient.ts";

/** Videos shown per channel, as many as watched samples. */
const PREVIEW_VIDEOS = 4;
/** YouTube data may be stored for 30 days. */
const MAX_AGE_DAYS = 30;

/** Channel IDs per request to the channel-previews function. */
export const MAX_PREVIEW_CHANNELS = 50;

type PreviewYouTube = Pick<YouTubeApi, "listRecentVideos">;

export function isChannelId(value: unknown): value is string {
  return typeof value === "string" && /^UC[\w-]{22}$/.test(value);
}

/**
 * The newest videos of each channel: stored ones first, the rest from YouTube (1 quota unit each).
 * A channel that could not be read is left out, so it is tried again next time.
 */
export async function loadChannelPreviews(
  db: LabelDatabase,
  openYouTube: () => Promise<PreviewYouTube>,
  channelIds: string[],
  now = new Date(),
): Promise<Map<string, VideoSample[]>> {
  const ids = [...new Set(channelIds)].filter(isChannelId);
  if (ids.length === 0) return new Map();
  const oldest = new Date(now.getTime() - MAX_AGE_DAYS * 86_400_000).toISOString();
  const stored = await databaseRequest<{ channel_id: string; videos: VideoSample[] }[]>(
    db,
    "GET",
    `channel_previews?select=channel_id,videos&channel_id=in.(${ids.join(",")})&fetched_at=gte.${oldest}`,
  );
  const previews = new Map(stored.map((row) => [row.channel_id, row.videos]));
  const missing = ids.filter((id) => !previews.has(id));
  if (missing.length === 0) return previews;

  const yt = await openYouTube();
  const rows: { channel_id: string; videos: VideoSample[]; fetched_at: string }[] = [];
  await Promise.all(
    missing.map(async (id) => {
      try {
        rows.push({ channel_id: id, videos: await yt.listRecentVideos(id, PREVIEW_VIDEOS), fetched_at: now.toISOString() });
      } catch (error) {
        // Channels without uploads have no uploads playlist.
        if (error instanceof YouTubeError && error.status === 404) rows.push({ channel_id: id, videos: [], fetched_at: now.toISOString() });
        else console.error(`Preview of ${id}: ${String(error)}`);
      }
    }),
  );
  if (rows.length > 0) await databaseRequest(db, "POST", "channel_previews?on_conflict=channel_id", rows, "resolution=merge-duplicates,return=minimal");
  for (const row of rows) previews.set(row.channel_id, row.videos);
  return previews;
}
