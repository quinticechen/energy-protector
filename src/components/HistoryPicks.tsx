import { useTranslation } from "react-i18next";
import type { PickSummary } from "@shared/watchHistory.ts";
import type { Topic } from "@shared/types.ts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { percent } from "@/lib/watchHistory";

export function HistoryPicks({ summary, topics }: { summary: PickSummary; topics: Topic[] }) {
  const { t } = useTranslation();
  const names = new Map(topics.map((topic) => [topic.slug, topic.name]));
  const maxViews = Math.max(1, ...summary.topics.map((topic) => topic.views));

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("history.picks.title")}</CardTitle>
        <CardDescription>
          {t("history.picks.summary", {
            picks: summary.picks,
            watched: summary.watchedPicks,
            percent: percent(summary.watchedPicks, summary.picks),
          })}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {summary.topics.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("history.picks.topic")}</TableHead>
                <TableHead className="w-1/2">{t("history.picks.views")}</TableHead>
                <TableHead className="whitespace-nowrap text-right">{t("history.picks.watched")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {summary.topics.map((topic) => (
                <TableRow key={topic.topicSlug ?? "none"}>
                  <TableCell className="whitespace-nowrap py-3 font-medium">
                    {topic.topicSlug ? (names.get(topic.topicSlug) ?? topic.topicSlug) : t("history.picks.noTopic")}
                  </TableCell>
                  <TableCell className="py-3">
                    <div className="flex items-center gap-2 tabular-nums">
                      <span className="h-3 rounded-r bg-primary" style={{ width: `${(topic.views / maxViews) * 80}%` }} aria-hidden />
                      {topic.views}
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap py-3 text-right tabular-nums">
                    {topic.watchedPicks} / {topic.picks}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <p className="text-sm text-muted-foreground">{t("history.picks.note")}</p>
      </CardContent>
    </Card>
  );
}
