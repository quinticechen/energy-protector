// For the Chrome extension (extension/), which is not signed in: its token is the only proof, and it
// reaches nothing but this. { token, step: "work" } returns the channels YouTube should stop recommending;
// { step: "hidden", channelId } records one; { step: "report", status } says how a run ended.
import { corsHeaders, directoryFor, json, serveWithEnv } from "../_shared/edge.ts";
import { EXTENSION_STATUSES } from "../_shared/extension.ts";

serveWithEnv(async (req, env) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders(env) });
  if (req.method !== "POST") return json(env, 405, { error: "method_not_allowed" });
  const body = ((await req.json().catch(() => null)) ?? {}) as { token?: unknown; step?: unknown; channelId?: unknown; status?: unknown };
  const { token, channelId } = body;
  if (typeof token !== "string" || !token) return json(env, 401, { error: "token_invalid" });
  const directory = directoryFor(env);
  try {
    if (body.step === "work") {
      const work = await directory.getExtensionWork(token);
      return work ? json(env, 200, work) : json(env, 401, { error: "token_invalid" });
    }
    let known: boolean;
    if (body.step === "hidden" && typeof channelId === "string") {
      known = await directory.recordExtensionHide(token, channelId);
    } else {
      const status = EXTENSION_STATUSES.find((item) => item === body.status);
      if (body.step !== "report" || !status) return json(env, 400, { error: "bad_request" });
      known = await directory.reportExtensionRun(token, status);
    }
    return known ? json(env, 200, {}) : json(env, 401, { error: "token_invalid" });
  } catch (error) {
    console.error(`Extension: ${error instanceof Error ? error.message : String(error)}`);
    return json(env, 500, { error: "server_error" });
  }
});
