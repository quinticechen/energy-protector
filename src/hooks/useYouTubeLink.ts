import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { codeChallengeOf, randomToken } from "@shared/youtubeLink.ts";
import { VIEWERS_KEY } from "@/hooks/useViewers";
import { supabase, YOUTUBE_CALLBACK_PATH } from "@/lib/supabase";

const PENDING_KEY = "handpicked-youtube-link";

const LINK_ERRORS = [
  "cancelled",
  "expired",
  "not_configured",
  "unauthorized",
  "scope_missing",
  "no_channel",
  "channel_in_use",
  "different_channel",
] as const;
export type YouTubeLinkErrorCode = (typeof LINK_ERRORS)[number] | "generic";

export class YouTubeLinkError extends Error {
  readonly code: YouTubeLinkErrorCode;
  constructor(code: YouTubeLinkErrorCode, message: string = code) {
    super(message);
    this.code = code;
  }
}

/** Kept in this browser tab while the user is at Google. */
interface PendingLink {
  viewerId: string;
  state: string;
  codeVerifier: string;
}

const redirectUri = () => `${window.location.origin}${YOUTUBE_CALLBACK_PATH}`;

async function callLink<T>(body: Record<string, string>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>("youtube-link", { body });
  if (error instanceof FunctionsHttpError) {
    const answer = (await error.context.json().catch(() => ({}))) as { error?: string; message?: string };
    throw new YouTubeLinkError(LINK_ERRORS.find((code) => code === answer.error) ?? "generic", answer.message ?? answer.error ?? error.message);
  }
  if (error) throw new YouTubeLinkError("generic", error.message);
  if (!data) throw new YouTubeLinkError("generic", "empty response");
  return data;
}

/** Leaves the site for Google's sign-in page. */
export function useStartYouTubeLink() {
  return useMutation({
    mutationFn: async (viewerId: string) => {
      const pending: PendingLink = { viewerId, state: randomToken(), codeVerifier: randomToken() };
      const { url } = await callLink<{ url: string }>({
        viewerId,
        step: "start",
        redirectUri: redirectUri(),
        state: pending.state,
        codeChallenge: await codeChallengeOf(pending.codeVerifier),
      });
      sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
      window.location.assign(url);
    },
  });
}

/** Handles what Google sent back in the address. Works once per sign-in. */
export function useFinishYouTubeLink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: URLSearchParams): Promise<{ viewerId: string; channelTitle: string }> => {
      const stored = sessionStorage.getItem(PENDING_KEY);
      sessionStorage.removeItem(PENDING_KEY);
      const pending = stored ? (JSON.parse(stored) as PendingLink) : null;
      // Also refuses an address that someone else sent to the user.
      if (!pending || params.get("state") !== pending.state) throw new YouTubeLinkError("expired");
      const code = params.get("code");
      if (!code) throw new YouTubeLinkError(params.get("error") === "access_denied" ? "cancelled" : "generic", params.get("error") ?? "no code");
      const { channelTitle } = await callLink<{ channelTitle: string }>({
        viewerId: pending.viewerId,
        step: "finish",
        redirectUri: redirectUri(),
        code,
        codeVerifier: pending.codeVerifier,
      });
      await queryClient.invalidateQueries({ queryKey: VIEWERS_KEY });
      return { viewerId: pending.viewerId, channelTitle };
    },
  });
}

export function useUnlinkYouTube() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (viewerId: string) => {
      const { error } = await supabase.rpc("unlink_youtube", { p_viewer_id: viewerId });
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: VIEWERS_KEY }),
  });
}
