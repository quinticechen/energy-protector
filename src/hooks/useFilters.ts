import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { normalizeKeywords } from "@shared/filters.ts";
import type { FilterSettings, TopicFilterRules } from "@shared/types.ts";
import { useViewerId } from "@/hooks/useViewers";
import { supabase } from "@/lib/supabase";

const FILTERS_KEY = ["filters"] as const;

export function useFilters() {
  const viewerId = useViewerId();
  return useQuery({
    queryKey: [...FILTERS_KEY, viewerId],
    queryFn: async (): Promise<FilterSettings> => {
      const { data, error } = await supabase
        .from("filter_settings")
        .select("min_duration_seconds, exclude_live, blocked_keywords")
        .eq("viewer_id", viewerId)
        .single();
      if (error) throw error;
      return {
        minDurationSeconds: data.min_duration_seconds,
        excludeLive: data.exclude_live,
        blockedKeywords: data.blocked_keywords,
      };
    },
  });
}

export function useSaveFilters() {
  const viewerId = useViewerId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (filters: FilterSettings) => {
      const { error } = await supabase
        .from("filter_settings")
        .update({
          min_duration_seconds: filters.minDurationSeconds,
          exclude_live: filters.excludeLive,
          blocked_keywords: normalizeKeywords(filters.blockedKeywords),
        })
        .eq("viewer_id", viewerId);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: FILTERS_KEY }),
  });
}

/** Saves the per-topic overrides of the given topics. */
export function useSaveTopicRules() {
  const viewerId = useViewerId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (changes: { slug: string; rules: TopicFilterRules }[]) => {
      for (const { slug, rules } of changes) {
        const { error } = await supabase
          .from("topics")
          .update({
            min_duration_seconds: rules.minDurationSeconds,
            allow_live_recordings: rules.allowLiveRecordings,
            allowed_keywords: normalizeKeywords(rules.allowedKeywords),
            extra_blocked_keywords: normalizeKeywords(rules.extraBlockedKeywords),
          })
          .eq("viewer_id", viewerId)
          .eq("slug", slug);
        if (error) throw error;
      }
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["topics"] }),
  });
}
