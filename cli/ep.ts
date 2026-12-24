// Energy Protector admin CLI (one-time setup tasks).
// Usage: npm run ep -- <command> [arguments] [--viewer <name or id>]. Run it without a command for the list.
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { fillMissingThumbnails } from "../supabase/functions/_shared/channelThumbnails.ts";
import { createRestStore, createViewerDirectory, type Viewer } from "../supabase/functions/_shared/restStore.ts";
import { runSubscriptionSync } from "../supabase/functions/_shared/subscriptionSync.ts";
import { runSync } from "../supabase/functions/_shared/syncJob.ts";
import { createYouTubeClient, refreshAccessToken } from "../supabase/functions/_shared/youtubeClient.ts";
import { loadEnvFiles } from "./envFile.ts";
import { exportUnlabelled, suggestLabels } from "./labels.ts";

const [command, ...rest] = process.argv.slice(2);
const viewerFlag = rest.indexOf("--viewer");
const viewerArg = viewerFlag === -1 ? undefined : rest[viewerFlag + 1];
const args = viewerFlag === -1 ? rest : rest.filter((_, index) => index !== viewerFlag && index !== viewerFlag + 1);

const LOOPBACK_PORT = 53682;
const YOUTUBE_SCOPE = "https://www.googleapis.com/auth/youtube";

loadEnvFiles();

function env(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing ${name}. Add it to .env or .env.local (see .env.example).`);
    process.exit(1);
  }
  return value;
}

function directory() {
  return createViewerDirectory({ url: env("SUPABASE_URL"), serviceKey: env("SUPABASE_SERVICE_ROLE_KEY") });
}

/** The viewer named with --viewer, or the only one. */
async function currentViewer(): Promise<Viewer> {
  const all = await directory().listViewers();
  const matches = viewerArg === undefined ? all : all.filter((viewer) => viewer.id === viewerArg || viewer.name === viewerArg);
  if (matches.length === 1) return matches[0];
  throw new Error(`Choose one viewer with --viewer <name or id>: ${all.map((viewer) => `${viewer.name} (${viewer.id})`).join(", ") || "none yet; create one in the UI"}`);
}

async function store() {
  return createRestStore({ url: env("SUPABASE_URL"), serviceKey: env("SUPABASE_SERVICE_ROLE_KEY"), viewerId: (await currentViewer()).id });
}

async function accessToken(): Promise<string> {
  const viewer = await currentViewer();
  const refreshToken = await directory().getYouTubeToken(viewer.id);
  if (!refreshToken) throw new Error(`${viewer.name} has no linked YouTube account. Run: npm run ep -- link --viewer "${viewer.name}"`);
  return refreshAccessToken({ clientId: env("GOOGLE_CLIENT_ID"), clientSecret: env("GOOGLE_CLIENT_SECRET"), refreshToken });
}

async function youtube() {
  return createYouTubeClient({ accessToken: await accessToken() });
}

/** OAuth loopback flow with PKCE. Sign in as the viewer's YouTube account. */
async function link(): Promise<void> {
  const viewer = await currentViewer();
  const clientId = env("GOOGLE_CLIENT_ID");
  const clientSecret = env("GOOGLE_CLIENT_SECRET");
  const redirectUri = `http://127.0.0.1:${LOOPBACK_PORT}/callback`;
  const verifier = randomBytes(32).toString("base64url");
  const state = randomBytes(16).toString("hex");
  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: YOUTUBE_SCOPE,
    access_type: "offline",
    prompt: "consent select_account",
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  }).toString();

  const code = await new Promise<string>((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", redirectUri);
      if (url.pathname !== "/callback") {
        res.writeHead(404).end();
        return;
      }
      const error = url.searchParams.get("error");
      const received = url.searchParams.get("code");
      const ok = !error && received && url.searchParams.get("state") === state;
      res.writeHead(ok ? 200 : 400, { "content-type": "text/plain; charset=utf-8" });
      res.end(ok ? "授權完成，可以關閉這個分頁。" : `授權失敗：${error ?? "state mismatch"}`);
      server.close();
      if (ok) resolve(received);
      else reject(new Error(error ?? "OAuth state mismatch"));
    });
    server.listen(LOOPBACK_PORT, "127.0.0.1", () => {
      console.log(`Open this link and sign in with the YouTube account of ${viewer.name} (pick the right channel/brand account):\n`);
      console.log(authUrl.toString(), "\n");
    });
  });

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }).toString(),
  });
  const tokens = (await response.json()) as { refresh_token?: string; access_token?: string; error?: string };
  if (!tokens.refresh_token || !tokens.access_token) throw new Error(`Token exchange failed: ${tokens.error ?? "no refresh token"}`);

  const me = await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", {
    headers: { authorization: `Bearer ${tokens.access_token}` },
  }).then((res) => res.json() as Promise<{ items?: { snippet: { title: string } }[] }>);

  const channelTitle = me.items?.[0]?.snippet.title;
  if (!channelTitle) throw new Error("This account has no YouTube channel, so it cannot hold playlists. Nothing was saved.");
  // The token goes to Vault, never to the screen, so it stays out of logs and chats.
  await directory().setYouTubeToken(viewer.id, tokens.refresh_token, channelTitle);
  console.log(`Linked ${viewer.name} to the YouTube channel ${channelTitle}.`);
}

