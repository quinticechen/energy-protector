import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { parseTakeout, type DailyPick, type TakeoutError, type WatchEntry } from "@shared/watchHistory.ts";
import { supabase } from "@/lib/supabase";

const HISTORY_KEY = ["watch-history"] as const;
/** PostgREST returns at most 1,000 rows per request. */
const PAGE_SIZE = 1000;
const INSERT_SIZE = 500;

export interface StoredHistory {
  /** Newest first. */
  entries: WatchEntry[];
  aiChannels: string[];
  importedAt: string | null;
}

export class TakeoutImportError extends Error {
  readonly code: TakeoutError;
  constructor(code: TakeoutError) {
    super(code);
    this.code = code;
  }
}

/** Reads every page of a query; `page` must return rows in a stable order. */
async function fetchAll<Row>(page: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: Error | null }>): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

export function useWatchHistory() {
  return useQuery({
    queryKey: HISTORY_KEY,
    queryFn: async (): Promise<StoredHistory> => {
      const [views, marks] = await Promise.all([
        fetchAll((from, to) =>
          supabase.from("watch_history").select("*").order("watched_at", { ascending: false }).order("video_id").range(from, to),
        ),
        fetchAll((from, to) => supabase.from("ai_channels").select("channel_id").order("channel_id").range(from, to)),
      ]);
      return {
        entries: views.map((row) => ({
          videoId: row.video_id,
          title: row.title,
          channelId: row.channel_id,
          channelName: row.channel_name,
          watchedAt: row.watched_at,
        })),
        aiChannels: marks.map((row) => row.channel_id),
        importedAt: views.reduce<string | null>((latest, row) => (latest === null || row.imported_at > latest ? row.imported_at : latest), null),
      };
    },
  });
}

export interface ImportResult {
  added: number;
  adsSkipped: number;
  undated: number;
}

export function useImportHistory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (file: File): Promise<ImportResult> => {
      const parsed = parseTakeout(await file.text());
      if (!parsed.ok) throw new TakeoutImportError(parsed.error);
      let added = 0;
      // Existing views are skipped, so an import that fails halfway can simply be repeated.
      for (let start = 0; start < parsed.entries.length; start += INSERT_SIZE) {
        const rows = parsed.entries.slice(start, start + INSERT_SIZE).map((entry) => ({
          watched_at: entry.watchedAt,
          video_id: entry.videoId,
          title: entry.title,
          channel_id: entry.channelId,
          channel_name: entry.channelName,
        }));
        const { data, error } = await supabase
          .from("watch_history")
          .upsert(rows, { onConflict: "watched_at,video_id", ignoreDuplicates: true })
          .select("video_id");
        if (error) throw error;
        added += data.length;
      }
      return { added, adsSkipped: parsed.adsSkipped, undated: parsed.undated };
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: HISTORY_KEY }),
  });
}

export function useMarkAiChannel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ channelId, ai }: { channelId: string; ai: boolean }) => {
      const { error } = ai
        ? await supabase.from("ai_channels").upsert({ channel_id: channelId }, { ignoreDuplicates: true })
        : await supabase.from("ai_channels").delete().eq("channel_id", channelId);
      if (error) throw error;
      return { channelId, ai };
    },
    // Only the marks changed: avoid downloading the whole history again.
    onSuccess: ({ channelId, ai }) =>
      queryClient.setQueryData<StoredHistory>(HISTORY_KEY, (current) => {
        if (!current) return current;
        const rest = current.aiChannels.filter((id) => id !== channelId);
        return { ...current, aiChannels: ai ? [...rest, channelId] : rest };
      }),
  });
}

/** Deletes every imported view; AI marks are kept for the next import. */
export function useClearHistory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("watch_history").delete().not("video_id", "is", null);
      if (error) throw error;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: HISTORY_KEY }),
  });
}

/** Video IDs of enabled drama series: their channels are usually not whitelisted themselves. */
export function useSeriesVideoIds() {
  return useQuery({
    queryKey: ["series-video-ids"],
    queryFn: async (): Promise<string[]> => {
      const rows = await fetchAll((from, to) =>
        supabase
          .from("videos")
          .select("youtube_id, sources!inner(kind, enabled)")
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
  return useQuery({
    queryKey: ["daily-picks"],
    queryFn: async (): Promise<DailyPick[]> => {
      const rows = await fetchAll((from, to) =>
        supabase.from("daily_pick_details").select("*").order("picked_on").order("video_id").range(from, to),
      );
      // Generated types make every view column nullable; the first two never are.
      return rows.flatMap((row) =>
        row.picked_on && row.video_id ? [{ pickedOn: row.picked_on, videoId: row.video_id, topicSlug: row.topic_slug }] : [],
      );
    },
  });
}
