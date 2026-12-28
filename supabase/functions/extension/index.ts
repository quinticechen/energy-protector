// For the Chrome extension (extension/), which is not signed in: its token is the only proof, and it
// reaches nothing but this. { token, step: "work" } returns the channels YouTube should stop recommending;
// { step: "videos", channelIds } gives their newest videos, to look next to; { step: "hidden", channelId } records one;
// { step: "report", status, checked, hidden } says how a run ended; { step: "disconnect" } ends the connection.
import { isChannelId, loadChannelPreviews } from "../_shared/channelPreviews.ts";
import { corsHeaders, directoryFor, json, serveWithEnv, youtubeFor } from "../_shared/edge.ts";
import { EXTENSION_STATUSES, MAX_VIDEO_CHANNELS } from "../_shared/extension.ts";

const count = (value: unknown): number | null => (Number.isInteger(value) && (value as number) >= 0 && (value as number) < 100_000 ? (value as number) : null);

serveWithEnv(async (req, env) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders(env) });
  if (req.method !== "POST") return json(env, 405, { error: "method_not_allowed" });
  const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const { token, channelId } = body;
  if (typeof token !== "string" || !token) return json(env, 401, { error: "token_invalid" });
  const directory = directoryFor(env);
  try {
    if (body.step === "work") {
      const work = await directory.getExtensionWork(token);
      return work ? json(env, 200, work) : json(env, 401, { error: "token_invalid" });
    }
    if (body.step === "videos") {
      const work = await directory.getExtensionWork(token);
      if (!work) return json(env, 401, { error: "token_invalid" });
      // Only the viewer's own open channels, so nobody can spend the quota on others.
      const open = new Set(work.channels.map((channel) => channel.channelId));
      const asked = (Array.isArray(body.channelIds) ? body.channelIds.filter(isChannelId) : []).filter((id) => open.has(id)).slice(0, MAX_VIDEO_CHANNELS);
      const db = { url: env.supabaseUrl, serviceKey: env.serviceKey, viewerId: work.viewerId };
      const previews = await loadChannelPreviews(db, () => youtubeFor(env, directory, work.viewerId), asked);
      return json(env, 200, { videos: Object.fromEntries([...previews].map(([id, videos]) => [id, videos.map((video) => video.videoId)])) });
    }
    if (body.step === "disconnect") {
      await directory.endExtension(token);
      return json(env, 200, {});
    }
    let known: boolean;
    if (body.step === "hidden" && typeof channelId === "string") {
      known = await directory.recordExtensionHide(token, channelId);
    } else {
      const status = EXTENSION_STATUSES.find((item) => item === body.status);
      if (body.step !== "report" || !status) return json(env, 400, { error: "bad_request" });
      known = await directory.reportExtensionRun(token, { status, checked: count(body.checked), hidden: count(body.hidden) });
    }
    return known ? json(env, 200, {}) : json(env, 401, { error: "token_invalid" });
  } catch (error) {
    console.error(`Extension: ${error instanceof Error ? error.message : String(error)}`);
    return json(env, 500, { error: "server_error" });
  }
});