/** Syncs the viewer's subscriptions: new ones arrive disabled; the admin enables them in the UI (來源). */
async function importSubscriptions(): Promise<void> {
  const summary = await runSubscriptionSync(await youtube(), await store());
  if (summary.skipped) {
    console.log("YouTube returned no subscriptions; nothing changed (check the linked account).");
    return;
  }
  console.log(`Added ${summary.added.length}, unsubscribed ${summary.unsubscribed.length} (disabled ${summary.disabled.length}), resubscribed ${summary.resubscribed.length}.`);
  for (const [label, titles] of Object.entries({ added: summary.added, unsubscribed: summary.unsubscribed, resubscribed: summary.resubscribed })) {
    if (titles.length > 0) console.log(`  ${label}: ${titles.join("、")}`);
  }
}

/** Shows which YouTube account is linked and what YouTube reports for it right now. */
async function whoami(): Promise<void> {
  const token = await accessToken();
  const me = (await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", {
    headers: { authorization: `Bearer ${token}` },
  }).then((res) => res.json())) as { items?: { id: string; snippet: { title: string } }[] };
  const channel = me.items?.[0];
  console.log(`Linked account channel: ${channel ? `${channel.snippet.title} (${channel.id})` : "(no channel)"}`);
  const subscriptions = await createYouTubeClient({ accessToken: token }).listSubscriptions();
  console.log(`YouTube reports ${subscriptions.length} subscriptions:`);
  console.log(subscriptions.map((item) => `  ${item.title}`).sort().join("\n"));
}

/** Lists the managed playlists on the viewer's account with their current video count. */
async function playlists(): Promise<void> {
  const yt = await youtube();
  for (const playlist of await (await store()).getManagedPlaylists()) {
    const items = await yt.listPlaylistItems(playlist.youtubePlaylistId, 5000).catch(() => null);
    console.log(`${playlist.title.padEnd(12, "　")} ${items === null ? "missing on YouTube" : `${items.length} videos`}`);
  }
}

async function addAdmin(email: string | undefined): Promise<void> {
  if (!email?.includes("@")) {
    console.error("Usage: ep add-admin <email>");
    process.exit(1);
  }
  const response = await fetch(`${env("SUPABASE_URL")}/rest/v1/admins?on_conflict=email`, {
    method: "POST",
    headers: {
      apikey: env("SUPABASE_SERVICE_ROLE_KEY"),
      authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`,
      "content-type": "application/json",
      prefer: "resolution=ignore-duplicates,return=minimal",
    },
    body: JSON.stringify({ email: email.toLowerCase() }),
  });
  if (!response.ok) throw new Error(`Failed (${response.status}): ${await response.text()}`);
  console.log(`${email} can now sign in and create viewers.`);
}

/** Runs the daily sync from this machine (same code as the Edge Function). */
async function sync(): Promise<void> {
  const summary = await runSync({
    yt: await youtube(),
    store: await store(),
    now: new Date(),
    timeZone: process.env.FAMILY_TIME_ZONE ?? "Asia/Taipei",
    quotaBudget: Number(process.env.QUOTA_BUDGET ?? 8000),
  });
  console.log(JSON.stringify(summary, null, 2));
}

/** Fills missing channel thumbnails now; the daily sync does a few per run. */
async function thumbnails(): Promise<void> {
  console.log(`Filled ${await fillMissingThumbnails(await youtube(), await store())} channel thumbnails.`);
}

async function withFile(file: string | undefined, action: typeof exportUnlabelled): Promise<void> {
  if (!file) {
    console.error("Give a file path, outside this public repository: it holds viewing data.");
    process.exit(1);
  }
  await action({ url: env("SUPABASE_URL"), serviceKey: env("SUPABASE_SERVICE_ROLE_KEY"), viewerId: (await currentViewer()).id }, file);
}

async function viewers(): Promise<void> {
  for (const viewer of await directory().listViewers()) console.log(`${viewer.name}  ${viewer.id}  ${viewer.linked ? "linked" : "not linked"}`);
}

const commands: Record<string, () => Promise<void>> = {
  viewers,
  link,
  "import-subs": importSubscriptions,
  "add-admin": () => addAdmin(args[0]),
  whoami,
  playlists,
  sync,
  thumbnails,
  unlabelled: () => withFile(args[0], exportUnlabelled),
  "suggest-labels": () => withFile(args[0], suggestLabels),
};

const run = command ? commands[command] : undefined;
if (!run) {
  console.log("Commands: viewers | link | import-subs | whoami | playlists | add-admin <email> | sync | thumbnails | unlabelled <file> | suggest-labels <file>\nWith several viewers, add --viewer <name or id>.");
  process.exit(command ? 1 : 0);
}
run().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
