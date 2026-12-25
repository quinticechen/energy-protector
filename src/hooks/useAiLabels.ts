import { useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { useTranslation } from "react-i18next";
import { channelsToLabel, unlabelledIn, type LabelProposal, type LabelScope } from "@shared/aiLabels.ts";
import { labelChannels, type WatchedChannel } from "@shared/labels.ts";
import type { Source } from "@shared/types.ts";
import { AI_USAGE_KEY } from "@/hooks/useAiUsage";
import { useViewerId } from "@/hooks/useViewers";
import { useTopics } from "@/hooks/useSources";
import { useAiMarks } from "@/hooks/useWatchHistory";
import { supabase } from "@/lib/supabase";

const AI_ERRORS = ["not_configured", "quota_exceeded", "busy", "unauthorized"] as const;
export type AiLabelErrorCode = (typeof AI_ERRORS)[number] | "generic";

export class AiLabelError extends Error {
  readonly code: AiLabelErrorCode;
  constructor(code: AiLabelErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

interface LabelStep {
  tried: string[];
  saved: number;
  remaining: number;
}

async function callAi<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>("ai-labels", { body });
  if (error instanceof FunctionsHttpError) {
    const answer = (await error.context.json().catch(() => ({}))) as { error?: string; message?: string };
    throw new AiLabelError(AI_ERRORS.find((code) => code === answer.error) ?? "generic", answer.message ?? answer.error ?? error.message);
  }
  if (error) throw new AiLabelError("generic", error.message);
  if (!data) throw new AiLabelError("generic", "empty response");
  return data;
}

export interface UnlabelledCount {
  /** Channels without a label. */
  total: number;
  /** How many of them one run labels. */
  run: number;
}

/** What the AI button of a page has to do; null while loading. */
export function useUnlabelledCount(scope: LabelScope, sources: Source[] | undefined, watched: WatchedChannel[] | undefined): UnlabelledCount | null {
  const marks = useAiMarks();
  const topics = useTopics();
  return useMemo(() => {
    if (!sources || !watched || !marks.data || !topics.data) return null;
    const channels = labelChannels(watched, sources, marks.data, topics.data);
    return { total: unlabelledIn(channels, scope).length, run: channelsToLabel(channels, scope).length };
  }, [scope, sources, watched, marks.data, topics.data]);
}

/** Asks which labels fit this viewer. Changes nothing. */
export function useProposeLabels(scope: LabelScope) {
  const queryClient = useQueryClient();
  const viewerId = useViewerId();
  const { i18n } = useTranslation();
  return useMutation({
    mutationFn: () => callAi<LabelProposal>({ viewerId, scope, step: "propose", language: i18n.language }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: [AI_USAGE_KEY] }),
  });
}

/** Adds and removes the labels the user picked from the proposal. */
export function useApplyProposal() {
  const viewerId = useViewerId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ add, remove }: LabelProposal) => {
      for (const excluded of [false, true]) {
        const table = excluded ? "excluded_labels" : "topics";
        const gone = remove.filter((label) => label.excluded === excluded).map((label) => label.slug);
        if (gone.length > 0) {
          const { error } = await supabase.from(table).delete().eq("viewer_id", viewerId).in("slug", gone);
          if (error) throw error;
        }
        const wanted = add.filter((label) => label.excluded === excluded);
        if (wanted.length === 0) continue;
        const { data: last, error: readError } = await supabase.from(table).select("sort").eq("viewer_id", viewerId).order("sort", { ascending: false }).limit(1);
        if (readError) throw readError;
        const { error } = await supabase.from(table).insert(
          wanted.map(({ name, description }, index) => ({
            viewer_id: viewerId,
            slug: `${excluded ? "x" : "t"}-${crypto.randomUUID().slice(0, 8)}`,
            name,
            description,
            sort: (last[0]?.sort ?? 0) + index + 1,
          })),
        );
        if (error) throw error;
      }
    },
    onSettled: () => Promise.all(["topics", "excluded_labels"].map((key) => queryClient.invalidateQueries({ queryKey: [key] }))),
  });
}

export interface LabelProgress {
  tried: number;
  saved: number;
  remaining: number;
}

/** Labels the channels of one run, a part at a time. Finished parts are kept if a later one fails. */
export function useRunAiLabels(scope: LabelScope) {
  const viewerId = useViewerId();
  const { i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [progress, setProgress] = useState<LabelProgress | null>(null);
  const stopped = useRef(false);
  // Survives a failure, so continuing neither asks (and pays) twice nor loses the totals.
  const finished = useRef<{ tried: string[]; saved: number }>({ tried: [], saved: 0 });
  const run = useMutation({
    mutationFn: async (): Promise<LabelProgress> => {
      stopped.current = false;
      let total: LabelProgress;
      do {
        const step = await callAi<LabelStep>({ viewerId, scope, step: "label", language: i18n.language, skip: finished.current.tried });
        finished.current = { tried: [...finished.current.tried, ...step.tried], saved: finished.current.saved + step.saved };
        total = { tried: finished.current.tried.length, saved: finished.current.saved, remaining: step.remaining };
        setProgress(total);
      } while (total.remaining > 0 && !stopped.current);
      return total;
    },
    onSettled: () => Promise.all(["sources", "ai-channels", "label-suggestions", AI_USAGE_KEY].map((key) => queryClient.invalidateQueries({ queryKey: [key] }))),
  });
  return { run, progress, stop: () => (stopped.current = true) };
}
