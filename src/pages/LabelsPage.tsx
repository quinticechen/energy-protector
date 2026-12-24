import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { labelChannels } from "@shared/labels.ts";
import { LabelReview } from "@/components/LabelReview";
import { TopicManager } from "@/components/TopicManager";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSources, useTopics } from "@/hooks/useSources";
import { useAiMarks, useWatchHistory } from "@/hooks/useWatchHistory";

type LabelsTab = "review" | "topics";

export function LabelsPage() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<LabelsTab>("review");
  const history = useWatchHistory();
  const marks = useAiMarks();
  const sources = useSources();
  const topics = useTopics();

  const channels = useMemo(
    () => (history.data && marks.data && sources.data ? labelChannels(history.data.entries, sources.data, marks.data) : null),
    [history.data, marks.data, sources.data],
  );

  const error = history.error ?? marks.error ?? sources.error ?? topics.error;
  if (error) return <p className="text-destructive">{t("common.loadError", { message: error.message })}</p>;
  if (!channels || !topics.data || !sources.data) return <Skeleton className="h-96 w-full" />;

  return (
    <div className="space-y-6">
      <Tabs value={tab} onValueChange={(value) => setTab(value as LabelsTab)}>
        <TabsList>
          <TabsTrigger value="review">{t("labels.reviewTitle")}</TabsTrigger>
          <TabsTrigger value="topics">{t("labels.topicsTitle")}</TabsTrigger>
        </TabsList>
      </Tabs>
      {tab === "review" ? <LabelReview channels={channels} topics={topics.data} /> : <TopicManager topics={topics.data} sources={sources.data} />}
    </div>
  );
}
