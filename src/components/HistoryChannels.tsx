import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Source } from "@shared/types.ts";
import type { WatchCategory, WatchSummary } from "@shared/watchHistory.ts";
import { HistoryChannelRow } from "@/components/HistoryChannelRow";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

type ChannelTab = "all" | WatchCategory;

const TABS: ChannelTab[] = ["all", "other", "ai", "whitelist"];
const MAX_ROWS = 50;

export function HistoryChannels({ summary, sources }: { summary: WatchSummary; sources: Source[] }) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<ChannelTab>("all");
  const inTab = (key: ChannelTab) => summary.channels.filter((channel) => key === "all" || channel.category === key);
  const matching = inTab(tab);
  const sourceByChannel = new Map(sources.map((source) => [source.youtubeId, source]));

  return (
    <Card>
      <CardHeader className="space-y-3">
        <div className="space-y-1.5">
          <CardTitle>{t("history.channelsTitle")}</CardTitle>
          <CardDescription>{t("history.channelsDescription")}</CardDescription>
        </div>
        <Tabs value={tab} onValueChange={(value) => setTab(value as ChannelTab)} className="overflow-x-auto">
          <TabsList>
            {TABS.map((key) => (
              <TabsTrigger key={key} value={key}>
                {t("history.tab", { name: key === "all" ? t("history.tabAll") : t(`history.categories.${key}`), count: inTab(key).length })}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {tab === "ai" && <p className="text-sm text-muted-foreground">{t("history.aiAdvice")}</p>}
      </CardHeader>
      <CardContent className="space-y-3">
        {matching.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("history.noChannels")}</p>
        ) : (
          <Table stacked>
            <TableHeader>
              <TableRow>
                <TableHead>{t("history.channel")}</TableHead>
                <TableHead className="w-20 text-right">{t("history.views")}</TableHead>
                <TableHead className="w-32">{t("history.lastWatched")}</TableHead>
                <TableHead>
                  <span className="sr-only">{t("history.actions")}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {matching.slice(0, MAX_ROWS).map((channel) => (
                <HistoryChannelRow key={channel.channelId} channel={channel} source={sourceByChannel.get(channel.channelId)} />
              ))}
            </TableBody>
          </Table>
        )}
        {matching.length > MAX_ROWS && <p className="text-sm text-muted-foreground">{t("history.moreChannels", { shown: MAX_ROWS, count: matching.length })}</p>}
        {summary.unknownChannel > 0 && <p className="text-sm text-muted-foreground">{t("history.unknownChannel", { count: summary.unknownChannel })}</p>}
      </CardContent>
    </Card>
  );
}
