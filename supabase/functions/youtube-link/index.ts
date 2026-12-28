// Links a viewer's YouTube account. Allowed for owners of the viewer ({ viewerId }, signed in) and for
// whoever holds the invitation link an owner sent ({ invite }, not signed in).
// { step: "invite" } says who is asking, for which viewer and which YouTube channel is linked now;
// { step: "start", redirectUri, state, codeChallenge } returns Google's sign-in address;
// { step: "finish", redirectUri, code, codeVerifier, consent } stores the authorization with the consent.
// { step: "unlink" } (owners only) withdraws the permission at Google and deletes the data from the account.
// The browser that started keeps the PKCE verifier, so a code from anywhere else is useless here.
import { corsHeaders, directoryFor, json, managerOf, serveWithEnv, viewerIdOf } from "../_shared/edge.ts";
import { parseConsent, type ConsentRecord } from "../_shared/consent.ts";
import { buildAuthUrl, exchangeCode, LinkError, revokeToken } from "../_shared/youtubeLink.ts";

const STORE_ERRORS = ["channel_in_use", "different_channel"];

serveWithEnv(async (req, env) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders(env) });
  if (req.method !== "POST") return json(env, 405, { error: "method_not_allowed" });

  const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const text = (name: string): string => (typeof body[name] === "string" ? (body[name] as string) : "");
  const directory = directoryFor(env);

  const linkedChannel = async (id: string): Promise<string | null> => {
    const viewer = (await directory.listViewers()).find((item) => item.id === id);
    return viewer?.linked ? viewer.channelTitle : null;
  };

  let viewerId: string | null;
  let asked: Pick<ConsentRecord, "givenThrough" | "requestedBy">;
  if (text("invite")) {
    const invite = await directory.getYouTubeInvite(text("invite"));
    if (!invite) return json(env, 410, { error: "invite_invalid" });
    if (body.step === "invite") return json(env, 200, { viewerName: invite.viewerName, invitedBy: invite.invitedBy, channelTitle: await linkedChannel(invite.viewerId) });
    viewerId = invite.viewerId;
    asked = { givenThrough: "invite", requestedBy: invite.invitedBy };
  } else {
    viewerId = viewerIdOf(body);
    if (!viewerId) return json(env, 400, { error: "viewer_required" });
    const manager = await managerOf(req, env, directory, viewerId);
    if (manager?.role !== "owner") return json(env, 401, { error: "unauthorized" });
    if (body.step === "invite") {
      const viewer = (await directory.listViewers()).find((item) => item.id === viewerId);
      return json(env, 200, { viewerName: viewer?.name ?? "", invitedBy: manager.email, channelTitle: await linkedChannel(viewerId) });
    }
    if (body.step === "unlink") {
      try {
        // Google first: without the token here, the permission could not be withdrawn any more.
        const link = await directory.getYouTubeLink(viewerId);
        if (link) await revokeToken(link.refreshToken);
        await directory.forgetYouTube(viewerId);
        return json(env, 200, { unlinked: true });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`Unlink failed: ${message}`);
        return error instanceof LinkError ? json(env, 502, { error: error.code, message }) : json(env, 500, { error: "server_error", message });
      }
    }
    asked = { givenThrough: "owner", requestedBy: manager.email };
  }
  if (!env.googleWebClient) return json(env, 503, { error: "not_configured" });

  const redirectUri = text("redirectUri");
  if (body.step === "start") {
    const [state, codeChallenge] = [text("state"), text("codeChallenge")];
    if (!redirectUri || !state || !codeChallenge) return json(env, 400, { error: "bad_request" });
    return json(env, 200, { url: buildAuthUrl({ clientId: env.googleWebClient.clientId, redirectUri, state, codeChallenge }) });
  }

  const [code, codeVerifier] = [text("code"), text("codeVerifier")];
  if (body.step !== "finish" || !redirectUri || !code || !codeVerifier) return json(env, 400, { error: "bad_request" });
  const consent = parseConsent(body.consent);
  if (!consent) return json(env, 422, { error: "consent_missing" });
  let chosen = "";
  try {
    const channel = await exchangeCode({ ...env.googleWebClient, code, codeVerifier, redirectUri });
    chosen = channel.channelTitle;
    await directory.linkYouTube(viewerId, "web", channel, { ...consent, ...asked });
    // The browser that just agreed can hand this to the Chrome extension. Owners connect it under 觀看者.
    const extensionToken = consent.hide && asked.givenThrough === "invite" ? await directory.issueExtensionToken(viewerId).catch(() => null) : null;
    return json(env, 200, { channelTitle: channel.channelTitle, extensionToken });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof LinkError) return json(env, 422, { error: error.code, message });
    const known = STORE_ERRORS.find((item) => message.includes(item));
    if (known) return json(env, 409, { error: known, message: chosen }); // Which account was picked by mistake.
    console.error(`Link failed: ${message}`);
    return json(env, 500, { error: "server_error", message });
  }
});
