import { test } from "node:test";
import assert from "node:assert/strict";
import { refreshSources, type RefreshedSource } from "../supabase/functions/_shared/dataRetention.ts";
import { createRestStore } from "../supabase/functions/_shared/restStore.ts";
import type { Source } from "../supabase/functions/_shared/types.ts";
import { channelSource, FakeYouTube, seriesSource } from "./fakes.ts";

const NOW = new Date("2027-01-10T00:00:00Z");

function storeWith(due: Source[]) {
  const asked: Date[] = [];
  const saved: RefreshedSource[][] = [];
  return {
    asked,
    saved,
    getSourcesReadBefore: async (time: Date) => {
      asked.push(time);
      return due;
    },
    refreshSources: async (sources: RefreshedSource[]) => void saved.push(sources),
  };
}

test("names and pictures are read again after a week; what YouTube no longer returns is left to expire", async () => {
  const yt = new FakeYouTube();
  yt.channels.set("UCa", { id: "UCa", title: "New name", thumbnailUrl: "new" });
  yt.setPlaylist("PLshow", [], "New show");
  const store = storeWith([channelSource("1", "UCa", "health"), channelSource("2", "UCgone", "health"), seriesSource("3", "PLshow", "x"), seriesSource("4", "PLgone", "x")]);
  assert.equal(await refreshSources(yt, store, NOW), 2);
  assert.equal(store.asked[0].toISOString(), "2027-01-03T00:00:00.000Z");
  assert.deepEqual(store.saved, [[{ id: "1", title: "New name", thumbnailUrl: "new" }, { id: "3", title: "New show", thumbnailUrl: null }]]);
});

test("nothing due costs nothing", async () => {
  const yt = new FakeYouTube();
  const store = storeWith([]);
  assert.equal(await refreshSources(yt, store, NOW), 0);
  assert.equal(yt.quotaUsed(), 0);
  assert.deepEqual(store.saved, []);
});

test("the database store asks and saves for its own viewer only", async () => {
  const calls: { url: string; body: unknown }[] = [];
  const store = createRestStore({
    url: "https://x.supabase.co",
    serviceKey: "k",
    viewerId: "v1",
    fetchFn: async (url, init) => {
      calls.push({ url, body: init?.body ? JSON.parse(init.body as string) : null });
      return new Response(init?.method === "GET" ? "[]" : null, { status: init?.method === "GET" ? 200 : 204 });
    },
  });
  await store.getSourcesReadBefore(NOW);
  await store.refreshSources([{ id: "1", title: "t", thumbnailUrl: null }]);
  assert.match(calls[0].url, /sources\?viewer_id=eq\.v1&refreshed_at=lt\.2027-01-10T00%3A00%3A00\.000Z&/);
  assert.deepEqual(calls[1].body, { p_viewer_id: "v1", p_sources: [{ id: "1", title: "t", thumbnail_url: null }] });
});
