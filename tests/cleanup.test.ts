import { test } from "node:test";
import assert from "node:assert/strict";
import { runCleanup, type CleanupAction, type CleanupStore } from "../supabase/functions/_shared/cleanup.ts";
import { CONSENT_VERSION, parseConsent } from "../supabase/functions/_shared/consent.ts";
import { createRestStore, createViewerDirectory } from "../supabase/functions/_shared/restStore.ts";
import { createYouTubeClient, YouTubeError } from "../supabase/functions/_shared/youtubeClient.ts";
import { FakeYouTube } from "./fakes.ts";

const dislike = (targetId: string): CleanupAction => ({ kind: "dislike", targetId, channelId: "UC1" });
const unsubscribe = (channelId: string): CleanupAction => ({ kind: "unsubscribe", targetId: channelId, channelId });

function fakeStore(work: CleanupAction[]) {
  const recorded: string[] = [];
  const store: CleanupStore = {
    nextCleanup: async (limit) => work.slice(0, limit),
    recordCleanup: async (action, result) => void recorded.push(`${action.kind} ${action.targetId} ${result}`),
  };
  return { store, recorded };
}

function answers(...replies: [number, unknown?][]) {
  const requests: string[] = [];
  const fetchFn = async (url: string, init?: RequestInit) => {
    requests.push(`${init?.method} ${url.replace("https://www.googleapis.com/youtube/v3/", "")}${init?.body ? ` ${init.body as string}` : ""}`);
    const [status, body] = replies.shift() ?? [204];
    return new Response(status === 204 ? null : JSON.stringify(body), { status });
  };
  return { requests, fetchFn };
}

test("cleanup unsubscribes and dislikes, and records each action", async () => {
  const yt = new FakeYouTube();
  yt.channels.set("UC1", { id: "UC1", title: "AI 短劇", thumbnailUrl: null });
  const { store, recorded } = fakeStore([unsubscribe("UC1"), unsubscribe("UCgone"), dislike("a"), dislike("b")]);
  const summary = await runCleanup({ yt, store, dailyLimit: 3, timeBudgetMs: 1000 });
  assert.deepEqual(summary, { disliked: 1, unsubscribed: 1, skipped: 1, error: null });
  assert.deepEqual(yt.writes, ["unsubscribe UC1", "dislike a"]);
  assert.deepEqual(recorded, ["unsubscribe UC1 done", "unsubscribe UCgone skipped", "dislike a done"]);
});

test("a removed video is skipped for good, an unknown error is tried again later", async () => {
  const yt = new FakeYouTube();
  yt.failing.set("removed", new YouTubeError(404, "videoNotFound", "gone"));
  yt.failing.set("odd", new YouTubeError(500, "backendError", "boom"));
  const { store, recorded } = fakeStore([dislike("removed"), dislike("odd"), dislike("a")]);
  assert.deepEqual(await runCleanup({ yt, store, dailyLimit: 9, timeBudgetMs: 1000 }), { disliked: 1, unsubscribed: 0, skipped: 1, error: "boom" });
  assert.deepEqual(recorded, ["dislike removed skipped", "dislike a done"]);
});

test("cleanup stops at the quota limit, after repeated failures and when time is up", async () => {
  const yt = new FakeYouTube();
  yt.failing.set("quota", new YouTubeError(403, "quotaExceeded", "quota"));
  for (const id of ["x", "y", "z"]) yt.failing.set(id, new YouTubeError(500, null, "boom"));
  const quota = fakeStore([dislike("quota"), dislike("a")]);
  assert.equal((await runCleanup({ yt, store: quota.store, dailyLimit: 9, timeBudgetMs: 1000 })).error, "quota");
  const failing = fakeStore([dislike("x"), dislike("y"), dislike("z"), dislike("a")]);
  await runCleanup({ yt, store: failing.store, dailyLimit: 9, timeBudgetMs: 1000 });
  let now = 0;
  const slow = fakeStore([dislike("b"), dislike("c")]);
  await runCleanup({ yt, store: slow.store, dailyLimit: 9, timeBudgetMs: 15, clock: () => (now += 10) });
  assert.deepEqual(yt.writes, ["dislike b"]);
});

test("the YouTube client rates and unsubscribes by subscription ID", async () => {
  const { requests, fetchFn } = answers([204], [200, { items: [{ id: "sub-1" }] }], [204], [200, {}]);
  const yt = createYouTubeClient({ accessToken: "t", fetchFn });
  await yt.dislikeVideo("v1");
  assert.equal(await yt.unsubscribe("UC1"), true);
  assert.equal(await yt.unsubscribe("UC2"), false);
  assert.deepEqual(requests, [
    "POST videos/rate?id=v1&rating=dislike",
    "GET subscriptions?part=id&mine=true&forChannelId=UC1",
    "DELETE subscriptions?id=sub-1",
    "GET subscriptions?part=id&mine=true&forChannelId=UC2",
  ]);
  assert.equal(yt.quotaUsed(), 102);
});

test("only a complete consent to the current text counts", () => {
  const consent = { version: CONSENT_VERSION, dislike: true, unsubscribe: false, hide: false };
  assert.deepEqual(parseConsent({ ...consent, extra: 1 }), consent);
  for (const value of [undefined, null, "yes", {}, { ...consent, version: "old" }, { ...consent, dislike: "true" }, { version: CONSENT_VERSION, dislike: true, unsubscribe: true }]) {
    assert.equal(parseConsent(value), null);
  }
});

test("the store asks for one viewer's work and sends the consent with the token", async () => {
  const { requests, fetchFn } = answers([200, [{ kind: "dislike", target_id: "v1", channel_id: "UC1" }]]);
  const options = { url: "https://db.test", serviceKey: "k", fetchFn };
  const store = createRestStore({ ...options, viewerId: "me" });
  assert.deepEqual(await store.nextCleanup(40), [dislike("v1")]);
  assert.match(requests[0], /rpc\/next_cleanup \{"p_viewer_id":"me","p_daily_limit":40\}$/);
  await store.recordCleanup(dislike("v1"), "done");
  assert.match(requests[1], /"viewer_id":"me","kind":"dislike","target_id":"v1","channel_id":"UC1","result":"done"/);

  const directory = createViewerDirectory(options);
  const channel = { refreshToken: "r", channelId: "UC", channelTitle: "t" };
  await directory.linkYouTube("me", "desktop", channel);
  assert.doesNotMatch(requests[2], /p_consent/);
  await directory.linkYouTube("me", "web", channel, { version: "v", dislike: true, unsubscribe: false, hide: true, givenThrough: "invite", requestedBy: "a@example.com" });
  assert.match(requests[3], /"p_consent":\{"version":"v","dislike":true,"unsubscribe":false,"hide":true,"givenThrough":"invite","requestedBy":"a@example.com"\}/);
});
