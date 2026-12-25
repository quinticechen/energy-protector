import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AI_LABEL, labelChannels } from "@shared/labels.ts";
import { LabelReview } from "@/components/LabelReview";
import { LabelManager } from "@/components/LabelManager";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useExcludedLabels, useLabelSuggestions } from "@/hooks/useLabels";
import { useSources, useTopics } from "@/hooks/useSources";
import { useAiMarks, useWatchedChannels } from "@/hooks/useWatchHistory";

type LabelsTab = "review" | "topics";

export function LabelsPage() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<LabelsTab>("review");
  const watched = useWatchedChannels();
  const marks = useAiMarks();
  const sources = useSources();
  const topics = useTopics();
  const excluded = useExcludedLabels();
  const suggestions = useLabelSuggestions();

  const channels = useMemo(
    () => (watched.data && marks.data && sources.data && topics.data ? labelChannels(watched.data, sources.data, marks.data, topics.data) : null),
    [watched.data, marks.data, sources.data, topics.data],
  );

  const error = watched.error ?? marks.error ?? sources.error ?? topics.error ?? excluded.error ?? suggestions.error;
  if (error) return <p className="text-destructive">{t("common.loadError", { message: error.message })}</p>;
  if (!channels || !topics.data || !excluded.data || !sources.data || !marks.data || !suggestions.data) return <Skeleton className="h-96 w-full" />;

  const takenNames = [...topics.data, ...excluded.data].map((label) => label.name);
  const topicUsage = new Map(
    topics.data.map(({ slug }) => {
      const using = sources.data.filter((source) => source.topicSlug === slug);
      return [slug, { channels: using.length, enabled: using.filter((source) => source.enabled).length }];
    }),
  );
  const excludedUsage = new Map(
    excluded.data.map(({ slug }) => [slug, { channels: marks.data.filter((mark) => mark.label === slug && mark.isAi).length, enabled: 0 }]),
  );

  return (
    <div className="space-y-6">
      <Tabs value={tab} onValueChange={(value) => setTab(value as LabelsTab)}>
        <TabsList>
          <TabsTrigger value="review">{t("labels.reviewTitle")}</TabsTrigger>
          <TabsTrigger value="topics">{t("labels.manageTitle")}</TabsTrigger>
        </TabsList>
      </Tabs>
      {tab === "review" ? (
        <LabelReview channels={channels} topics={topics.data} excluded={excluded.data} suggestions={suggestions.data} />
      ) : (
        <>
          <LabelManager kind="topics" labels={topics.data} takenNames={takenNames} usage={topicUsage} />
          <LabelManager kind="excluded_labels" labels={excluded.data} takenNames={takenNames} usage={excludedUsage} fixed={[AI_LABEL]} />
        </>
      )}
    </div>
  );
}
