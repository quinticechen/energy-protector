import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { EXTENSION_STATUSES } from "../supabase/functions/_shared/extension.ts";

interface YouTubeData {
  initialData(html: string): unknown;
  recommendations(data: unknown): { channelId: string; token: string }[];
  isSignedIn(html: string): boolean;
}
const read = (path: string) => readFileSync(new URL(`../extension/${path}`, import.meta.url), "utf8");
const context = vm.createContext({});
vm.runInContext(read("youtube-data.js"), context);
const youtube = (context as { HandpickedYouTube: YouTubeData }).HandpickedYouTube;
/** Values from the other context have other prototypes. */
const plain = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown;

const A = `UC${"a".repeat(22)}`;
const B = `UC${"b".repeat(22)}`;

function menuItem(icon: string, token: string) {
  const undo = { buttonRenderer: { icon: { iconType: "REMOVE" }, command: { feedbackEndpoint: { feedbackToken: `${token}-undo` } } } };
  return {
    listItemViewModel: {
      leadingImage: { sources: [{ clientResource: { imageName: icon } }] },
      rendererContext: { commandContext: { onTap: { innertubeCommand: { feedbackEndpoint: { feedbackToken: token, actions: [undo] } } } } },
    },
  };
}
const lockup = (channels: string[], items: unknown[]) => ({
  lockupViewModel: { image: channels.map((browseId) => ({ browseEndpoint: { browseId } })), menu: { listItems: items } },
});

test("the extension takes 'don't recommend channel' of each card, not the other items or undo", () => {
  const data = {
    contents: [
      lockup([A], [menuItem("NOT_INTERESTED", "token-not-interested"), menuItem("REMOVE", "token-hide-a")]),
      { compactVideoRenderer: { byline: { browseEndpoint: { browseId: B } }, items: [{ icon: { iconType: "REMOVE" }, serviceEndpoint: { feedbackEndpoint: { feedbackToken: "token-hide-b" } } }] } },
    ],
  };
  const html = `<script>var ytInitialData = ${JSON.stringify(data)};</script><script>x</script>`;
  assert.deepEqual(plain(youtube.recommendations(youtube.initialData(html))), [
    { channelId: A, token: "token-hide-a" },
    { channelId: B, token: "token-hide-b" },
  ]);
});

test("cards without the option, of several channels or with an odd token are left alone", () => {
  const cards = [lockup([A], [menuItem("NOT_INTERESTED", "token-other")]), lockup([A, B], [menuItem("REMOVE", "token-shared")]), lockup([], [menuItem("REMOVE", "token-nobody")]), lockup([A], [menuItem("REMOVE", "<bad token>")])];
  assert.deepEqual(plain(youtube.recommendations(cards)), []);
  assert.equal(youtube.initialData("<html>no data</html>"), null);
  assert.deepEqual(plain(youtube.recommendations(null)), []);
  assert.equal(youtube.isSignedIn('{"LOGGED_IN":true}'), true);
  assert.equal(youtube.isSignedIn('{"LOGGED_IN":false}'), false);
});

test("the extension's texts exist in both languages for every status", () => {
  const [zh, en] = ["zh_TW", "en"].map((code) => Object.keys(JSON.parse(read(`_locales/${code}/messages.json`)) as object));
  assert.deepEqual(zh, en);
  for (const status of EXTENSION_STATUSES) assert.ok(zh.includes(`status_${status}`), status);
});
