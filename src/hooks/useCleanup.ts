import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FunctionsHttpError } from "@supabase/supabase-js";
import type { CleanupSummary } from "@shared/cleanup.ts";
import { useViewerId } from "@/hooks/useViewers";
import type { ExtensionStatus } from "@shared/extension.ts";
import { connectExtension, findExtension } from "@/lib/extension";
import { supabase } from "@/lib/supabase";

/** Marking a channel changes what is open, so those hooks refresh this key too. */
export const CLEANUP_KEY = ["cleanup"] as const;
const EXTENSION_KEY = ["browser-extension"] as const;

export interface ExtensionState {
  reportedAt: string | null;
  status: ExtensionStatus | null;
  /** Of the last run: channels looked for, and channels hidden. Null from older extensions. */
  checked: number | null;
  hidden: number | null;
}

export interface CleanupStatus {
  allowDislike: boolean;
  allowUnsubscribe: boolean;
  allowHide: boolean;
  /** Null without a valid consent. */
  agreedAt: string | null;
  openDislikes: number;
  openUnsubscribes: number;
  disliked: number;
  unsubscribed: number;
  openHides: number;
  hidden: number;
  /** The viewer's Chrome extension; null if none is connected. */
  extension: ExtensionState | null;
}

export function useCleanupStatus(viewerId: string) {
  return useQuery({
    queryKey: [...CLEANUP_KEY, viewerId],
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<CleanupStatus> => {
      const { data, error } = await supabase.rpc("get_cleanup_status", { p_viewer_id: viewerId });
      if (error) throw error;
      const row = data[0];
      if (!row) throw new Error("unknown viewer");
      return {
        allowDislike: row.allow_dislike,
        allowUnsubscribe: row.allow_unsubscribe,
        allowHide: row.allow_hide,
        agreedAt: row.agreed_at,
        openDislikes: row.open_dislikes,
        openUnsubscribes: row.open_unsubscribes,
        disliked: row.disliked,
        unsubscribed: row.unsubscribed,
        openHides: row.open_hides,
        hidden: row.hidden,
        extension: row.extension_connected_at ? { reportedAt: row.extension_reported_at, status: row.extension_status as ExtensionStatus | null, checked: row.extension_checked, hidden: row.extension_hidden } : null,
      };
    },
  });
}

/** Works on the 不推薦 channels now instead of tomorrow morning. */
export function useRunCleanup() {
  const viewerId = useViewerId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<CleanupSummary> => {
      const { data, error } = await supabase.functions.invoke<CleanupSummary>("junk-cleanup", { body: { viewerId } });
      if (error) {
        const body = error instanceof FunctionsHttpError ? ((await error.context.json().catch(() => ({}))) as { error?: string; message?: string }) : {};
        throw new Error(body.message ?? body.error ?? error.message);
      }
      if (!data) throw new Error("empty response");
      return data;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: CLEANUP_KEY }),
  });
}

/** The extension in this browser; null if it is not installed. */
export function useBrowserExtension() {
  return useQuery({ queryKey: EXTENSION_KEY, queryFn: findExtension, refetchOnWindowFocus: true, gcTime: 0 });
}

/** Lets the extension in this browser work for a viewer; ends the viewer's connection elsewhere (owners only). */
export function useConnectExtension(viewerId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("create_extension_token", { p_viewer_id: viewerId });
      if (error) throw error;
      if (!(await connectExtension(data))) throw new Error("extension_refused");
    },
    onSettled: () => Promise.all([CLEANUP_KEY, EXTENSION_KEY].map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  });
}

/** Ends the consent (owners only). Turning it on again needs the consent page. */
export function useStopCleanup() {
  const viewerId = useViewerId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("stop_cleanup", { p_viewer_id: viewerId });
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: CLEANUP_KEY }),
  });
}
