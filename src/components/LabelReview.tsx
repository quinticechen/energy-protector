import { useState } from "react";
import { useTranslation } from "react-i18next";
import { CheckCheck } from "lucide-react";
import { toast } from "sonner";
import { CONFIDENCES, type ExcludedLabel, type LabelledChannel, type LabelState } from "@shared/labels.ts";
import type { Topic } from "@shared/types.ts";
import { IconButton } from "@/components/IconButton";
import { LabelRow } from "@/components/LabelRow";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useConfirmLabels, type StoredSuggestion } from "@/hooks/useLabels";

const STATES: LabelState[] = ["pending", "unlabelled", "automatic", "confirmed"];
const ALL = "all";
const MAX_ROWS = 100;

interface LabelReviewProps {
  channels: LabelledChannel[];
  topics: Topic[];
  excluded: ExcludedLabel[];
  suggestions: Map<string, StoredSuggestion>;
}

export function LabelReview({ channels, topics, excluded, suggestions }: LabelReviewProps) {
  const { t } = useTranslation();
  const confirm = useConfirmLabels();
  const [state, setState] = useState<LabelState>("pending");
  const [chosenLabel, setChosenLabel] = useState(ALL);
  const [confidence, setConfidence] = useState<string>(ALL);

  const inState = channels.filter((channel) => channel.state === state);
  const countOf = (label: string) => inState.filter((channel) => channel.label === label).length;
  const options = [...topics, ...excluded].map(({ slug, name }) => ({ value: slug, name })).filter((option) => countOf(option.value) > 0);
  // The chosen label can run out of channels while reviewing.
  const label = options.some((option) => option.value === chosenLabel) ? chosenLabel : ALL;
  const suggestionOf = (channel: LabelledChannel) => {
    const suggestion = channel.state === "pending" ? suggestions.get(channel.channelId) : undefined;
    return suggestion?.label === channel.label ? suggestion : undefined;
  };
  const matching = inState.filter(
    (channel) =>
      (label === ALL || channel.label === label) && (state !== "pending" || confidence === ALL || suggestionOf(channel)?.confidence === confidence),
  );
  const shown = matching.slice(0, MAX_ROWS);

  return (
    <Card>
      <CardHeader className="space-y-3">
        <div className="space-y-1.5">
          <CardTitle>{t("labels.reviewTitle")}</CardTitle>
          <CardDescription>{t("labels.reviewDescription")}</CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Tabs className="max-w-full" value={state} onValueChange={(value) => setState(value as LabelState)}>
            <TabsList>
              {STATES.map((key) => (
                <TabsTrigger key={key} value={key}>
                  {t("history.tab", { name: t(`labels.states.${key}`), count: channels.filter((channel) => channel.state === key).length })}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          {options.length > 0 && (
            <Select value={label} onValueChange={setChosenLabel}>
              <SelectTrigger className="h-9 w-44" aria-label={t("labels.filter")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t("history.tab", { name: t("labels.allLabels"), count: inState.length })}</SelectItem>
                {options.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {t("history.tab", { name: option.name, count: countOf(option.value) })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {state === "pending" && (
            <Select value={confidence} onValueChange={setConfidence}>
              <SelectTrigger className="h-9 w-36" aria-label={t("labels.confidenceFilter")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t("labels.confidence.all")}</SelectItem>
                {CONFIDENCES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {t(`labels.confidence.${value}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {/* One label at a time, and only the rows on screen, so nothing is confirmed unseen. */}
          {state === "pending" && label !== ALL && shown.length > 0 && (
            <IconButton
              icon={CheckCheck}
              variant="default"
              label={t("labels.confirmAll", { count: shown.length })}
              loading={confirm.isPending}
              onClick={() =>
                confirm.mutate(shown, {
                  onSuccess: () => toast.success(t("labels.confirmed", { count: shown.length })),
                  onError: (error) => toast.error(t("labels.saveError", { message: error.message })),
                })
              }
            />
          )}
        </div>
        <p className="text-sm text-muted-foreground">{t(`labels.hints.${state}`)}</p>
      </CardHeader>
      <CardContent className="space-y-3">
        {shown.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("history.noChannels")}</p>
        ) : (
          <Table stacked>
            <TableHeader>
              <TableRow>
                <TableHead>{t("history.channel")}</TableHead>
                <TableHead className="w-20 text-right">{t("history.views")}</TableHead>
                <TableHead className="w-52">{t("labels.label")}</TableHead>
                <TableHead className="w-24">{t("labels.whitelist")}</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((channel) => (
                <LabelRow key={channel.channelId} channel={channel} topics={topics} excluded={excluded} suggestion={suggestionOf(channel)} />
              ))}
            </TableBody>
          </Table>
        )}
        {matching.length > shown.length && <p className="text-sm text-muted-foreground">{t("history.moreChannels", { shown: shown.length, count: matching.length })}</p>}
      </CardContent>
    </Card>
  );
}
