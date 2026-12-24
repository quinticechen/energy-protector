// AI labelling for the managers of a viewer.
// { viewerId, scope, step: "propose" } suggests which labels fit the viewer; nothing is stored.
// { viewerId, scope, step: "label", skip } labels the next channels and stores the suggestions for review.
// The browser repeats "label" until nothing remains, because one function call is too short for all.
import Anthropic from "npm:@anthropic-ai/sdk@1.25.0";
import { corsHeaders, directoryFor, json, managerEmailOf, NotLinkedError, serveWithEnv, viewerIdOf, youtubeFor } from "../_shared/edge.ts";
import {
  BATCH_SIZE,
  channelsToLabel,
  chunk,
  labelRequest,
  languageName,
  MAX_PROPOSAL_CHANNELS,
  proposalRequest,
  readLabels,
  readProposal,
  type ChannelInfo,
  type LabelScope,
  type ModelRequest,
} from "../_shared/aiLabels.ts";
import { loadChannelPreviews } from "../_shared/channelPreviews.ts";
import { databaseRequest, loadLabelData, saveSuggestions, type LabelDatabase } from "../_shared/labelData.ts";
import type { LabelledChannel, LabelSuggestion } from "../_shared/labels.ts";
import type { YouTubeApi } from "../_shared/youtubeClient.ts";

const DEFAULT_MODEL = "claude-opus-5-6";
const PARALLEL_BATCHES = 4;
/** Per viewer and calendar month; a channel counts once per step. */
const DEFAULT_MONTHLY_CHANNELS = 3000;

class QuotaError extends Error {}

/** Subscriptions that were never watched have no titles yet, so YouTube is asked. Best effort. */
async function lookUp(db: LabelDatabase, yt: YouTubeApi | null, channels: LabelledChannel[], withTitles: boolean): Promise<Map<string, ChannelInfo>> {
  const info = new Map<string, ChannelInfo>();
  const unknown = channels.filter((channel) => channel.samples.length === 0);
  if (!yt || unknown.length === 0) return info;
  try {
    for (const { id, description } of await yt.listChannels(unknown.map((channel) => channel.channelId))) info.set(id, { description });
  } catch (error) {
    console.error(`Channel descriptions: ${String(error)}`);
  }
  if (!withTitles) return info;
  try {
    const previews = await loadChannelPreviews(db, async () => yt, unknown.map((channel) => channel.channelId));
    for (const [id, videos] of previews) info.set(id, { ...info.get(id), recentTitles: videos.map((video) => video.title) });
  } catch (error) {
    console.error(`Newest videos: ${String(error)}`);
  }
  return info;
}

