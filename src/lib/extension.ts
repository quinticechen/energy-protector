// Talks to the Chrome extension through its connect.js, which listens on this site.
const ANSWER_MS = 1500;
/** Connecting asks the server whether the token is valid. */
const CONNECT_MS = 15_000;

interface ExtensionMessage {
  source: "handpicked-extension";
  type: "pong" | "connected";
  ok?: boolean;
}

function send(message: { type: "ping" } | { type: "connect"; token: string }, answer: ExtensionMessage["type"], timeoutMs: number): Promise<ExtensionMessage | null> {
  return new Promise((resolve) => {
    const finish = (result: ExtensionMessage | null) => {
      window.removeEventListener("message", listen);
      clearTimeout(timer);
      resolve(result);
    };
    const listen = (event: MessageEvent<Partial<ExtensionMessage> | null>) => {
      if (event.source !== window || event.data?.source !== "handpicked-extension" || event.data.type !== answer) return;
      finish(event.data as ExtensionMessage);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    window.addEventListener("message", listen);
    window.postMessage({ source: "handpicked-page", ...message }, window.location.origin);
  });
}

export async function isExtensionInstalled(): Promise<boolean> {
  return (await send({ type: "ping" }, "pong", ANSWER_MS)) !== null;
}

export async function connectExtension(token: string): Promise<boolean> {
  return (await send({ type: "connect", token }, "connected", CONNECT_MS))?.ok === true;
}
