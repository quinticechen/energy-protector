// On the Handpicked site: passes the token from the page to the extension. Only this site's own page is heard.
(() => {
  const reply = (message) => window.postMessage({ source: "handpicked-extension", ...message }, window.location.origin);

  window.addEventListener("message", (event) => {
    if (event.source !== window || event.origin !== window.location.origin || event.data?.source !== "handpicked-page") return;
    if (event.data.type === "ping") reply({ type: "pong" });
    if (event.data.type === "connect" && typeof event.data.token === "string") {
      chrome.runtime
        .sendMessage({ type: "connect", token: event.data.token })
        .then((result) => reply({ type: "connected", ok: result?.ok === true }))
        .catch(() => reply({ type: "connected", ok: false }));
    }
  });
})();
