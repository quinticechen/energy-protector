import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ExcludedLabel, LabelledChannel } from "@shared/labels.ts";
import { supabase } from "@/lib/supabase";

function useRefresh(keys: string[]) {
  const queryClient = useQueryClient();
  return () => Promise.all(keys.map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
}

/** An admin's choice for one channel; null means "no label". */
export type LabelChoice = { kind: LabelKind; slug: string } | null;

export function useSetLabel() {
  const refresh = useRefresh(["sources", "ai-channels"]);
  return useMutation({
    mutationFn: async ({ channel, choice }: { channel: LabelledChannel; choice: LabelChoice }) => {
      const { error } = await supabase.rpc("set_channel_label", {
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

/** Confirms the suggested labels of several channels as they are. */
export function useConfirmLabels() {
  const refresh = useRefresh(["sources", "ai-channels"]);
  return useMutation({
    mutationFn: async (channels: LabelledChannel[]) => {
      const ids = channels.map((channel) => channel.channelId);
      const [sources, marks] = await Promise.all([
        supabase.from("sources").update({ needs_review: false }).in("youtube_id", ids),
        supabase.from("ai_channels").update({ needs_review: false }).in("channel_id", ids),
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
  return useQuery({
    queryKey: ["excluded_labels"],
    staleTime: Infinity,
    queryFn: async (): Promise<ExcludedLabel[]> => {
      const { data, error } = await supabase.from("excluded_labels").select("*").order("sort");
      if (error) throw error;
      return data;
    },
  });
}

export function useAddLabel(kind: LabelKind) {
  const refresh = useRefresh([kind]);
  return useMutation({
    mutationFn: async ({ name, description, labels }: { name: string; description: string; labels: EditableLabel[] }) => {
      const { error } = await supabase.from(kind).insert({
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
  const refresh = useRefresh([kind]);
  return useMutation({
    mutationFn: async ({ slug, ...changes }: { slug: string; name?: string; description?: string }) => {
      const { error } = await supabase.from(kind).update(changes).eq("slug", slug);
      if (error) throw error;
    },
    onSuccess: refresh,
  });
}

/** Deletes an unused label; the database refuses if a channel still has it. */
export function useDeleteLabel(kind: LabelKind) {
  const refresh = useRefresh([kind]);
  return useMutation({
    mutationFn: async (slug: string) => {
      const { error } = await supabase.from(kind).delete().eq("slug", slug);
      if (error) throw error;
    },
    onSuccess: refresh,
  });
}
