// Calls to the `youtube-link` Edge Function.
import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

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
  "revoke_failed",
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

/** One step of linking or unlinking. */
export async function callLink<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>("youtube-link", { body });
  if (error instanceof FunctionsHttpError) {
    const answer = (await error.context.json().catch(() => ({}))) as { error?: string; message?: string };
    throw new YouTubeLinkError(LINK_ERRORS.find((code) => code === answer.error) ?? "generic", answer.message ?? answer.error ?? error.message);
  }
  if (error) throw new YouTubeLinkError("generic", error.message);
  if (!data) throw new YouTubeLinkError("generic", "empty response");
  return data;
}

/** Withdraws the permission at Google and deletes what was read from the account. */
export const unlinkYouTube = (viewerId: string) => callLink<{ unlinked: true }>({ viewerId, step: "unlink" });
