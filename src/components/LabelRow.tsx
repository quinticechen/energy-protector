import { useTranslation } from "react-i18next";
import { Check, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import type { ExcludedLabel, LabelledChannel } from "@shared/labels.ts";
import type { Topic } from "@shared/types.ts";
import { IconButton } from "@/components/IconButton";
import { VideoSamples } from "@/components/VideoSamples";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { TableCell, TableRow } from "@/components/ui/table";
import { useConfirmLabels, useSetLabel } from "@/hooks/useLabels";
import { useUpdateSource } from "@/hooks/useSources";
import { youtubeUrl } from "@/lib/format";

/** Radix Select cannot use an empty value for "no label". */
const NO_LABEL = "none";

export function LabelRow({ channel, topics, excluded }: { channel: LabelledChannel; topics: Topic[]; excluded: ExcludedLabel[] }) {
  const { t } = useTranslation();
  const setLabel = useSetLabel();
  const confirm = useConfirmLabels();
  const updateSource = useUpdateSource();
  const saving = setLabel.isPending || confirm.isPending || updateSource.isPending;
  const onError = (error: Error) => toast.error(t("labels.saveError", { message: error.message }));

  const value = channel.label ?? (channel.state === "confirmed" ? NO_LABEL : "");
  const hasTopic = topics.some((topic) => topic.slug === channel.label);
  const { sourceId } = channel;

  const choose = (slug: string) => {
    const kind = excluded.some((label) => label.slug === slug) ? "excluded_labels" : "topics";
    setLabel.mutate({ channel, choice: slug === NO_LABEL ? null : { kind, slug } }, { onError });
  };

  return (
    <TableRow className="align-top">
      <TableCell className="min-w-56">
        <span className="font-medium">{channel.name}</span>
        <VideoSamples samples={channel.samples} />
      </TableCell>
      <TableCell className="text-right tabular-nums">{channel.count}</TableCell>
      <TableCell>
        <div className="flex items-center gap-1">
          <Select value={value} disabled={saving} onValueChange={choose}>
            <SelectTrigger className="h-9 w-36" aria-label={`${channel.name} · ${t("labels.label")}`}>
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
          <Switch
            checked={channel.enabled}
            disabled={saving}
            onCheckedChange={(enabled) => updateSource.mutate({ id: sourceId, enabled }, { onError })}
            aria-label={`${channel.name} · ${t("labels.whitelist")}`}
            title={t("labels.whitelistHint")}
          />
        )}
      </TableCell>
      <TableCell>
        <IconButton icon={ExternalLink} label={t("actions.openOnYouTube")} onClick={() => window.open(youtubeUrl("channel", channel.channelId), "_blank", "noreferrer")} />
      </TableCell>
    </TableRow>
  );
}
