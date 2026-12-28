import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { summarizeHistory, summarizePicks } from "@shared/watchHistory.ts";
import { AiLabelCard } from "@/components/AiLabelCard";
import { CleanupCard } from "@/components/CleanupCard";
import { HistoryChannels } from "@/components/HistoryChannels";
import { HistoryExcluded } from "@/components/HistoryExcluded";
import { HistoryImportCard } from "@/components/HistoryImportCard";
import { HistoryOverview } from "@/components/HistoryOverview";
import { HistoryPicks } from "@/components/HistoryPicks";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useUnlabelledCount } from "@/hooks/useAiLabels";
import { useExcludedLabels } from "@/hooks/useLabels";
import { useSources, useTopics } from "@/hooks/useSources";
import { useAiMarks, useDailyPicks, useHistoryOverview, useSeriesVideoIds, useWatchedChannels, useWatchHistory } from "@/hooks/useWatchHistory";
import { FAMILY_TIME_ZONE, formatCalendarDate } from "@/lib/watchHistory";

const RANGES = { "7": 7, "30": 30, "90": 90, all: null } as const;
type RangeKey = keyof typeof RANGES;
const RANGE_KEYS: RangeKey[] = ["7", "30", "90", "all"];

export function HistoryPage() {
  const { t, i18n } = useTranslation();
  const marks = useAiMarks();
  const sources = useSources();
  const seriesVideos = useSeriesVideoIds();
  const picks = useDailyPicks();
  const topics = useTopics();
  const excluded = useExcludedLabels();
  const [range, setRange] = useState<RangeKey>("30");
  const overview = useHistoryOverview();
  const history = useWatchHistory(overview.data, RANGES[range]);
  const watched = useWatchedChannels();
  const unlabelled = useUnlabelledCount("history", sources.data, watched.data);

  const summary = useMemo(() => {
    if (!history.data || !marks.data || !sources.data || !seriesVideos.data) return null;
    return summarizeHistory(
      history.data,
      {
        whitelistChannels: new Set(sources.data.filter((s) => s.kind === "channel" && s.enabled).map((s) => s.youtubeId)),
        whitelistVideos: new Set(seriesVideos.data),
        aiChannels: new Set(marks.data.filter((mark) => mark.isAi).map((mark) => mark.channelId)),
      },
      { days: RANGES[range], timeZone: FAMILY_TIME_ZONE },
    );
  }, [history.data, marks.data, sources.data, seriesVideos.data, range]);

  const pickSummary = useMemo(() => {
    if (!summary?.from || !summary.to || !history.data || !sources.data || !picks.data) return null;
    const topicByChannel = new Map(
      sources.data.flatMap((s): [string, string][] => (s.kind === "channel" && s.enabled && s.topicSlug ? [[s.youtubeId, s.topicSlug]] : [])),
    );
    return summarizePicks(picks.data, history.data, topicByChannel, { from: summary.from, to: summary.to, timeZone: FAMILY_TIME_ZONE });
  }, [summary, history.data, sources.data, picks.data]);

  const error = overview.error ?? history.error ?? watched.error ?? marks.error ?? sources.error ?? seriesVideos.error ?? picks.error ?? topics.error ?? excluded.error;
  if (error) return <p className="text-destructive">{t("common.loadError", { message: error.message })}</p>;
  if (overview.data === undefined) return <Skeleton className="h-96 w-full" />;

  const date = (value: string) => formatCalendarDate(value, i18n.language, { dateStyle: "medium" });

  return (
    <div className="space-y-6">
      <HistoryImportCard history={overview.data} />
      {unlabelled !== null && <AiLabelCard scope="history" count={unlabelled} />}
      <CleanupCard />
      {overview.data && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <Tabs value={range} onValueChange={(value) => setRange(value as RangeKey)}>
              <TabsList aria-label={t("history.range")}>
                {RANGE_KEYS.map((key) => (
                  <TabsTrigger key={key} value={key}>
                    {key === "all" ? t("history.rangeAll") : t("history.rangeDays", { count: RANGES[key] ?? 0 })}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
            {summary?.from && summary.to && (
              <p className="text-sm text-muted-foreground">{t("history.covers", { from: date(summary.from), to: date(summary.to) })}</p>
            )}
          </div>
          {summary ? (
            <>
              <HistoryOverview summary={summary} />
              {pickSummary && topics.data ? <HistoryPicks summary={pickSummary} topics={topics.data} /> : <Skeleton className="h-64 w-full" />}
              {marks.data && excluded.data && <HistoryExcluded summary={summary} marks={marks.data} labels={excluded.data} />}
              <HistoryChannels summary={summary} sources={sources.data ?? []} />
            </>
          ) : (
            <Skeleton className="h-96 w-full" />
          )}
        </>
      )}
    </div>
  );
}
