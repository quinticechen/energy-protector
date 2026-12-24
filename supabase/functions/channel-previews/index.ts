// Newest videos of a viewer's own channels, for reviewing labels of channels never watched. Managers only.
import { corsHeaders, directoryFor, isManagerRequest, json, NotLinkedError, serveWithEnv, viewerIdOf, youtubeFor } from "../_shared/edge.ts";
import { isChannelId, loadChannelPreviews, MAX_PREVIEW_CHANNELS } from "../_shared/channelPreviews.ts";
import { databaseRequest, type LabelDatabase } from "../_shared/labelData.ts";

serveWithEnv(async (req, env) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders(env) });
  if (req.method !== "POST") return json(env, 405, { error: "method_not_allowed" });

  const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const viewerId = viewerIdOf(body);
  if (!viewerId) return json(env, 400, { error: "viewer_required" });
  const directory = directoryFor(env);
  if (!(await isManagerRequest(req, env, directory, viewerId))) return json(env, 401, { error: "unauthorized" });
  const requested = Array.isArray(body.channelIds) ? body.channelIds.filter(isChannelId).slice(0, MAX_PREVIEW_CHANNELS) : [];
  if (requested.length === 0) return json(env, 200, { previews: {} });

  try {
    const db: LabelDatabase = { url: env.supabaseUrl, serviceKey: env.serviceKey, viewerId };
    // Only the viewer's own channels, so nobody can spend the quota on others.
    const own = await databaseRequest<{ youtube_id: string }[]>(
      db,
      "GET",
      `sources?select=youtube_id&kind=eq.channel&viewer_id=eq.${encodeURIComponent(viewerId)}&youtube_id=in.(${requested.join(",")})`,
    );
    const previews = await loadChannelPreviews(db, () => youtubeFor(env, directory, viewerId), own.map((row) => row.youtube_id));
    return json(env, 200, { previews: Object.fromEntries(previews) });
  } catch (error) {
    if (error instanceof NotLinkedError) return json(env, 409, { error: "not_linked" });
    console.error(`Channel previews: ${String(error)}`);
    return json(env, 500, { error: "server_error" });
  }
});
