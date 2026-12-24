import { useTranslation } from "react-i18next";
import type { AiMark, ExcludedLabel } from "@shared/labels.ts";
import type { WatchSummary } from "@shared/watchHistory.ts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { percent } from "@/lib/watchHistory";

/** What kinds of excluded content were watched in the period. */
export function HistoryExcluded({ summary, marks, labels }: { summary: WatchSummary; marks: AiMark[]; labels: ExcludedLabel[] }) {
  const { t } = useTranslation();
  const labelByChannel = new Map(marks.map((mark) => [mark.channelId, mark.label]));
  const excluded = summary.channels.filter((channel) => channel.category === "ai");
  const rows = labels
    .map(({ slug, name }) => {
      const channels = excluded.filter((channel) => labelByChannel.get(channel.channelId) === slug);
      return { slug, name, channels: channels.length, views: channels.reduce((sum, channel) => sum + channel.count, 0) };
    })
    .filter((row) => row.views > 0)
    .sort((a, b) => b.views - a.views);
  if (rows.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("history.excluded.title")}</CardTitle>
        <CardDescription>{t("history.excluded.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("labels.label")}</TableHead>
              <TableHead className="w-1/2">{t("history.views")}</TableHead>
              <TableHead className="text-right">{t("history.excluded.share")}</TableHead>
              <TableHead className="text-right">{t("history.excluded.channels")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.slug}>
                <TableCell className="py-3 font-medium">{row.name}</TableCell>
                <TableCell className="py-3">
                  <div className="flex items-center gap-2 tabular-nums">
                    <span className="h-3 rounded-r bg-primary" style={{ width: `${(row.views / rows[0].views) * 80}%` }} aria-hidden />
                    {row.views}
                  </div>
                </TableCell>
                <TableCell className="py-3 text-right tabular-nums">{percent(row.views, summary.total)}%</TableCell>
                <TableCell className="py-3 text-right tabular-nums">{row.channels}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
