// Works on the viewer's 不推薦 channels now instead of with the next daily-sync. Body { viewerId }; managers only.
// What it may do depends on the consent stored when the account was linked.
import { cleanupFor, corsHeaders, directoryFor, isManagerRequest, json, NotLinkedError, serveWithEnv, viewerIdOf } from "../_shared/edge.ts";

const TIME_BUDGET_MS = 100_000;

serveWithEnv(async (req, env) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders(env) });
  if (req.method !== "POST") return json(env, 405, { error: "method_not_allowed" });
  const directory = directoryFor(env);
  const viewerId = viewerIdOf(await req.json().catch(() => null));
  if (!viewerId) return json(env, 400, { error: "viewer_required" });
  if (!(await isManagerRequest(req, env, directory, viewerId))) return json(env, 401, { error: "unauthorized" });
  try {
    return json(env, 200, await cleanupFor(env, directory, viewerId, TIME_BUDGET_MS));
  } catch (error) {
    if (error instanceof NotLinkedError) return json(env, 409, { error: "not_linked" });
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Cleanup failed: ${message}`);
    return json(env, 500, { error: "server_error", message });
  }
});
