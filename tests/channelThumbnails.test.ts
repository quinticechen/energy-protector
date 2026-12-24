import { test } from "node:test";
import assert from "node:assert/strict";
import { fillMissingThumbnails } from "../supabase/functions/_shared/channelThumbnails.ts";
import { createYouTubeClient } from "../supabase/functions/_shared/youtubeClient.ts";
import { channelSource, FakeStore, FakeYouTube, seriesSource } from "./fakes.ts";

function setup() {
  const yt = new FakeYouTube();
  for (const id of ["UCa", "UCb", "UCc"]) yt.channels.set(id, { id, title: id, thumbnailUrl: `new-${id}` });
  const store = new FakeStore();
  store.sources = [
    channelSource("1", "UCa", "health"),
    { ...channelSource("2", "UCb", "health"), thumbnailUrl: "kept" },
    channelSource("3", "UCgone", "health"),
    seriesSource("4", "PLshow", "好劇"),
    channelSource("5", "UCc", "health"),
  ];
  return { yt, store };
}

test("only missing channel thumbnails are filled; deleted channels stay empty", async () => {
  const { yt, store } = setup();
  assert.equal(await fillMissingThumbnails(yt, store), 2);
  assert.deepEqual(store.sources.map((source) => source.thumbnailUrl), ["new-UCa", "kept", null, null, "new-UCc"]);
});

test("the limit counts filled channels, so deleted ones never block the rest", async () => {
  const { yt, store } = setup();
  assert.equal(await fillMissingThumbnails(yt, store, 1), 1);
  assert.equal(await fillMissingThumbnails(yt, store, 1), 1);
  assert.equal(await fillMissingThumbnails(yt, store, 1), 0);
});

test("channels are requested 50 at a time", async () => {
  const sizes: number[] = [];
  const yt = createYouTubeClient({
    accessToken: "test",
    fetchFn: async (input) => {
      const ids = new URL(String(input)).searchParams.get("id")?.split(",") ?? [];
      sizes.push(ids.length);
      return Response.json({ items: ids.map((id) => ({ id, snippet: { title: id, thumbnails: { default: { url: `t-${id}` } } } })) });
    },
  });
  const channels = await yt.listChannels(Array.from({ length: 120 }, (_, i) => `UC${i}`));
  assert.deepEqual(sizes, [50, 50, 20]);
  assert.equal(channels[119].thumbnailUrl, "t-UC119");
  assert.equal(yt.quotaUsed(), 3);
});
