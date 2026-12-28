import { test } from "node:test";
import assert from "node:assert/strict";
import { createRestStore, createViewerDirectory } from "../supabase/functions/_shared/restStore.ts";

interface Call {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

function fakeFetch(responses: unknown[]) {
  const calls: Call[] = [];
  const fetchFn = async (url: string, init?: RequestInit) => {
    calls.push({
      method: init?.method ?? "GET",
      url,
      headers: init?.headers as Record<string, string>,
      body: init?.body ? JSON.parse(init.body as string) : undefined,
    });
    const next = responses.shift();
    return new Response(next === undefined ? "" : JSON.stringify(next), { status: 200 });
  };
  return { calls, fetchFn };
}

test("rest store sends service-role requests with the right filters", async () => {
  const { calls, fetchFn } = fakeFetch([
    [{ min_duration_seconds: 180, exclude_live: true, blocked_keywords: ["政論"] }],
    [{ video_id: "a" }, { video_id: "b" }],
    undefined,
    undefined,
  ]);
  const store = createRestStore({ url: "https://x.supabase.co/", serviceKey: "service", viewerId: "v1", fetchFn });

  assert.deepEqual(await store.getFilters(), { minDurationSeconds: 180, excludeLive: true, blockedKeywords: ["政論"] });
  assert.deepEqual(await store.getDailyPicks("2026-10-20", "2026-11-02"), ["a", "b"]);
  await store.replaceDailyPicks("2026-11-03", ["c"]);

  assert.equal(calls[0].url, "https://x.supabase.co/rest/v1/filter_settings?viewer_id=eq.v1&select=min_duration_seconds,exclude_live,blocked_keywords");
  assert.equal(calls[0].headers.authorization, "Bearer service");
  assert.equal(calls[1].url, "https://x.supabase.co/rest/v1/daily_picks?viewer_id=eq.v1&picked_on=gte.2026-10-20&picked_on=lte.2026-11-02&select=video_id");
  assert.equal(calls[2].method, "DELETE");
  assert.equal(calls[2].url, "https://x.supabase.co/rest/v1/daily_picks?viewer_id=eq.v1&picked_on=eq.2026-11-03");
  assert.deepEqual(calls[3].body, [{ viewer_id: "v1", picked_on: "2026-11-03", video_id: "c" }]);
});

test("upsertSources ignores or merges duplicates by YouTube ID", async () => {
  const row = { id: "1", kind: "channel", youtube_id: "UC1", title: "頻道", thumbnail_url: null, topic_slug: null, enabled: false, origin: "subscription", subscribed: true };
  const { calls, fetchFn } = fakeFetch([[row], [row]]);
  const store = createRestStore({ url: "https://x.supabase.co", serviceKey: "k", viewerId: "v1", fetchFn });
  const source = { kind: "channel" as const, youtubeId: "UC1", title: "頻道", thumbnailUrl: null, topicSlug: null, enabled: false, origin: "subscription" as const, subscribed: true };

  const [created] = await store.upsertSources([source], { ignoreExisting: true });
  await store.upsertSources([source]);
  assert.equal(created.youtubeId, "UC1");
  assert.equal(calls[0].url, "https://x.supabase.co/rest/v1/sources?on_conflict=viewer_id,youtube_id");
  assert.equal(calls[0].headers.prefer, "resolution=ignore-duplicates,return=representation");
  assert.equal(calls[1].headers.prefer, "resolution=merge-duplicates,return=representation");
});

test("finishRun marks runs with errors as partial", async () => {
  const { calls, fetchFn } = fakeFetch([undefined, undefined]);
  const store = createRestStore({ url: "https://x.supabase.co", serviceKey: "k", viewerId: "v1", fetchFn });
  const summary = { fetchedVideos: 1, playlists: [], errors: ["x"], notices: [], quotaUsed: 3, budgetExhausted: false, timeExhausted: false };
  await store.finishRun(7, { summary });
  await store.finishRun(8, { error: "boom" });
  assert.equal(calls[0].url, "https://x.supabase.co/rest/v1/sync_runs?viewer_id=eq.v1&id=eq.7");
  assert.equal((calls[0].body as { status: string }).status, "partial");
  assert.equal((calls[1].body as { status: string }).status, "failed");
});

test("every store request is limited to the viewer", async () => {
  const { calls, fetchFn } = fakeFetch(Array.from({ length: 20 }, () => []));
  const store = createRestStore({ url: "https://x.supabase.co", serviceKey: "k", viewerId: "v1", fetchFn });
  const source = { kind: "channel" as const, youtubeId: "UC1", title: "t", thumbnailUrl: null, topicSlug: null, enabled: false, origin: "manual" as const, subscribed: false };
  await store.getEnabledSources();
  await store.getAllSources();
  await store.getTopics();
  await store.getManagedPlaylists();
  await store.saveManagedPlaylist({ key: "daily", youtubePlaylistId: "PL", title: "t" });
  await store.getDailyPicks("a", "b");
  await store.replaceDailyPicks("a", ["x"]);
  await store.upsertSources([source]);
  await store.patchSources([{ id: "1", title: "t" }]);
  await store.failStaleRuns(new Date(0));
  await store.finishRun(1, { error: "x" });
  await store.startRun("cron").catch(() => undefined);
  assert.equal(calls.length, 13);
  for (const { method, url, body } of calls) {
    const rows = [body].flat() as { viewer_id?: string }[];
    assert.ok(method === "POST" ? rows.every((row) => row.viewer_id === "v1") : url.includes("viewer_id=eq.v1"), `${method} ${url}`);
  }
});

test("an invitation resolves to its viewer, or to null", async () => {
  const { calls, fetchFn } = fakeFetch([[{ viewer_id: "v1", viewer_name: "我", invited_by: "a@example.com" }], []]);
  const directory = createViewerDirectory({ url: "https://x.supabase.co", serviceKey: "k", fetchFn });
  assert.deepEqual(await directory.getYouTubeInvite("t"), { viewerId: "v1", viewerName: "我", invitedBy: "a@example.com" });
  assert.equal(await directory.getYouTubeInvite("old"), null);
  assert.deepEqual(calls[0].body, { p_token: "t" });
});

test("viewer directory: managers are matched by viewer and lower-case email", async () => {
  const { calls, fetchFn } = fakeFetch([[{ role: "owner" }], [], [{ id: "v1", name: "我", youtube_linked_at: null, youtube_channel_id: null, youtube_channel_title: null }], "token", [{ youtube_client: "web" }]]);
  const directory = createViewerDirectory({ url: "https://x.supabase.co", serviceKey: "k", fetchFn });
  assert.equal(await directory.managerRole("v1", "A+b@Example.com"), "owner");
  assert.equal(await directory.managerRole("v2", "a@example.com"), null);
  assert.deepEqual(await directory.listViewers(), [{ id: "v1", name: "我", linked: false, channelId: null, channelTitle: null }]);
  assert.deepEqual(await directory.getYouTubeLink("v1"), { refreshToken: "token", client: "web" });
  assert.equal(calls[0].url, "https://x.supabase.co/rest/v1/viewer_managers?viewer_id=eq.v1&email=eq.a%2Bb%40example.com&select=role");
});
