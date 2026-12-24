import { useQuery } from "@tanstack/react-query";
import { MAX_PREVIEW_CHANNELS } from "@shared/channelPreviews.ts";
import type { VideoSample } from "@shared/labels.ts";
import { useViewerId } from "@/hooks/useViewers";
import { supabase } from "@/lib/supabase";

type Previews = Record<string, VideoSample[]>;

interface Batch {
  ids: string[];
  result: Promise<Previews>;
}

/** Rows ask one by one; requests made at the same moment travel together. */
const openBatches = new Map<string, Batch>();

async function fetchPreviews(viewerId: string, channelIds: string[]): Promise<Previews> {
  const { data, error } = await supabase.functions.invoke<{ previews: Previews }>("channel-previews", { body: { viewerId, channelIds } });
  if (error) throw error;
  return data?.previews ?? {};
}

async function loadPreview(viewerId: string, channelId: string): Promise<VideoSample[]> {
  let batch = openBatches.get(viewerId);
  if (!batch || batch.ids.length >= MAX_PREVIEW_CHANNELS) {
    const ids: string[] = [];
    const opened: Batch = {
      ids,
      result: new Promise((resolve) => setTimeout(resolve, 20)).then(() => {
        if (openBatches.get(viewerId) === opened) openBatches.delete(viewerId);
        return fetchPreviews(viewerId, ids);
      }),
    };
    openBatches.set(viewerId, opened);
    batch = opened;
  }
  batch.ids.push(channelId);
  return (await batch.result)[channelId] ?? [];
}

/** The newest videos of a channel that was never watched. */
export function useChannelPreview(channelId: string, enabled: boolean) {
  const viewerId = useViewerId();
  return useQuery({
    queryKey: ["channel-preview", viewerId, channelId],
    queryFn: () => loadPreview(viewerId, channelId),
    enabled,
    staleTime: Infinity,
    retry: false,
  });
}
