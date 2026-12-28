import { useTranslation } from "react-i18next";
import { Check, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import type { ExcludedLabel, LabelledChannel } from "@shared/labels.ts";
import type { Topic } from "@shared/types.ts";
import { askChangeReason } from "@/components/ChangeReasonToast";
import { IconButton } from "@/components/IconButton";
import { VideoSamples } from "@/components/VideoSamples";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { TableCell, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { useChannelPreview } from "@/hooks/useChannelPreview";
import { useConfirmLabels, useSetLabel, type StoredSuggestion } from "@/hooks/useLabels";
import { useViewerId } from "@/hooks/useViewers";
import { useUpdateSource } from "@/hooks/useSources";
import { youtubeUrl } from "@/lib/format";

/** Radix Select cannot use an empty value for "no label". */
const NO_LABEL = "none";

interface LabelRowProps {
  channel: LabelledChannel;
  topics: Topic[];
  excluded: ExcludedLabel[];
  /** Why the shown label was suggested; only for labels waiting for review. */
  suggestion?: StoredSuggestion;
}

export function LabelRow({ channel, topics, excluded, suggestion }: LabelRowProps) {
  const { t } = useTranslation();
  const viewerId = useViewerId();
  const setLabel = useSetLabel();
  const confirm = useConfirmLabels();
  const updateSource = useUpdateSource();
  const saving = setLabel.isPending || confirm.isPending || updateSource.isPending;
  const onError = (error: Error) => toast.error(t("labels.saveError", { message: error.message }));

  const value = channel.label ?? (channel.state === "confirmed" ? NO_LABEL : "");
  const hasTopic = topics.some((topic) => topic.slug === channel.label);
  const { sourceId } = channel;
  // Nothing watched to show, so the channel's newest videos stand in.
  const unwatched = channel.samples.length === 0;
  const preview = useChannelPreview(channel.channelId, unwatched && sourceId !== null);
  const samples = unwatched ? (preview.data ?? []) : channel.samples;

  const choose = (slug: string) => {
    const kind = excluded.some((label) => label.slug === slug) ? "excluded_labels" : "topics";
    const to = slug === NO_LABEL ? null : slug;
    // The row may be gone by then: a changed suggestion leaves the "to review" tab.
    setLabel
      .mutateAsync({ channel, choice: to === null ? null : { kind, slug: to } })
      .then(() => {
        if (channel.state === "pending") askChangeReason(channel.name, { viewerId, channelId: channel.channelId, from: channel.label, to });
      })
      .catch(onError);
  };

  return (
    <TableRow className="align-top">
      <TableCell className="min-w-56 max-md:basis-full">
        <span className="font-medium">{channel.name}</span>
        {suggestion && (
          <p className="mt-1 flex items-start gap-2 text-sm text-muted-foreground">
            <Badge variant={suggestion.confidence === "low" ? "secondary" : "outline"} className="shrink-0 whitespace-nowrap font-normal">
              {t(`labels.confidence.${suggestion.confidence}`)}
            </Badge>
            {suggestion.reason}
          </p>
        )}
        {unwatched && (
          <p className="mt-2 text-xs text-muted-foreground">
            {t(preview.isPending ? "labels.previewLoading" : samples.length > 0 ? "labels.newestVideos" : "labels.noPreview")}
          </p>
        )}
        <VideoSamples samples={samples} />
      </TableCell>
      <TableCell className="tabular-nums max-md:grow md:text-right">
        {channel.count > 0 ? (
          <>
            <span className="text-muted-foreground md:hidden">{t("history.views")} </span>
            {channel.count}
          </>
        ) : (
          <span className="whitespace-nowrap text-muted-foreground">{t("labels.neverWatched")}</span>
        )}
      </TableCell>
      <TableCell className="max-md:order-last max-md:basis-full">
        <div className="flex items-center gap-1">
          <Select value={value} disabled={saving} onValueChange={choose}>
            <SelectTrigger className="h-9 w-full md:w-36" aria-label={`${channel.name} · ${t("labels.label")}`}>
              <SelectValue placeholder={t("labels.choose")} />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectLabel>{t("labels.groupTopics")}</SelectLabel>
                {topics.map((topic) => (
                  <SelectItem key={topic.slug} value={topic.slug}>
                    {topic.name}
                  </SelectItem>
                ))}
              </SelectGroup>
              {/* A whitelisted channel must keep a topic. */}
              {!channel.enabled && (
                <SelectGroup>
                  <SelectLabel>{t("labels.groupExcluded")}</SelectLabel>
                  {excluded.map((label) => (
                    <SelectItem key={label.slug} value={label.slug}>
                      {label.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
              {!channel.enabled && <SelectSeparator />}
              {!channel.enabled && <SelectItem value={NO_LABEL}>{t("labels.none")}</SelectItem>}
            </SelectContent>
          </Select>
          {channel.state === "pending" && (
            <IconButton icon={Check} label={t("labels.confirm")} loading={confirm.isPending} disabled={saving} onClick={() => confirm.mutate([channel], { onError })} />
          )}
        </div>
      </TableCell>
      <TableCell>
        {hasTopic && sourceId && (
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground md:hidden">{t("labels.whitelist")}</span>
            <Switch
              checked={channel.enabled}
              disabled={saving}
              onCheckedChange={(enabled) => updateSource.mutate({ id: sourceId, enabled }, { onError })}
              aria-label={`${channel.name} · ${t("labels.whitelist")}`}
              title={t("labels.whitelistHint")}
            />
          </div>
        )}
      </TableCell>
      <TableCell>
        <IconButton icon={ExternalLink} label={t("actions.openOnYouTube")} onClick={() => window.open(youtubeUrl("channel", channel.channelId), "_blank", "noreferrer")} />
      </TableCell>
    </TableRow>
  );
}
