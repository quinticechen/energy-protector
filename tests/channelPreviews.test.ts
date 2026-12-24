import { test } from "node:test";
import assert from "node:assert/strict";
import { loadChannelPreviews } from "../supabase/functions/_shared/channelPreviews.ts";
import { createYouTubeClient, YouTubeError } from "../supabase/functions/_shared/youtubeClient.ts";

const id = (name: string) => `UC${name.padEnd(22, "0")}`;
const video = (title: string) => ({ videoId: `v-${title}`, title });

function database(stored: unknown[]) {
  const written: { channel_id: string; videos: unknown[] }[] = [];
  const urls: string[] = [];
  const fetchFn = async (url: string, init?: RequestInit) => {
    urls.push(url);
    if (init?.method !== "POST") return new Response(JSON.stringify(stored));
    written.push(...JSON.parse(init.body as string));
    return new Response(null, { status: 201 });
  };
  return { db: { url: "https://x.supabase.co", serviceKey: "k", viewerId: "v", fetchFn }, written, urls };
}

test("previews: stored ones cost nothing; missing ones are fetched once and stored", async () => {
  const { db, written, urls } = database([{ channel_id: id("a"), videos: [video("old")] }]);
  const asked: string[] = [];
  const youtube = async () => ({
    listRecentVideos: async (channelId: string) => {
      asked.push(channelId);
      if (channelId === id("none")) throw new YouTubeError(404, "playlistNotFound", "x");
      if (channelId === id("quota")) throw new YouTubeError(403, "quotaExceeded", "x");
      return [video("new")];
    },
  });
  const previews = await loadChannelPreviews(db, youtube, [id("a"), id("b"), id("b"), id("none"), id("quota"), "bad),x"], new Date("2026-12-31T00:00:00Z"));
  assert.deepEqual(asked.sort(), [id("b"), id("none"), id("quota")].sort());
  assert.deepEqual([previews.get(id("a")), previews.get(id("b")), previews.get(id("none"))], [[video("old")], [video("new")], []]);
  // A failure is not stored, so it is tried again.
  assert.equal(previews.has(id("quota")), false);
  assert.deepEqual(written.map((row) => row.channel_id).sort(), [id("b"), id("none")].sort());
  assert.ok(urls[0].includes("fetched_at=gte.2026-12-01") && !urls[0].includes("bad"));
});

test("previews: YouTube is not opened when everything is stored", async () => {
  const { db } = database([{ channel_id: id("a"), videos: [] }]);
  await loadChannelPreviews(db, () => assert.fail("not needed"), [id("a")]);
});

test("previews: the newest uploads come from the uploads playlist", async () => {
  let asked = "";
  const yt = createYouTubeClient({
    accessToken: "t",
    fetchFn: async (url) => {
      asked = url;
      return new Response(JSON.stringify({ items: [{ snippet: { title: "T", resourceId: { videoId: "V" } } }] }));
    },
  });
  assert.deepEqual(await yt.listRecentVideos(id("a"), 4), [{ videoId: "V", title: "T" }]);
  assert.ok(asked.includes(`playlistId=UU${id("a").slice(2)}`) && asked.includes("maxResults=4"));
});
