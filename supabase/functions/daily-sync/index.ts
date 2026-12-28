// Daily sync. Called by pg_cron (x-cron-secret header) or by the admin UI.
// Body { "viewerId" } updates one viewer; without it (cron only) every linked viewer gets a run of
// their own, because one function call is too short for several.
// { "viewerId", "only": "subscriptions" } syncs just the subscriptions (cheap; not logged as a run).
import {
  cleanupFor,
  corsHeaders,
  directoryFor,
  isManagerRequest,
  json,
  NotLinkedError,
  serveWithEnv,
  sendAlert,
  storeFor,
  viewerIdOf,
  youtubeFor,
  type EdgeEnv,
} from "../_shared/edge.ts";
import { fillMissingThumbnails } from "../_shared/channelThumbnails.ts";
import { refreshSources } from "../_shared/dataRetention.ts";
import { runSubscriptionSync, type SubscriptionSyncSummary } from "../_shared/subscriptionSync.ts";
import { runSync } from "../_shared/syncJob.ts";
import { YouTubeError } from "../_shared/youtubeClient.ts";

// Edge Functions are killed at 150 s; stop writing well before that so the run is recorded.
const TIME_BUDGET_MS = 110_000;
// The cleanup of 不推薦 channels uses what the playlists left of this.
const CLEANUP_DEADLINE_MS = 130_000;
// One database write each; the rest follow on later runs.
const MAX_THUMBNAILS = 50;
const STALE_RUN_MS = 10 * 60_000;
const RELINK_HINT = "請到網站的「觀看者」頁，按「重新連結 YouTube」。";

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Starts one run per linked viewer and waits for them. */
async function runAll(env: EdgeEnv, viewerIds: string[]): Promise<{ viewerId: string; ok: boolean }[]> {
  return Promise.all(
    viewerIds.map(async (viewerId) => {
      try {
        const response = await fetch(`${env.supabaseUrl}/functions/v1/daily-sync`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-cron-secret": env.cronSecret },
          body: JSON.stringify({ viewerId }),
        });
        if (!response.ok) console.error(`Run of ${viewerId} failed: ${response.status}`);
        return { viewerId, ok: response.ok };
      } catch (error) {
        console.error(`Run of ${viewerId} failed: ${describe(error)}`);
        return { viewerId, ok: false };
      }
    }),
  );
}

serveWithEnv(async (req, env) => {
  const startedAt = Date.now();
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders(env) });
  if (req.method !== "POST") return json(env, 405, { error: "method_not_allowed" });

  const directory = directoryFor(env);
  const isCron = req.headers.get("x-cron-secret") === env.cronSecret;
  const body = (await req.json().catch(() => ({}))) as { viewerId?: unknown; only?: unknown };
  const viewerId = viewerIdOf(body);
  if (!isCron) {
    if (!viewerId) return json(env, 400, { error: "viewer_required" });
    if (!(await isManagerRequest(req, env, directory, viewerId))) return json(env, 401, { error: "unauthorized" });
  }
  if (!viewerId) {
    // Before the runs, so that a viewer whose permission is long gone is not tried again.
    await directory.purgeExpiredYouTubeData().catch(async (error: unknown) => {
      console.error(`Purge: ${describe(error)}`);
      await sendAlert(env, "Handpicked：過期的 YouTube 資料沒有刪除", [describe(error)]);
    });
  }
  const linked = (await directory.listViewers()).filter((viewer) => viewer.linked);
  if (!viewerId) return json(env, 200, { runs: await runAll(env, linked.map((viewer) => viewer.id)) });

  const viewer = linked.find((item) => item.id === viewerId);
  if (!viewer) return json(env, 409, { error: "not_linked" });
  const store = storeFor(env, viewerId);
  if (body.only === "subscriptions") {
    try {
      const subscriptions = await runSubscriptionSync(await youtubeFor(env, directory, viewerId), store);
      return json(env, 200, { subscriptions });
    } catch (error) {
      return json(env, 500, { error: describe(error) });
    }
  }

  await store.failStaleRuns(new Date(Date.now() - STALE_RUN_MS));
  const runId = await store.startRun(isCron ? "cron" : "manual");
  try {
    const yt = await youtubeFor(env, directory, viewerId);
    const ownChannel = viewer.channelId ? await yt.getChannel({ id: viewer.channelId }).catch(() => null) : null;
    await directory.recordYouTubeAccess(viewerId, false, ownChannel?.title).catch((error: unknown) => console.error(`Access: ${describe(error)}`));
    // Subscriptions first, so unsubscribed channels are already disabled for this run.
    let subscriptions: SubscriptionSyncSummary | null = null;
    let subscriptionError: string | null = null;
    try {
      subscriptions = await runSubscriptionSync(yt, store);
    } catch (error) {
      subscriptionError = `同步訂閱失敗：${describe(error)}`;
    }
    const summary = await runSync({
      yt,
      store,
      now: new Date(),
      timeZone: env.timeZone,
      // All viewers share one daily quota.
      quotaBudget: Math.floor(env.quotaBudget / linked.length),
      timeBudgetMs: TIME_BUDGET_MS,
    });
    summary.subscriptions = subscriptions;
    if (subscriptionError) summary.errors.unshift(subscriptionError);
    await store.finishRun(runId, { summary });
    // After the run is recorded: the problems of these steps must not make the playlists look failed.
    await refreshSources(yt, store, new Date()).catch((error: unknown) => console.error(`Refresh: ${describe(error)}`));
    await cleanupFor(env, directory, viewerId, CLEANUP_DEADLINE_MS - (Date.now() - startedAt))
      .then((cleanup) => cleanup.error && console.error(`Cleanup: ${cleanup.error}`))
      .catch((error: unknown) => console.error(`Cleanup: ${describe(error)}`));
    // Cosmetic, so it runs last and never fails the run.
    await fillMissingThumbnails(yt, store, MAX_THUMBNAILS).catch((error: unknown) => console.error(`Thumbnails: ${describe(error)}`));
    if (summary.errors.length > 0) {
      await sendAlert(env, `Handpicked（${viewer.name}）：更新時有 ${summary.errors.length} 個問題`, summary.errors);
    }
    return json(env, 200, { runId, ...summary });
  } catch (error) {
    const message = describe(error);
    await store.finishRun(runId, { error: message });
    const denied = error instanceof YouTubeError && error.reason === "invalid_grant";
    if (denied) await directory.recordYouTubeAccess(viewerId, true).catch((failure: unknown) => console.error(`Access: ${describe(failure)}`));
    const relink = denied || error instanceof NotLinkedError;
    await sendAlert(env, relink ? `Handpicked（${viewer.name}）：YouTube 授權失效，請重新連結` : `Handpicked（${viewer.name}）：每日更新失敗`, [
      message,
      ...(relink ? ["", RELINK_HINT] : []),
    ]);
    return json(env, 500, { runId, error: message });
  }
});
