import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AI_LABEL, type LabelledChannel } from "@shared/labels.ts";
import type { Topic } from "@shared/types.ts";
import { supabase } from "@/lib/supabase";

function useRefresh(keys: string[]) {
  const queryClient = useQueryClient();
  return () => Promise.all(keys.map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
}

/** Saves an admin's decision on one channel; a null label means "no label". */
export function useSetLabel() {
  const refresh = useRefresh(["sources", "ai-channels"]);
  return useMutation({
    mutationFn: async ({ channel, label }: { channel: LabelledChannel; label: string | null }) => {
      const isAi = label === AI_LABEL;
      const { error } = await supabase.rpc("set_channel_label", {
        p_channel_id: channel.channelId,
        p_title: channel.name,
        p_topic_slug: isAi ? null : label,
        p_is_ai: isAi,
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

export function useAddTopic() {
  const refresh = useRefresh(["topics"]);
  return useMutation({
    mutationFn: async ({ name, description, topics }: { name: string; description: string; topics: Topic[] }) => {
      const { error } = await supabase.from("topics").insert({
        // The slug is only an internal key; Chinese names have no natural one.
        slug: `t-${crypto.randomUUID().slice(0, 8)}`,
        name,
        description,
        sort: Math.max(0, ...topics.map((topic) => topic.sort)) + 1,
      });
      if (error) throw error;
    },
    onSuccess: refresh,
  });
}

export function useDescribeTopic() {
  const refresh = useRefresh(["topics"]);
  return useMutation({
    mutationFn: async ({ slug, description }: { slug: string; description: string }) => {
      const { error } = await supabase.from("topics").update({ description }).eq("slug", slug);
      if (error) throw error;
    },
    onSuccess: refresh,
  });
}

/** Deletes an unused topic; the database refuses if a channel still has it. */
export function useDeleteTopic() {
  const refresh = useRefresh(["topics"]);
  return useMutation({
    mutationFn: async (slug: string) => {
      const { error } = await supabase.from("topics").delete().eq("slug", slug);
      if (error) throw error;
    },
    onSuccess: refresh,
  });
}
