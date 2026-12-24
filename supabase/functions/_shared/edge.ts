// Helpers shared by the Edge Functions (Deno runtime).
import { createRestStore, createViewerDirectory, type RestStore, type ViewerDirectory } from "./restStore.ts";
import { createYouTubeClient, refreshAccessToken, type YouTubeApi } from "./youtubeClient.ts";

export interface EdgeEnv {
  supabaseUrl: string;
  serviceKey: string;
  anonKey: string;
  googleClientId: string;
  googleClientSecret: string;
  cronSecret: string;
  resendApiKey: string | null;
  alertEmail: string | null;
  alertFrom: string;
  timeZone: string;
  quotaBudget: number;
  allowedOrigin: string;
}

function required(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing secret ${name}`);
  return value;
}

export function loadEnv(): EdgeEnv {
  return {
    supabaseUrl: required("SUPABASE_URL"),
    serviceKey: required("SUPABASE_SERVICE_ROLE_KEY"),
    anonKey: required("SUPABASE_ANON_KEY"),
    googleClientId: required("GOOGLE_CLIENT_ID"),
    googleClientSecret: required("GOOGLE_CLIENT_SECRET"),
    cronSecret: required("CRON_SECRET"),
    resendApiKey: Deno.env.get("RESEND_API_KEY") ?? null,
    alertEmail: Deno.env.get("ALERT_EMAIL") ?? null,
    alertFrom: Deno.env.get("ALERT_FROM") ?? "Energy Protector <onboarding@resend.dev>",
    timeZone: Deno.env.get("FAMILY_TIME_ZONE") ?? "Asia/Taipei",
    quotaBudget: Number(Deno.env.get("QUOTA_BUDGET") ?? 8000),
    allowedOrigin: Deno.env.get("ALLOWED_ORIGIN") ?? "*",
  };
}

/** Wraps a handler so a missing secret returns a clear JSON error instead of a bare 500. */
export function serveWithEnv(handler: (req: Request, env: EdgeEnv) => Promise<Response>): void {
  Deno.serve(async (req: Request) => {
    let env: EdgeEnv;
    try {
      env = loadEnv();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(message);
      return json({ allowedOrigin: "*" }, 500, { error: "misconfigured", message });
    }
    return handler(req, env);
  });
}

export function directoryFor(env: EdgeEnv): ViewerDirectory {
  return createViewerDirectory({ url: env.supabaseUrl, serviceKey: env.serviceKey });
}

export function storeFor(env: EdgeEnv, viewerId: string): RestStore {
  return createRestStore({ url: env.supabaseUrl, serviceKey: env.serviceKey, viewerId });
}

/** The viewer has no linked YouTube account. */
export class NotLinkedError extends Error {
  constructor() {
    super("not_linked");
  }
}

export async function youtubeFor(env: EdgeEnv, directory: ViewerDirectory, viewerId: string): Promise<YouTubeApi> {
  const refreshToken = await directory.getYouTubeToken(viewerId);
  if (!refreshToken) throw new NotLinkedError();
  const accessToken = await refreshAccessToken({
    clientId: env.googleClientId,
    clientSecret: env.googleClientSecret,
    refreshToken,
  });
  return createYouTubeClient({ accessToken });
}

export function corsHeaders(env: Pick<EdgeEnv, "allowedOrigin">): Record<string, string> {
  return {
    "access-control-allow-origin": env.allowedOrigin,
    "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
    "access-control-allow-methods": "POST, OPTIONS",
  };
}

export function json(env: Pick<EdgeEnv, "allowedOrigin">, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...corsHeaders(env) },
  });
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The viewer a request is about, or null if it names none. */
export function viewerIdOf(body: unknown): string | null {
  const id = (body as { viewerId?: unknown } | null)?.viewerId;
  return typeof id === "string" && UUID.test(id) ? id : null;
}

/** Whether the signed-in user manages this viewer. */
export async function isManagerRequest(req: Request, env: EdgeEnv, directory: ViewerDirectory, viewerId: string): Promise<boolean> {
  const authorization = req.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return false;
  const response = await fetch(`${env.supabaseUrl}/auth/v1/user`, {
    headers: { apikey: env.anonKey, authorization },
  });
  if (!response.ok) return false;
  const user = (await response.json()) as { email?: string };
  return Boolean(user.email) && directory.isManager(viewerId, user.email as string);
}

/** Sends a failure email through Resend. Never throws: alerts must not mask the real error. */
export async function sendAlert(env: EdgeEnv, subject: string, lines: string[]): Promise<void> {
  if (!env.resendApiKey || !env.alertEmail) {
    console.warn("Alert email not configured:", subject, lines);
    return;
  }
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${env.resendApiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ from: env.alertFrom, to: [env.alertEmail], subject, text: lines.join("\n") }),
    });
    if (!response.ok) console.error("Resend failed", response.status, await response.text());
  } catch (error) {
    console.error("Resend failed", error);
  }
}
