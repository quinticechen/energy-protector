// Keeps the token, decides when to run, and opens and closes the YouTube tab for it.
const API = "https://ugojyspiaotsqxpaigah.supabase.co/functions/v1/extension";
const YOUTUBE = "https://www.youtube.com/";
const HOUR = 3_600_000;
const RUN_EVERY = 20 * HOUR;
/** Channels looked up per run; those found on the home page come on top. */
const LIMIT = 25;
/** YouTube did not offer it for this channel: try the others first. */
const RETRY_AFTER = 7 * 24 * HOUR;
const MAX_RUN_MINUTES = 90;

// Stored: token, viewerName, tried { channelId: time }, last { at, status, hidden, left }, run { tabId, hidden, left, accountId, channels }.
const load = (...keys) => chrome.storage.local.get(keys);
const save = (values) => chrome.storage.local.set(values);

class TokenError extends Error {}

async function call(token, body) {
  const response = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, ...body }) });
  if (response.status === 401) throw new TokenError();
  if (!response.ok) throw new Error(`Handpicked answered ${response.status}`);
  return response.json();
}

async function endRun(status) {
  const { run, token, last } = await load("run", "token", "last");
  await chrome.alarms.clear("timeout");
  await chrome.storage.local.remove("run");
  await chrome.scripting.unregisterContentScripts({ ids: ["sender"] }).catch(() => undefined);
  await save({ last: { at: Date.now(), status, hidden: run?.hidden ?? 0, left: run?.left ?? last?.left ?? 0 } });
  if (run) await chrome.tabs.remove(run.tabId).catch(() => undefined);
  if (token && status !== "disconnected") await call(token, { step: "report", status }).catch(() => undefined);
}

let starting = false;

/** Opens a YouTube tab; onUpdated below puts the scripts in it. */
async function start(active) {
  const { token, run, tried = {} } = await load("token", "run", "tried");
  if (!token || run || starting) return;
  starting = true;
  try {
    const work = await call(token, { step: "work" });
    const recent = Date.now() - RETRY_AFTER;
    const triedLately = ({ channelId }) => (tried[channelId] ?? 0) > recent;
    const channels = [...work.channels.filter((channel) => !triedLately(channel)), ...work.channels.filter(triedLately)];
    const limit = Math.min(LIMIT, work.channels.filter((channel) => !triedLately(channel)).length);
    if (channels.length === 0) {
      await endRun("ok");
      return;
    }
    // Before YouTube's own scripts, so its answers can be seen.
    await chrome.scripting.unregisterContentScripts({ ids: ["sender"] }).catch(() => undefined);
    await chrome.scripting.registerContentScripts([
      { id: "sender", matches: [`${YOUTUBE}*`], js: ["sender.js"], runAt: "document_start", world: "MAIN", persistAcrossSessions: false },
    ]);
    const tab = await chrome.tabs.create({ url: "about:blank", active });
    await save({ viewerName: work.viewerName, run: { tabId: tab.id, hidden: 0, left: channels.length, accountId: work.accountId, channels, limit } });
    await chrome.alarms.create("timeout", { delayInMinutes: MAX_RUN_MINUTES });
    await chrome.tabs.update(tab.id, { url: YOUTUBE });
  } catch (error) {
    console.warn("Handpicked:", error);
    await endRun(error instanceof TokenError ? "disconnected" : "failed");
  } finally {
    starting = false;
  }
}

chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  if (change.status !== "complete" || !tab.url?.startsWith(YOUTUBE)) return;
  const { run } = await load("run");
  if (run?.tabId !== tabId || run.started) return;
  await save({ run: { ...run, started: true } });
  await chrome.scripting.executeScript({ target: { tabId }, files: ["youtube-data.js", "runner.js"] }).catch(() => endRun("failed"));
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const { run } = await load("run");
  if (run?.tabId === tabId) await endRun("failed");
});

/** From runner.js. */
async function fromRunner(message, run) {
  const { token, tried = {} } = await load("token", "tried");
  if (message.type === "job") return { accountId: run.accountId, channels: run.channels, limit: run.limit };
  if (message.type === "finished") await endRun(message.status);
  if (message.type === "tried") await save({ tried: { ...tried, [message.channelId]: Date.now() } });
  if (message.type === "hidden") {
    await save({ run: { ...run, hidden: run.hidden + 1, left: run.left - 1 } });
    // Without a connection it is simply done again another day.
    await call(token, { step: "hidden", channelId: message.channelId }).catch((error) => (error instanceof TokenError ? endRun("disconnected") : undefined));
  }
  return undefined;
}

async function connect(token) {
  const work = await call(token, { step: "work" });
  await chrome.storage.local.remove(["tried", "last"]);
  await save({ token, viewerName: work.viewerName });
}

async function disconnect() {
  const { run } = await load("run");
  if (run) await endRun("failed");
  await chrome.storage.local.clear();
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  const handle = async () => {
    if (sender.id !== chrome.runtime.id) return undefined;
    // Anything but our own popup is a script in a web page.
    if (sender.origin !== self.location.origin) {
      if (message.type === "connect") return connect(message.token).then(() => ({ ok: true }), () => ({ ok: false }));
      const { run } = await load("run");
      return run?.tabId === sender.tab?.id ? fromRunner(message, run) : undefined;
    }
    if (message.type === "run") await start(true);
    if (message.type === "disconnect") await disconnect();
    return undefined;
  };
  handle().then(respond, (error) => {
    console.warn("Handpicked:", error);
    respond(undefined);
  });
  return true;
});

chrome.alarms.onAlarm.addListener(async ({ name }) => {
  if (name === "timeout") await endRun("failed");
  if (name !== "check") return;
  const { last } = await load("last");
  if (!last || Date.now() - last.at > RUN_EVERY) await start(false);
});

/** A run cannot outlive the browser: its tab is gone or a normal one now. */
async function setUp() {
  await chrome.storage.local.remove("run");
  await chrome.alarms.create("check", { delayInMinutes: 5, periodInMinutes: 60 });
}
chrome.runtime.onInstalled.addListener(async () => {
  await setUp();
  // Reach the page the viewer just agreed on: reloading it would lose the token.
  for (const tab of await chrome.tabs.query({ url: "https://energy-protector.vercel.app/*" })) {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["connect.js"] }).catch(() => undefined);
  }
});
chrome.runtime.onStartup.addListener(setUp);
