// Keeps the connections, decides when to run, and opens and closes the YouTube tab for it.
const API = "https://ugojyspiaotsqxpaigah.supabase.co/functions/v1/extension";
const YOUTUBE = "https://www.youtube.com/";
const HOUR = 3_600_000;
const RUN_EVERY = 20 * HOUR;
/** Channels looked up per run; those found on the home page come on top. The server gives videos for as many. */
const LIMIT = 25;
/** Videos wanted per channel to look next to. */
const VIDEOS = 2;
/** YouTube did not offer it for this channel: try the others first. */
const RETRY_AFTER = 7 * 24 * HOUR;
const MAX_RUN_MINUTES = 90;

// Stored: connections [{ viewerId, token, name, account, valid, left, last { at, status, checked, hidden [title], missed [title] } }],
// tried { "viewerId/channelId": time }, lastRunAt, run { tabId, jobs, viewerId, checked, hidden, missed, left }.
const load = (...keys) => chrome.storage.local.get(keys);
const save = (values) => chrome.storage.local.set(values);

class TokenError extends Error {}

async function call(token, body) {
  const response = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, ...body }) });
  if (response.status === 401) throw new TokenError();
  if (!response.ok) throw new Error(`Handpicked answered ${response.status}`);
  return response.json();
}

let queue = Promise.resolve();
/** Reads and saves the connections in turn: messages can arrive at the same time. */
function change(update) {
  const result = queue.then(async () => {
    const { connections = [] } = await load("connections");
    const next = update(connections);
    await save({ connections: next });
    return next;
  });
  queue = result.catch(() => undefined);
  return result;
}
const patch = (viewerId, values) => change((all) => all.map((item) => (item.viewerId === viewerId ? { ...item, ...values } : item)));

const described = (work) => ({ name: work.viewerName, account: work.accountTitle ?? "", valid: true, left: work.channels.length });

/** Asks Handpicked which connections still count. Returns the work of those that do, and whether all could be asked. */
async function check() {
  const { connections = [] } = await load("connections");
  let complete = true;
  const answers = await Promise.all(
    connections.map(async ({ viewerId, token }) => {
      try {
        const work = await call(token, { step: "work" });
        return { viewerId, token, work, values: described(work) };
      } catch (error) {
        if (error instanceof TokenError) return { viewerId, token, values: { valid: false } };
        complete = false;
        return { viewerId, token, values: {} };
      }
    }),
  );
  // A viewer connected again in the meantime has another token.
  await change((all) => all.map((item) => ({ ...item, ...answers.find((answer) => answer.token === item.token)?.values })));
  return { complete, jobs: answers.filter((answer) => answer.work) };
}

/** Saves the result for the viewer it was for, or for all when none of their accounts was signed in. */
async function endRun(status) {
  const { run } = await load("run");
  if (!run) return;
  await chrome.alarms.clear("timeout");
  await chrome.storage.local.remove("run");
  await chrome.scripting.unregisterContentScripts({ ids: ["sender"] }).catch(() => undefined);
  const at = Date.now();
  await save({ lastRunAt: at });
  const { viewerId, checked, hidden, missed, left } = run;
  const jobs = run.jobs.filter((job) => !viewerId || job.viewerId === viewerId);
  await Promise.all(
    jobs.map(async (job) => {
      await patch(job.viewerId, { last: { at, status, checked, hidden, missed }, ...(viewerId ? { left } : {}) });
      await call(job.token, { step: "report", status, checked, hidden: hidden.length }).catch(() => undefined);
    }),
  );
  await chrome.tabs.remove(run.tabId).catch(() => undefined);
}

let starting = false;

