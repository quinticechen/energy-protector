import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Bot, ExternalLink, Plus } from "lucide-react";
import { toast } from "sonner";
import type { ChannelStats } from "@shared/watchHistory.ts";
import { IconButton } from "@/components/IconButton";
import { TopicSelect } from "@/components/TopicSelect";
import { Badge } from "@/components/ui/badge";
import { TableCell, TableRow } from "@/components/ui/table";
import { AddSourceError, useAddSource } from "@/hooks/useSources";
import { useMarkAiChannel } from "@/hooks/useWatchHistory";
import { formatDate, youtubeUrl } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CATEGORY_COLORS } from "@/lib/watchHistory";

export function HistoryChannelRow({ channel }: { channel: ChannelStats }) {
  const { t, i18n } = useTranslation();
  const [topicSlug, setTopicSlug] = useState<string | null>(null);
  const addSource = useAddSource();
  const markAi = useMarkAiChannel();
  const isAi = channel.category === "ai";
  const url = youtubeUrl("channel", channel.channelId);

  const add = () =>
    addSource.mutate(
      { url, topicSlug },
      {
        onSuccess: (source) => toast.success(t("sources.added", { title: source.title })),
        onError: (error) => toast.error(t(`sources.errors.${error instanceof AddSourceError ? error.code : "generic"}`, { message: error.message })),
      },
    );

  return (
    <TableRow className="align-top">
      <TableCell className="min-w-56">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{channel.name}</span>
          <Badge variant="outline" className="gap-1.5 font-normal">
            <span className={cn("h-2 w-2 rounded-sm", CATEGORY_COLORS[channel.category])} aria-hidden />
            {t(`history.categories.${channel.category}`)}
          </Badge>
        </div>
        {channel.sampleTitles.map((title) => (
          <p key={title} className="line-clamp-1 text-xs text-muted-foreground" title={title}>
            {title}
          </p>
        ))}
      </TableCell>
      <TableCell className="text-right tabular-nums">{channel.count}</TableCell>
      <TableCell className="whitespace-nowrap">{formatDate(channel.lastWatchedAt, i18n.language)}</TableCell>
      <TableCell>
        <div className="flex items-center justify-end gap-1">
          {channel.category === "other" && (
            <>
              <TopicSelect value={topicSlug} onChange={setTopicSlug} className="h-9 w-32" aria-label={`${channel.name} · ${t("sources.topicPlaceholder")}`} />
              <IconButton
                icon={Plus}
                label={topicSlug ? t("history.addToWhitelist") : t("sources.topicRequired")}
                disabled={!topicSlug}
                loading={addSource.isPending}
                onClick={add}
              />
            </>
          )}
          {channel.category !== "whitelist" && (
            <IconButton
              icon={Bot}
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
