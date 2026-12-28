import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FunctionsHttpError } from "@supabase/supabase-js";
import type { Consent } from "@shared/consent.ts";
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
  "invite_invalid",
  "consent_missing",
] as const;
export type YouTubeLinkErrorCode = (typeof LINK_ERRORS)[number] | "generic";

export class YouTubeLinkError extends Error {
  readonly code: YouTubeLinkErrorCode;
  constructor(code: YouTubeLinkErrorCode, message: string = code) {
    super(message);
    this.code = code;
  }
}

/** The error's code, also for one passed on in an address. */
export function youTubeLinkErrorCode(error: Error | string): YouTubeLinkErrorCode {
  if (typeof error === "string") return LINK_ERRORS.find((code) => code === error) ?? "generic";
  return error instanceof YouTubeLinkError ? error.code : "generic";
}

/** Whose account is being linked: a viewer the signed-in user owns, or the one an invitation is for. */
export type LinkTarget = { viewerId: string } | { invite: string };

/** Kept in this browser tab while the user is at Google. */
interface PendingLink {
  target: LinkTarget;
  consent: Consent;
  state: string;
  codeVerifier: string;
}

const redirectUri = () => `${window.location.origin}${YOUTUBE_CALLBACK_PATH}`;

function readPending(): PendingLink | null {
  const stored = sessionStorage.getItem(PENDING_KEY);
  return stored ? (JSON.parse(stored) as PendingLink) : null;
}

/** The invitation being answered in this tab, if any. */
export function pendingInvite(): string | null {
  const target = readPending()?.target;
  return target && "invite" in target ? target.invite : null;
}

async function callLink<T>(body: Record<string, unknown>): Promise<T> {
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
    mutationFn: async ({ target, consent }: { target: LinkTarget; consent: Consent }) => {
      const pending: PendingLink = { target, consent, state: randomToken(), codeVerifier: randomToken() };
      const { url } = await callLink<{ url: string }>({
        ...target,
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
    mutationFn: async (params: URLSearchParams): Promise<{ target: LinkTarget; channelTitle: string; extensionToken: string | null }> => {
      const pending = readPending();
      sessionStorage.removeItem(PENDING_KEY);
      // Also refuses an address that someone else sent to the user.
      if (!pending || params.get("state") !== pending.state) throw new YouTubeLinkError("expired");
      const code = params.get("code");
      if (!code) throw new YouTubeLinkError(params.get("error") === "access_denied" ? "cancelled" : "generic", params.get("error") ?? "no code");
      const { channelTitle, extensionToken } = await callLink<{ channelTitle: string; extensionToken?: string | null }>({
        ...pending.target,
        step: "finish",
        redirectUri: redirectUri(),
        code,
        codeVerifier: pending.codeVerifier,
        consent: pending.consent,
      });
      await queryClient.invalidateQueries({ queryKey: VIEWERS_KEY });
      return { target: pending.target, channelTitle, extensionToken: extensionToken ?? null };
    },
  });
}

/** Creates a link for the viewer to authorize their own account; returns its address. */
export function useCreateYouTubeInvite() {
  return useMutation({
    mutationFn: async (viewerId: string): Promise<string> => {
      const { data, error } = await supabase.rpc("create_youtube_invite", { p_viewer_id: viewerId });
      if (error) throw error;
      // LINE's own browser cannot sign in to Google; this parameter makes LINE use the phone's browser.
      return `${window.location.origin}/connect?${new URLSearchParams({ invite: data, openExternalBrowser: "1" })}`;
    },
  });
}

/** The page to read and agree on before linking a viewer the signed-in user owns. */
export const consentPath = (viewerId: string) => `/connect?${new URLSearchParams({ viewer: viewerId })}`;

/** Who asks for the permission, and for which viewer. */
export function useLinkRequest(target: LinkTarget | null) {
  return useQuery({
    queryKey: ["youtube-invite", target],
    retry: false,
    queryFn: () => {
      if (!target) throw new YouTubeLinkError("invite_invalid");
      return callLink<{ viewerName: string; invitedBy: string }>({ ...target, step: "invite" });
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