serveWithEnv(async (req, env) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders(env) });
  if (req.method !== "POST") return json(env, 405, { error: "method_not_allowed" });

  const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const viewerId = viewerIdOf(body);
  if (!viewerId) return json(env, 400, { error: "viewer_required" });
  const directory = directoryFor(env);
  const email = await managerEmailOf(req, env, directory, viewerId);
  if (!email) return json(env, 401, { error: "unauthorized" });
  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) return json(env, 503, { error: "not_configured" });
  const { step } = body;
  if ((step !== "propose" && step !== "label") || (body.scope !== "sources" && body.scope !== "history")) return json(env, 400, { error: "bad_request" });

  const scope: LabelScope = body.scope;
  const language = languageName(body.language);
  const model = Deno.env.get("AI_LABEL_MODEL") ?? DEFAULT_MODEL;
  const monthlyLimit = Number(Deno.env.get("AI_MONTHLY_CHANNELS") ?? DEFAULT_MONTHLY_CHANNELS);
  const db: LabelDatabase = { url: env.supabaseUrl, serviceKey: env.serviceKey, viewerId };
  // Stays well below the 150 s after which the function is killed.
  const anthropic = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 1 });

  /** One model request, booked against the monthly allowance. */
  async function ask(request: ModelRequest, channels: number): Promise<{ answer: unknown; model: string }> {
    const usageId = await databaseRequest<number | null>(db, "POST", "rpc/reserve_ai_usage", {
      p_viewer_id: viewerId,
      p_email: email,
      p_step: step,
      p_model: model,
      p_channels: channels,
      p_monthly_limit: monthlyLimit,
    });
    if (usageId === null) throw new QuotaError("quota_exceeded");
    const book = (changes: Record<string, unknown>) => databaseRequest(db, "PATCH", `ai_usage?id=eq.${usageId}`, changes, "return=minimal");
    try {
      const response = await anthropic.beta.messages.create({
        model,
        max_tokens: 16_000,
        // Another model answers if the safety classifiers decline a channel title.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        system: [{ type: "text", text: request.system, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: request.user }],
        output_config: { effort: "low", format: { type: "json_schema", schema: request.schema } },
      });
      const { usage } = response;
      await book({
        model: response.model,
        input_tokens: usage.input_tokens + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0),
        output_tokens: usage.output_tokens,
      });
      if (response.stop_reason !== "end_turn") throw new Error(`The model stopped early: ${response.stop_reason}`);
      const text = response.content.filter((block) => block.type === "text").at(-1)?.text;
      if (!text) throw new Error("The model returned no text");
      return { answer: JSON.parse(text), model: response.model };
    } catch (error) {
      // A failed request does not count for the user.
      await book({ channels: 0 }).catch((failure: unknown) => console.error(String(failure)));
      throw error;
    }
  }

  try {
    const data = await loadLabelData(db);
    const yt = await youtubeFor(env, directory, viewerId).catch((error: unknown) => {
      if (!(error instanceof NotLinkedError)) console.error(`YouTube: ${String(error)}`);
      return null;
    });

    if (step === "propose") {
      const inScope = data.channels.filter((channel) => (scope === "sources" ? channel.sourceId !== null : channel.count > 0));
      const channels = inScope.slice(0, MAX_PROPOSAL_CHANNELS);
      if (channels.length === 0) return json(env, 200, { add: [], remove: [] });
      const { answer } = await ask(proposalRequest(data, channels, await lookUp(db, yt, channels, false), language), channels.length);
      return json(env, 200, readProposal(answer, data));
    }

    const skip = new Set(Array.isArray(body.skip) ? body.skip.filter((id): id is string => typeof id === "string") : []);
    const waiting = channelsToLabel(data.channels, scope, skip);
    const channels = waiting.slice(0, BATCH_SIZE * PARALLEL_BATCHES);
    if (channels.length === 0) return json(env, 200, { tried: [], saved: 0, remaining: 0 });
    const info = await lookUp(db, yt, channels, true);
    const batches = chunk(channels, BATCH_SIZE);
    const results = await Promise.allSettled(
      batches.map(async (batch): Promise<{ model: string; suggestions: LabelSuggestion[] }> => {
        const result = await ask(labelRequest(data, batch, info, language), batch.length);
        return { model: result.model, suggestions: readLabels(result.answer, batch) };
      }),
    );

    // Keep what worked: only a run without any result is an error.
    const run = `ai-${new Date().toISOString().slice(0, 10)}-${scope}`;
    const tried: string[] = [];
    let saved = 0;
    for (const [index, result] of results.entries()) {
      if (result.status === "rejected") {
        console.error(`Batch failed: ${String(result.reason)}`);
        continue;
      }
      tried.push(...batches[index].map((channel) => channel.channelId));
      saved += (await saveSuggestions(db, data, { ...result.value, batch: run })).saved.length;
    }
    if (tried.length === 0) throw results.find((result) => result.status === "rejected")?.reason;
    return json(env, 200, { tried, saved, remaining: waiting.length - tried.length });
  } catch (error) {
    if (error instanceof QuotaError) return json(env, 429, { error: "quota_exceeded" });
    const message = error instanceof Error ? error.message : String(error);
    console.error(`AI labels failed: ${message}`);
    if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) return json(env, 503, { error: "not_configured" });
    if (error instanceof Anthropic.RateLimitError) return json(env, 503, { error: "busy" });
    return json(env, 502, { error: "ai_failed", message });
  }
});
