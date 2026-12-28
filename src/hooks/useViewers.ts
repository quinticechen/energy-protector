import { createContext, useContext } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { unlinkYouTube } from "@/lib/youtubeLinkApi";
import { supabase } from "@/lib/supabase";

export type ManagerRole = "owner" | "manager";

export interface Manager {
  email: string;
  role: ManagerRole;
}

/** Someone whose YouTube is curated. Managers and viewers are many-to-many. */
export interface Viewer {
  id: string;
  name: string;
  /** The linked YouTube channel, or null if none is linked. */
  channelTitle: string | null;
  linked: boolean;
  managers: Manager[];
}

export const VIEWERS_KEY = ["viewers"] as const;

/** The viewers the signed-in user manages (row level security hides the rest). */
export function useViewers(userId: string | undefined) {
  return useQuery({
    queryKey: [...VIEWERS_KEY, userId],
    enabled: Boolean(userId),
    queryFn: async (): Promise<Viewer[]> => {
      const { data, error } = await supabase.from("viewers").select("*, viewer_managers(email, role)").order("created_at");
      if (error) throw error;
      return data.map((row) => ({
        id: row.id,
        name: row.name,
        channelTitle: row.youtube_channel_title,
        linked: row.youtube_linked_at !== null,
        managers: row.viewer_managers.map(({ email, role }) => ({ email, role: role as ManagerRole })).sort((a, b) => a.email.localeCompare(b.email)),
      }));
    },
  });
}

export interface ViewerContextValue {
  viewers: Viewer[];
  current: Viewer;
  select: (id: string) => void;
  /** The signed-in user's email, lower case. */
  email: string;
  canCreate: boolean;
}

export const ViewerContext = createContext<ViewerContextValue | null>(null);

export function useViewerContext(): ViewerContextValue {
  const value = useContext(ViewerContext);
  if (!value) throw new Error("useViewerContext needs a ViewerProvider");
  return value;
}

/** The viewer every other hook reads and writes; also part of their query keys. */
export function useViewerId(): string {
  return useViewerContext().current.id;
}

function useRefreshViewers() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: VIEWERS_KEY });
}

/** Creates a viewer owned by the signed-in user and returns its ID. */
export function useCreateViewer() {
  const refresh = useRefreshViewers();
  return useMutation({
    mutationFn: async ({ name, copyLabelsFrom }: { name: string; copyLabelsFrom: string | null }): Promise<string> => {
      const { data, error } = await supabase.rpc("create_viewer", { p_name: name, ...(copyLabelsFrom ? { p_copy_labels_from: copyLabelsFrom } : {}) });
      if (error) throw error;
      return data;
    },
    onSuccess: refresh,
  });
}

export function useRenameViewer() {
  const refresh = useRefreshViewers();
  return useMutation({
    mutationFn: async ({ id, name }: { id: string; name: string }) => {
      const { error } = await supabase.from("viewers").update({ name }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: refresh,
  });
}

export function useDeleteViewer() {
  const refresh = useRefreshViewers();
  return useMutation({
    mutationFn: async ({ id, linked }: Pick<Viewer, "id" | "linked">) => {
      // Deleting here alone would leave the permission in place at Google.
      if (linked) await unlinkYouTube(id);
      const { error } = await supabase.rpc("delete_viewer", { p_viewer_id: id });
      if (error) throw error;
    },
    onSuccess: refresh,
  });
}

export function useAddManager(viewerId: string) {
  const refresh = useRefreshViewers();
  return useMutation({
    mutationFn: async (email: string) => {
      const { error } = await supabase.from("viewer_managers").insert({ viewer_id: viewerId, email });
      if (error) throw error;
    },
    onSuccess: refresh,
  });
}

export function useSetManagerRole(viewerId: string) {
  const refresh = useRefreshViewers();
  return useMutation({
    mutationFn: async ({ email, role }: Manager) => {
      const { error } = await supabase.from("viewer_managers").update({ role }).eq("viewer_id", viewerId).eq("email", email);
      if (error) throw error;
    },
    onSuccess: refresh,
  });
}

export function useRemoveManager(viewerId: string) {
  const refresh = useRefreshViewers();
  return useMutation({
    mutationFn: async (email: string) => {
      const { error } = await supabase.from("viewer_managers").delete().eq("viewer_id", viewerId).eq("email", email);
      if (error) throw error;
    },
    onSuccess: refresh,
  });
}
