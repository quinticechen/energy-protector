// Runs among YouTube's own scripts, and only does something when runner.js asks. It lets YouTube's app send
// the feedback, as its menu does, so no cookie or sign-in data is ever read here.
// How YouTube takes the command was learned from github.com/Bates-Solutions/youtube-dont-recommend (MIT).
(() => {
  const WAIT_MS = 15_000;
  const waiting = new Map();
  const originalFetch = window.fetch;

  async function bodyOf(input, init) {
    const source = init?.body ? new Response(init.body) : input instanceof Request ? input.clone() : new Response("");
    const bytes = new Uint8Array(await source.arrayBuffer());
    // YouTube compresses what it sends.
    if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return new TextDecoder().decode(bytes);
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
  }

  window.fetch = async function (input, init) {
    if (waiting.size === 0) return originalFetch.apply(this, arguments);
    const url = String(input instanceof Request ? input.url : input);
    if (!url.includes("/youtubei/v1/feedback")) return originalFetch.apply(this, arguments);
    const body = await bodyOf(input, init).catch(() => "");
    const response = await originalFetch.apply(this, arguments);
    for (const [token, finish] of waiting) {
      if (!body.includes(token)) continue;
      response
        .clone()
        .json()
        .then((answer) => finish(answer.feedbackResponses?.some((item) => item.isProcessed) === true))
        .catch(() => finish(false));
    }
    return response;
  };

  document.addEventListener("handpicked:hide", (event) => {
    const token = String(event.detail);
    const finish = (ok) => {
      if (!waiting.delete(token)) return;
      clearTimeout(timer);
      document.dispatchEvent(new CustomEvent("handpicked:hidden", { detail: JSON.stringify({ token, ok }) }));
    };
    const timer = setTimeout(() => finish(false), WAIT_MS);
    waiting.set(token, finish);
    try {
      const app = document.querySelector("ytd-app");
      const command = {
        commandMetadata: { webCommandMetadata: { sendPost: true, apiUrl: "/youtubei/v1/feedback" } },
        feedbackEndpoint: { feedbackToken: token },
      };
      app.dispatchEvent(
        new CustomEvent("yt-action", {
          bubbles: true,
          composed: true,
          detail: { actionName: "yt-service-request", args: [app, command], optionalAction: false, returnValue: [] },
        }),
      );
    } catch {
      finish(false);
    }
  });
})();
