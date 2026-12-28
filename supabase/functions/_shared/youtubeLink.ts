// Google sign-in that links a viewer's YouTube account (OAuth code flow with PKCE).
// Used by the browser, the youtube-link Edge Function and the CLI.
import type { FetchFn } from "./youtubeClient.ts";

const YOUTUBE_SCOPE = "https://www.googleapis.com/auth/youtube";

export interface OAuthClient {
  clientId: string;
  clientSecret: string;
}

export type LinkErrorCode = "exchange_failed" | "scope_missing" | "no_channel" | "revoke_failed";

export class LinkError extends Error {
  readonly code: LinkErrorCode;
  constructor(code: LinkErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.code = code;
  }
}

export interface LinkedChannel {
  refreshToken: string;
  channelId: string;
  channelTitle: string;
}

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function randomToken(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function codeChallengeOf(verifier: string): Promise<string> {
  return base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
}

export function buildAuthUrl(options: { clientId: string; redirectUri: string; state: string; codeChallenge: string }): string {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: options.clientId,
    redirect_uri: options.redirectUri,
    response_type: "code",
    scope: YOUTUBE_SCOPE,
    access_type: "offline",
    // Always ask which account: the manager is often signed in with their own.
    prompt: "consent select_account",
    state: options.state,
    code_challenge: options.codeChallenge,
    code_challenge_method: "S256",
  }).toString();
  return url.toString();
}

/** Turns the code Google sent back into a refresh token and the channel it belongs to. */
export async function exchangeCode(options: OAuthClient & { code: string; codeVerifier: string; redirectUri: string; fetchFn?: FetchFn }): Promise<LinkedChannel> {
  const fetchFn = options.fetchFn ?? fetch;
  const response = await fetchFn("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: options.clientId,
      client_secret: options.clientSecret,
      code: options.code,
      code_verifier: options.codeVerifier,
      redirect_uri: options.redirectUri,
      grant_type: "authorization_code",
    }).toString(),
  });
  const tokens = (await response.json()) as { refresh_token?: string; access_token?: string; scope?: string; error?: string };
  if (!tokens.refresh_token || !tokens.access_token) throw new LinkError("exchange_failed", tokens.error ?? "no refresh token");
  if (!tokens.scope?.split(" ").includes(YOUTUBE_SCOPE)) throw new LinkError("scope_missing");

  const me = await fetchFn("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", {
    headers: { authorization: `Bearer ${tokens.access_token}` },
  });
  if (!me.ok) throw new LinkError("exchange_failed", `YouTube answered ${me.status}`);
  const { items } = (await me.json()) as { items?: { id: string; snippet: { title: string } }[] };
  const channel = items?.[0];
  if (!channel) throw new LinkError("no_channel");
  return { refreshToken: tokens.refresh_token, channelId: channel.id, channelTitle: channel.snippet.title };
}

/** Withdraws the permission at Google. A token Google no longer knows counts as withdrawn. */
export async function revokeToken(refreshToken: string, fetchFn: FetchFn = fetch): Promise<void> {
  const response = await fetchFn("https://oauth2.googleapis.com/revoke", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token: refreshToken }).toString(),
  });
  if (response.ok) return;
  const { error } = (await response.json().catch(() => ({}))) as { error?: string };
  if (error !== "invalid_token") throw new LinkError("revoke_failed", error ?? `Google answered ${response.status}`);
}