/** Opens a YouTube tab; onUpdated below puts the scripts in it. */
async function start(active) {
  if (starting || (await load("run")).run) return;
  starting = true;
  try {
    const { jobs } = await check();
    if (jobs.length === 0) return;
    if (jobs.every(({ work }) => work.channels.length === 0)) {
      await save({ lastRunAt: Date.now() });
      return;
    }
    // Before YouTube's own scripts, so its answers can be seen.
    await chrome.scripting.unregisterContentScripts({ ids: ["sender"] }).catch(() => undefined);
    await chrome.scripting.registerContentScripts([
      { id: "sender", matches: [`${YOUTUBE}*`], js: ["sender.js"], runAt: "document_start", world: "MAIN", persistAcrossSessions: false },
    ]);
    const tab = await chrome.tabs.create({ url: "about:blank", active });
    await save({
      run: {
        tabId: tab.id,
        jobs: jobs.map(({ viewerId, token, work }) => ({ viewerId, token, accountId: work.accountId, channels: work.channels })),
        viewerId: null,
        checked: 0,
        hidden: [],
        missed: [],
        left: 0,
      },
    });
    await chrome.alarms.create("timeout", { delayInMinutes: MAX_RUN_MINUTES });
    await chrome.tabs.update(tab.id, { url: YOUTUBE });
  } catch (error) {
    console.warn("Handpicked:", error);
    await endRun("failed");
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

/** The channels to look for on the signed-in account: those not tried lately first, with videos to look next to. */
async function workFor(run, viewerId) {
  const job = run.jobs.find((item) => item.viewerId === viewerId);
  if (!job) return null;
  const { tried = {} } = await load("tried");
  const recent = Date.now() - RETRY_AFTER;
  const triedLately = ({ channelId }) => (tried[`${viewerId}/${channelId}`] ?? 0) > recent;
  const due = job.channels.filter((channel) => !triedLately(channel));
  const limit = Math.min(LIMIT, due.length);
  await save({ run: { ...run, viewerId, left: job.channels.length } });
  const short = due.slice(0, limit).filter((channel) => channel.videoIds.length < VIDEOS);
  // Without the newest videos, those never watched can only be found on the home page.
  const { videos = {} } = short.length > 0 ? await call(job.token, { step: "videos", channelIds: short.map((channel) => channel.channelId) }).catch(() => ({})) : {};
  const channels = [...due, ...job.channels.filter(triedLately)].map((channel) => ({
    ...channel,
    videoIds: [...new Set([...channel.videoIds, ...(videos[channel.channelId] ?? [])])].slice(0, VIDEOS),
  }));
  return { channels, limit };
}

/** From runner.js, one at a time. */
async function fromRunner(message, run) {
  if (message.type === "accounts") return run.jobs.map(({ viewerId, accountId }) => ({ viewerId, accountId }));
  if (message.type === "account") return workFor(run, message.viewerId);
  if (message.type === "finished") return endRun(message.status);
  const job = run.jobs.find((item) => item.viewerId === run.viewerId);
  const channel = job?.channels.find((item) => item.channelId === message.channelId);
  if (!channel) return undefined;
  if (message.type === "tried") {
    const { tried = {} } = await load("tried");
    await save({
      tried: { ...tried, [`${run.viewerId}/${channel.channelId}`]: Date.now() },
      run: { ...run, checked: run.checked + 1, missed: message.found ? run.missed : [...run.missed, channel.title] },
    });
  }
  if (message.type === "hidden") {
    await save({ run: { ...run, hidden: [...run.hidden, channel.title], left: run.left - 1 } });
    // Without a connection it is simply done again another day.
    await call(job.token, { step: "hidden", channelId: channel.channelId }).catch(async (error) => {
      if (!(error instanceof TokenError)) return;
      await endRun("failed");
      await patch(run.viewerId, { valid: false });
    });
  }
  return undefined;
}

/** One connection per viewer. The run picks the one whose YouTube account is signed in. */
async function connect(token) {
  const work = await call(token, { step: "work" });
  await change((all) => [...all.filter((item) => item.viewerId !== work.viewerId), { viewerId: work.viewerId, token, last: null, ...described(work) }]);
  const { tried = {} } = await load("tried");
  await save({ tried: Object.fromEntries(Object.entries(tried).filter(([key]) => !key.startsWith(`${work.viewerId}/`))) });
}

async function disconnect(viewerId) {
  const { run, connections = [] } = await load("run", "connections");
  if (run?.jobs.some((job) => job.viewerId === viewerId)) await endRun("failed");
  const connection = connections.find((item) => item.viewerId === viewerId);
  await change((all) => all.filter((item) => item.viewerId !== viewerId));
  // So that the site does not show it as connected.
  if (connection) await call(connection.token, { step: "disconnect" }).catch(() => undefined);
}

/** What the site may know: which viewers are connected here. */
async function connected() {
  const { complete } = await check();
  const { connections = [] } = await load("connections");
  return { ok: complete, viewerIds: connections.filter((item) => item.valid).map((item) => item.viewerId) };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  const handle = async () => {
    if (sender.id !== chrome.runtime.id) return undefined;
    // Anything but our own popup is a script in a web page.
    if (sender.origin !== self.location.origin) {
      if (sender.origin === "https://energy-protector.vercel.app") {
        if (message.type === "connect") return connect(message.token).then(() => ({ ok: true }), () => ({ ok: false }));
        if (message.type === "connections") return connected();
        return undefined;
      }
      const { run } = await load("run");
      return run?.tabId === sender.tab?.id ? fromRunner(message, run) : undefined;
    }
    if (message.type === "check") return { ok: (await check()).complete };
    if (message.type === "run") await start(true);
    if (message.type === "disconnect") await disconnect(message.viewerId);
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
  const { lastRunAt = 0 } = await load("lastRunAt");
  if (Date.now() - lastRunAt > RUN_EVERY) await start(false);
});

/** Version 0.1 kept a single connection. */
async function takeOverOldConnection() {
  const { token } = await load("token");
  if (!token) return;
  try {
    await connect(token);
  } catch (error) {
    // Not reachable now: tried again at the next start.
    if (!(error instanceof TokenError)) return;
  }
  await chrome.storage.local.remove(["token", "viewerName", "last"]);
}

/** A run cannot outlive the browser: its tab is gone or a normal one now. */
async function setUp() {
  await chrome.storage.local.remove("run");
  await takeOverOldConnection();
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
