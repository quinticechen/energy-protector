import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Confidence, ExcludedLabel, LabelledChannel } from "@shared/labels.ts";
import { fetchAll } from "@/lib/fetchAll";
import { useViewerId } from "@/hooks/useViewers";
import { supabase } from "@/lib/supabase";

function useRefresh(keys: string[]) {
  const queryClient = useQueryClient();
  return () => Promise.all(keys.map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
}

/** An admin's choice for one channel; null means "no label". */
export type LabelChoice = { kind: LabelKind; slug: string } | null;

export function useSetLabel() {
  const viewerId = useViewerId();
  const refresh = useRefresh(["sources", "ai-channels", "cleanup"]);
  return useMutation({
    mutationFn: async ({ channel, choice }: { channel: LabelledChannel; choice: LabelChoice }) => {
      const { error } = await supabase.rpc("set_channel_label", {
        p_viewer_id: viewerId,
        p_channel_id: channel.channelId,
        p_title: channel.name,
        p_topic_slug: choice?.kind === "topics" ? choice.slug : null,
        p_excluded_slug: choice?.kind === "excluded_labels" ? choice.slug : null,
      });
      if (error) throw error;
    },
    onSuccess: refresh,
  });
}

export interface StoredSuggestion {
  label: string;
  confidence: Confidence;
  reason: string;
}

/** The latest suggestion per channel, with why it was made. */
export function useLabelSuggestions() {
  const viewerId = useViewerId();
  return useQuery({
    queryKey: ["label-suggestions", viewerId],
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<Map<string, StoredSuggestion>> => {
      const rows = await fetchAll((from, to) =>
        supabase.from("latest_label_suggestions").select("channel_id, label, confidence, reason").eq("viewer_id", viewerId).order("channel_id").range(from, to),
      );
      // Generated types make every view column nullable; none of these ever are.
      return new Map(
        rows.flatMap(({ channel_id, label, confidence, reason }): [string, StoredSuggestion][] =>
          channel_id && label && reason ? [[channel_id, { label, confidence: confidence as Confidence, reason }]] : [],
        ),
      );
    },
  });
}

export const CHANGE_REASONS = ["ai_made", "not_ai", "low_value", "useful", "wrong_topic", "mixed"] as const;

export interface LabelChange {
  viewerId: string;
  channelId: string;
  from: string | null;
  to: string | null;
}

/** Used in a toast, which is drawn outside ViewerProvider: the change itself names the viewer. */
export function useSaveChangeReason() {
  return useMutation({
    mutationFn: async ({ viewerId, channelId, from, to, reason }: LabelChange & { reason: (typeof CHANGE_REASONS)[number] }) => {
      const { error } = await supabase.from("label_change_reasons").insert({ viewer_id: viewerId, channel_id: channelId, from_label: from, to_label: to, reason });
      if (error) throw error;
    },
  });
}

/** Confirms the suggested labels of several channels as they are. */
export function useConfirmLabels() {
  const viewerId = useViewerId();
  const refresh = useRefresh(["sources", "ai-channels", "cleanup"]);
  return useMutation({
    mutationFn: async (channels: LabelledChannel[]) => {
      const ids = channels.map((channel) => channel.channelId);
      const [sources, marks] = await Promise.all([
        supabase.from("sources").update({ needs_review: false }).eq("viewer_id", viewerId).in("youtube_id", ids),
        supabase.from("ai_channels").update({ needs_review: false }).eq("viewer_id", viewerId).in("channel_id", ids),
      ]);
      const error = sources.error ?? marks.error;
      if (error) throw error;
    },
    onSettled: refresh,
  });
}

/** Topics become playlists; excluded labels only describe what must not be recommended. */
export type LabelKind = "topics" | "excluded_labels";

export interface EditableLabel {
  slug: string;
  name: string;
  description: string;
  sort: number;
}

export function useExcludedLabels() {
  const viewerId = useViewerId();
  return useQuery({
    queryKey: ["excluded_labels", viewerId],
    staleTime: Infinity,
    queryFn: async (): Promise<ExcludedLabel[]> => {
      const { data, error } = await supabase.from("excluded_labels").select("*").eq("viewer_id", viewerId).order("sort");
      if (error) throw error;
      return data;
    },
  });
}

export function useAddLabel(kind: LabelKind) {
  const viewerId = useViewerId();
  const refresh = useRefresh([kind]);
  return useMutation({
    mutationFn: async ({ name, description, labels }: { name: string; description: string; labels: EditableLabel[] }) => {
      const { error } = await supabase.from(kind).insert({
        viewer_id: viewerId,
        // The slug is only an internal key; Chinese names have no natural one.
        slug: `${kind === "topics" ? "t" : "x"}-${crypto.randomUUID().slice(0, 8)}`,
        name,
        description,
        sort: Math.max(0, ...labels.map((label) => label.sort)) + 1,
      });
      if (error) throw error;
    },
    onSuccess: refresh,
  });
}

/** Renaming a topic also renames its YouTube playlist on the next daily run. */
export function useUpdateLabel(kind: LabelKind) {
  const viewerId = useViewerId();
  const refresh = useRefresh([kind]);
  return useMutation({
    mutationFn: async ({ slug, ...changes }: { slug: string; name?: string; description?: string }) => {
      const { error } = await supabase.from(kind).update(changes).eq("viewer_id", viewerId).eq("slug", slug);
      if (error) throw error;
    },
    onSuccess: refresh,
  });
}

/** Deletes an unused label; the database refuses if a channel still has it. */
export function useDeleteLabel(kind: LabelKind) {
  const viewerId = useViewerId();
  const refresh = useRefresh([kind]);
  return useMutation({
    mutationFn: async (slug: string) => {
      const { error } = await supabase.from(kind).delete().eq("viewer_id", viewerId).eq("slug", slug);
      if (error) throw error;
    },
    onSuccess: refresh,
  });
}
