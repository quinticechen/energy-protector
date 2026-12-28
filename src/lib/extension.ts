// Talks to the Chrome extension through its connect.js, which listens on this site.
const ANSWER_MS = 1500;
/** Connecting asks the server whether the token is valid. */
const CONNECT_MS = 15_000;

/** The version in extension/manifest.json. Older ones are asked to update. */
export const EXTENSION_VERSION = "0.2.0";

export interface BrowserExtension {
  outdated: boolean;
  /** Viewers connected in this browser. */
  viewerIds: string[];
}

interface ExtensionMessage {
  source: "handpicked-extension";
  type: "pong" | "connections" | "connected";
  ok?: boolean;
  version?: string;
  viewerIds?: string[];
}

function send(message: { type: "ping" | "connections" } | { type: "connect"; token: string }, answer: ExtensionMessage["type"], timeoutMs: number): Promise<ExtensionMessage | null> {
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

/** The extension in this browser; null if it is not installed. */
export async function findExtension(): Promise<BrowserExtension | null> {
  const pong = await send({ type: "ping" }, "pong", ANSWER_MS);
  if (!pong) return null;
  // Version 0.1 did not say which it is, and knows no more than one viewer.
  if (!pong.version || pong.version.localeCompare(EXTENSION_VERSION, "en", { numeric: true }) < 0) return { outdated: true, viewerIds: [] };
  const answer = await send({ type: "connections" }, "connections", CONNECT_MS);
  return { outdated: false, viewerIds: answer?.viewerIds ?? [] };
}

export async function connectExtension(token: string): Promise<boolean> {
  return (await send({ type: "connect", token }, "connected", CONNECT_MS))?.ok === true;
}
