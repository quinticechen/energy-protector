import { useTranslation } from "react-i18next";
import { Ban, ExternalLink, Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { Source } from "@shared/types.ts";
import type { ChannelStats } from "@shared/watchHistory.ts";
import { IconButton } from "@/components/IconButton";
import { TopicSelect } from "@/components/TopicSelect";
import { Badge } from "@/components/ui/badge";
import { TableCell, TableRow } from "@/components/ui/table";
import { AddSourceError, useAddSource, useTopics, useUpdateSource } from "@/hooks/useSources";
import { useMarkAiChannel } from "@/hooks/useWatchHistory";
import { formatDate, youtubeUrl } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CATEGORY_COLORS } from "@/lib/watchHistory";

export function HistoryChannelRow({ channel, source }: { channel: ChannelStats; source: Source | undefined }) {
  const { t, i18n } = useTranslation();
  const topics = useTopics();
  const addSource = useAddSource();
  const updateSource = useUpdateSource();
  const markAi = useMarkAiChannel();
  const isAi = channel.category === "ai";
  const url = youtubeUrl("channel", channel.channelId);

  const isWhitelisted = channel.category === "whitelist";
  // A label that is not whitelisted yet has to be visible here too.
  const waitingTopic = channel.category === "other" ? topics.data?.find((topic) => topic.slug === source?.topicSlug) : undefined;
  const saving = addSource.isPending || updateSource.isPending;
  // While saving, show the chosen topic; if saving fails, the select falls back to the stored one.
  const topicSlug = addSource.isPending ? addSource.variables.topicSlug : isWhitelisted ? (source?.topicSlug ?? null) : null;

  /** Choosing a topic saves at once: it adds the channel, or moves a whitelisted one. */
  const chooseTopic = (slug: string) => {
    if (isWhitelisted && source) {
      updateSource.mutate(
        { id: source.id, topicSlug: slug },
        {
          onSuccess: () => toast.success(t("history.topicChanged", { title: source.title })),
          onError: (error) => toast.error(t("history.errors.generic", { message: error.message })),
        },
      );
      return;
    }
    addSource.mutate(
      { url, topicSlug: slug },
      {
        onSuccess: (added) => toast.success(t("sources.added", { title: added.title })),
        onError: (error) => toast.error(t(`sources.errors.${error instanceof AddSourceError ? error.code : "generic"}`, { message: error.message })),
      },
    );
  };

  return (
    <TableRow className="align-top">
      <TableCell className="min-w-56 max-md:basis-full">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{channel.name}</span>
          <Badge variant="outline" className="gap-1.5 font-normal">
            <span className={cn("h-2 w-2 rounded-sm", CATEGORY_COLORS[channel.category])} aria-hidden />
            {t(`history.categories.${channel.category}`)}
          </Badge>
          {waitingTopic && (
            <Badge variant="secondary" className="font-normal">
              {t("labels.notWhitelisted", { name: waitingTopic.name })}
            </Badge>
          )}
        </div>
        {channel.sampleTitles.map((title) => (
          <p key={title} className="line-clamp-1 text-xs text-muted-foreground" title={title}>
            {title}
          </p>
        ))}
      </TableCell>
      <TableCell className="tabular-nums md:text-right">
        <span className="text-muted-foreground md:hidden">{t("history.views")} </span>
        {channel.count}
      </TableCell>
      <TableCell className="whitespace-nowrap">
        <span className="text-muted-foreground md:hidden">{t("history.lastWatched")} </span>
        {formatDate(channel.lastWatchedAt, i18n.language)}
      </TableCell>
      <TableCell className="max-md:basis-full">
        <div className="flex items-center justify-end gap-1">
          {saving && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label={t("common.saving")} />}
          {!isAi && (
            <TopicSelect
              value={topicSlug}
              onChange={chooseTopic}
              disabled={saving}
              placeholder={t("history.addToWhitelist")}
              className="h-9 w-full md:w-36"
              aria-label={`${channel.name} · ${t("sources.topicPlaceholder")}`}
            />
          )}
          {!isWhitelisted && (
            <IconButton
              icon={Ban}
              label={isAi ? t("history.unmarkAi") : t("history.markAi")}
              aria-pressed={isAi}
              variant={isAi ? "secondary" : "ghost"}
              onClick={() =>
                markAi.mutate(
                  { channelId: channel.channelId, ai: !isAi },
                  { onError: (error) => toast.error(t("history.errors.generic", { message: error.message })) },
                )
              }
            />
          )}
          <IconButton icon={ExternalLink} label={t("actions.openOnYouTube")} onClick={() => window.open(url, "_blank", "noreferrer")} />
        </div>
      </TableCell>
    </TableRow>
  );
}
