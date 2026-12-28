import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AI_LABEL, type AiMark, type WatchedChannel } from "@shared/labels.ts";
import { parseTakeout, type DailyPick, type TakeoutError, type WatchEntry } from "@shared/watchHistory.ts";
import { fetchAll } from "@/lib/fetchAll";
import { CLEANUP_KEY } from "@/hooks/useCleanup";
import { useViewerId } from "@/hooks/useViewers";
import { supabase } from "@/lib/supabase";

const HISTORY_KEY = ["watch-history"] as const;
const AI_KEY = ["ai-channels"] as const;
const INSERT_SIZE = 500;
const DAY_MS = 86_400_000;
/** A full history has tens of pages. */
const PARALLEL_PAGES = 6;

export interface HistoryOverview {
  views: number;
  newest: string;
  importedAt: string;
}

export class TakeoutImportError extends Error {
  readonly code: TakeoutError;
  constructor(code: TakeoutError) {
    super(code);
    this.code = code;
  }
}

/** What is stored for this viewer; null when nothing is. */
export function useHistoryOverview() {
  const viewerId = useViewerId();
  return useQuery({
    queryKey: [...HISTORY_KEY, viewerId, "overview"],
    queryFn: async (): Promise<HistoryOverview | null> => {
      const { data, error } = await supabase.rpc("get_history_overview", { p_viewer_id: viewerId });
      if (error) throw error;
      const row = data[0];
      return row ? { views: row.views, newest: row.newest, importedAt: row.imported_at } : null;
    },
  });
}

/** Every channel in the stored history with its views. */
export function useWatchedChannels() {
  const viewerId = useViewerId();
  return useQuery({
    queryKey: [...HISTORY_KEY, viewerId, "channels"],
    queryFn: async (): Promise<WatchedChannel[]> => {
      const { data, error } = await supabase.rpc("get_watched_channels", { p_viewer_id: viewerId });
      if (error) throw error;
      return data as unknown as WatchedChannel[];
    },
  });
}

/** The views of the last `days` days before the newest one, newest first. null = everything. */
export function useWatchHistory(overview: HistoryOverview | null | undefined, days: number | null) {
  const viewerId = useViewerId();
  return useQuery({
    queryKey: [...HISTORY_KEY, viewerId, "views", overview?.newest, overview?.views, days],
    enabled: overview !== undefined,
    queryFn: async (): Promise<WatchEntry[]> => {
      if (!overview) return [];
      const since = days === null ? null : new Date(Date.parse(overview.newest) - days * DAY_MS).toISOString();
      const rows = await fetchAll((from, to) => {
        const views = supabase.from("watch_history").select("video_id, title, channel_id, channel_name, watched_at").eq("viewer_id", viewerId);
        return (since ? views.gte("watched_at", since) : views).order("watched_at", { ascending: false }).order("video_id").range(from, to);
      }, PARALLEL_PAGES);
      return rows.map((row) => ({
        videoId: row.video_id,
        title: row.title,
        channelId: row.channel_id,
        channelName: row.channel_name,
        watchedAt: row.watched_at,
      }));
    },
  });
}

export interface ImportResult {
  added: number;
  adsSkipped: number;
  undated: number;
}

export function useImportHistory() {
  const viewerId = useViewerId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (file: File): Promise<ImportResult> => {
      const parsed = parseTakeout(await file.text());
      if (!parsed.ok) throw new TakeoutImportError(parsed.error);
      let added = 0;
      // Existing views are skipped, so an import that fails halfway can simply be repeated.
      for (let start = 0; start < parsed.entries.length; start += INSERT_SIZE) {
        const rows = parsed.entries.slice(start, start + INSERT_SIZE).map((entry) => ({
          viewer_id: viewerId,
          watched_at: entry.watchedAt,
          video_id: entry.videoId,
          title: entry.title,
          channel_id: entry.channelId,
          channel_name: entry.channelName,
        }));
        const { data, error } = await supabase
          .from("watch_history")
          .upsert(rows, { onConflict: "viewer_id,watched_at,video_id", ignoreDuplicates: true })
          .select("video_id");
        if (error) throw error;
        added += data.length;
      }
      return { added, adsSkipped: parsed.adsSkipped, undated: parsed.undated };
    },
    onSettled: () => Promise.all([HISTORY_KEY, CLEANUP_KEY].map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  });
}

/** Which channels are AI content, including suggestions and "not AI" decisions. */
export function useAiMarks() {
  const viewerId = useViewerId();
  return useQuery({
    queryKey: [...AI_KEY, viewerId],
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<AiMark[]> => {
      const rows = await fetchAll((from, to) => supabase.from("ai_channels").select("*").eq("viewer_id", viewerId).order("channel_id").range(from, to));
      return rows.map((row) => ({ channelId: row.channel_id, isAi: row.is_ai, label: row.label_slug, needsReview: row.needs_review }));
    },
  });
}

export function useMarkAiChannel() {
  const viewerId = useViewerId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ channelId, ai }: { channelId: string; ai: boolean }) => {
      // Unmarking keeps the row as "not AI", so the channel is not suggested as AI again.
      // It also drops a narrower label, which could not be deleted while a row points to it.
      const { error } = await supabase
        .from("ai_channels")
        .upsert(
          { viewer_id: viewerId, channel_id: channelId, is_ai: ai, needs_review: false, ...(ai ? {} : { label_slug: AI_LABEL }) },
          { onConflict: "viewer_id,channel_id" },
        );
      if (error) throw error;
    },
    onSuccess: () => Promise.all([AI_KEY, CLEANUP_KEY].map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  });
}

/** Deletes every imported view; AI marks are kept for the next import. */
export function useClearHistory() {
  const viewerId = useViewerId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("watch_history").delete().eq("viewer_id", viewerId);
      if (error) throw error;
    },
    onSettled: () => Promise.all([HISTORY_KEY, CLEANUP_KEY].map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  });
}

/** Video IDs of enabled drama series: their channels are usually not whitelisted themselves. */
export function useSeriesVideoIds() {
  const viewerId = useViewerId();
  return useQuery({
    queryKey: ["series-video-ids", viewerId],
    queryFn: async (): Promise<string[]> => {
      const rows = await fetchAll((from, to) =>
        supabase
          .from("videos")
          .select("youtube_id, sources!inner(kind, enabled, viewer_id)")
          .eq("sources.viewer_id", viewerId)
          .eq("sources.kind", "playlist")
          .eq("sources.enabled", true)
          .order("source_id")
          .order("youtube_id")
          .range(from, to),
      );
      return rows.map((row) => row.youtube_id);
    },
  });
}

/** Every 今日精選 pick with its topic. */
export function useDailyPicks() {
  const viewerId = useViewerId();
  return useQuery({
    queryKey: ["daily-picks", viewerId],
    queryFn: async (): Promise<DailyPick[]> => {
      const rows = await fetchAll((from, to) =>
        supabase.from("daily_pick_details").select("*").eq("viewer_id", viewerId).order("picked_on").order("video_id").range(from, to),
      );
      // Generated types make every view column nullable; the first two never are.
      return rows.flatMap((row) =>
        row.picked_on && row.video_id ? [{ pickedOn: row.picked_on, videoId: row.video_id, topicSlug: row.topic_slug }] : [],
      );
    },
  });
}
