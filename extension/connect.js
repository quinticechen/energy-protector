// On the Handpicked site: passes the page's requests to the extension. Only this site's own page is heard.
(() => {
  const reply = (message) => window.postMessage({ source: "handpicked-extension", ...message }, window.location.origin);

  window.addEventListener("message", (event) => {
    if (event.source !== window || event.origin !== window.location.origin || event.data?.source !== "handpicked-page") return;
    // After an update of the extension, the copy of this script from before cannot reach it any more.
    if (!chrome.runtime?.id) return;
    const { type, token } = event.data;
    if (type === "ping") reply({ type: "pong", version: chrome.runtime.getManifest().version });
    if (type === "connections") {
      chrome.runtime
        .sendMessage({ type })
        .then((result) => reply({ type: "connections", ok: result?.ok === true, viewerIds: result?.viewerIds ?? [] }))
        .catch(() => reply({ type: "connections", ok: false, viewerIds: [] }));
    }
    if (type === "connect" && typeof token === "string") {
      chrome.runtime
        .sendMessage({ type, token })
        .then((result) => reply({ type: "connected", ok: result?.ok === true }))
        .catch(() => reply({ type: "connected", ok: false }));
    }
  });
})();
