// Runs in the one YouTube tab that background.js opened. Reads YouTube pages with the viewer's own sign-in,
// finds each channel among the recommendations and asks YouTube not to recommend it.
// void: Chrome would otherwise wait for the end, and report the closed tab as an error.
void (async () => {
  const { initialData, recommendations, isSignedIn } = globalThis.HandpickedYouTube;
  /** Nobody needs this to be fast, and YouTube should not be flooded. */
  const PAUSE_MS = 15_000;
  const MAX_FAILURES = 3;

  const ask = (message) => chrome.runtime.sendMessage(message);
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const read = async (path) => {
    const response = await fetch(path, { credentials: "same-origin" });
    if (!response.ok) throw new Error(`YouTube answered ${response.status}`);
    return response.text();
  };

  /** Asks YouTube's app; true once YouTube confirmed it. */
  const hide = (token) =>
    new Promise((resolve) => {
      const listen = (event) => {
        const result = JSON.parse(event.detail);
        if (result.token !== token) return;
        document.removeEventListener("handpicked:hidden", listen);
        resolve(result.ok === true);
      };
      document.addEventListener("handpicked:hidden", listen);
      document.dispatchEvent(new CustomEvent("handpicked:hide", { detail: token }));
    });

  async function run() {
    const accounts = await ask({ type: "accounts" });
    if (!accounts) return null;
    const home = await read("/");
    if (!isSignedIn(home)) return "signed_out";
    // Never act on another account, such as the manager's own.
    const settings = await read("/account_advanced");
    const account = accounts.find((item) => settings.includes(item.accountId));
    if (!account) return "wrong_account";
    const job = await ask({ type: "account", viewerId: account.viewerId });
    if (!job) return null;

    const open = new Map(job.channels.map((channel) => [channel.channelId, channel]));
    let offered = 0;
    let failures = 0;
    /** Handles a card if its channel is open. False when YouTube keeps refusing. */
    const handle = async (card) => {
      if (!open.has(card.channelId)) return true;
      if (await hide(card.token)) {
        failures = 0;
        open.delete(card.channelId);
        await ask({ type: "hidden", channelId: card.channelId });
      } else failures += 1;
      await sleep(PAUSE_MS);
      return failures < MAX_FAILURES;
    };

    const homeCards = recommendations(initialData(home));
    offered += homeCards.length;
    for (const card of homeCards) if (!(await handle(card))) return "youtube_changed";

    for (const { channelId, videoIds } of job.channels.slice(0, job.limit)) {
      // Reading a page does not play the video, so it does not count as watched.
      for (const videoId of videoIds) {
        if (!open.has(channelId)) break;
        const cards = recommendations(initialData(await read(`/watch?v=${encodeURIComponent(videoId)}`)));
        offered += cards.length;
        const card = cards.find((item) => item.channelId === channelId);
        if (!card) await sleep(PAUSE_MS);
        else if (!(await handle(card))) return "youtube_changed";
      }
      await ask({ type: "tried", channelId, found: !open.has(channelId) });
    }
    return offered === 0 ? "youtube_changed" : "ok";
  }

  const status = await run().catch((error) => {
    console.warn("Handpicked:", error);
    return "failed";
  });
  if (status) await ask({ type: "finished", status });
})();
