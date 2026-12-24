// Adds a whitelist source from a pasted YouTube link. Managers of the viewer only.
import { corsHeaders, directoryFor, isManagerRequest, json, NotLinkedError, serveWithEnv, storeFor, viewerIdOf, youtubeFor } from "../_shared/edge.ts";
import { resolveSource } from "../_shared/resolveSource.ts";

interface AddSourceBody {
  viewerId?: unknown;
  url?: unknown;
  topicSlug?: unknown;
}

serveWithEnv(async (req, env) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders(env) });
  if (req.method !== "POST") return json(env, 405, { error: "method_not_allowed" });

  const body = (await req.json().catch(() => ({}))) as AddSourceBody;
  const viewerId = viewerIdOf(body);
  if (!viewerId) return json(env, 400, { error: "viewer_required" });
  const directory = directoryFor(env);
  if (!(await isManagerRequest(req, env, directory, viewerId))) return json(env, 401, { error: "unauthorized" });
  const store = storeFor(env, viewerId);

  if (typeof body.url !== "string") return json(env, 400, { error: "invalid_url" });
  const topicSlug = typeof body.topicSlug === "string" && body.topicSlug ? body.topicSlug : null;

  try {
    const resolved = await resolveSource(await youtubeFor(env, directory, viewerId), body.url);
    if (!resolved.ok) return json(env, resolved.error === "invalid_url" ? 400 : 404, { error: resolved.error });

    const isChannel = resolved.source.kind === "channel";
    if (isChannel && !topicSlug) return json(env, 400, { error: "topic_required", source: resolved.source });

    const topic = isChannel ? topicSlug : null;
    // An existing source (e.g. an imported subscription) keeps its origin and subscription status.
    const existing = (await store.getAllSources()).find((item) => item.youtubeId === resolved.source.youtubeId);
    let source;
    if (existing) {
      await store.patchSources([{ id: existing.id, topicSlug: topic, enabled: true }]);
      source = { ...existing, topicSlug: topic, enabled: true };
    } else {
      [source] = await store.upsertSources([
        { ...resolved.source, topicSlug: topic, enabled: true, origin: "manual", subscribed: false },
      ]);
    }
    return json(env, 200, { source });
  } catch (error) {
    if (error instanceof NotLinkedError) return json(env, 409, { error: "not_linked" });
    return json(env, 500, { error: "server_error", message: error instanceof Error ? error.message : String(error) });
  }
});
