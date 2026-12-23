import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { mergeEntries, parseTakeout, type TakeoutError } from "@shared/watchHistory.ts";
import { EMPTY_HISTORY, loadHistory, updateHistory, type StoredHistory } from "@/lib/historyStore";
import { supabase } from "@/lib/supabase";

const HISTORY_KEY = ["watch-history"] as const;
const PAGE_SIZE = 1000;

export class TakeoutImportError extends Error {
  readonly code: TakeoutError;
  constructor(code: TakeoutError) {
    super(code);
    this.code = code;
  }
}

export function useWatchHistory() {
  return useQuery({ queryKey: HISTORY_KEY, queryFn: loadHistory, staleTime: Infinity });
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
      let before = 0;
      const next = await updateHistory((current) => {
        before = current.entries.length;
        return { ...current, entries: mergeEntries(current.entries, parsed.entries), importedAt: new Date().toISOString() };
      });
      queryClient.setQueryData<StoredHistory>(HISTORY_KEY, next);
      return { added: next.entries.length - before, adsSkipped: parsed.adsSkipped, undated: parsed.undated };
    },
  });
}

export function useMarkAiChannel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ channelId, ai }: { channelId: string; ai: boolean }) =>
      updateHistory((current) => {
        const rest = current.aiChannels.filter((id) => id !== channelId);
        return { ...current, aiChannels: ai ? [...rest, channelId] : rest };
      }),
    onSuccess: (next) => queryClient.setQueryData<StoredHistory>(HISTORY_KEY, next),
  });
}

export function useClearHistory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => updateHistory(() => EMPTY_HISTORY),
    onSuccess: (next) => queryClient.setQueryData<StoredHistory>(HISTORY_KEY, next),
  });
}

/** Video IDs of enabled drama series: their channels are usually not whitelisted themselves. */
export function useSeriesVideoIds() {
  return useQuery({
    queryKey: ["series-video-ids"],
    queryFn: async (): Promise<string[]> => {
      const ids: string[] = [];
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error } = await supabase
          .from("videos")
          .select("youtube_id, sources!inner(kind, enabled)")
          .eq("sources.kind", "playlist")
          .eq("sources.enabled", true)
          .order("source_id")
          .order("youtube_id")
          .range(from, from + PAGE_SIZE - 1);
        if (error) throw error;
        ids.push(...data.map((row) => row.youtube_id));
        if (data.length < PAGE_SIZE) return ids;
      }
    },
  });
}
