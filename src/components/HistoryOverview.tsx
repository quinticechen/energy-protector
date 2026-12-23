import { useTranslation } from "react-i18next";
import type { WatchSummary } from "@shared/watchHistory.ts";
import { ColumnChart, type Column } from "@/components/ColumnChart";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { CATEGORY_COLORS, formatCalendarDate, percent, WATCH_CATEGORIES } from "@/lib/watchHistory";

const MAX_TICKS = 6;
const HOUR_TICK_STEP = 6;

export function HistoryOverview({ summary }: { summary: WatchSummary }) {
  const { t, i18n } = useTranslation();
  const { counts, total, trend, unit } = summary;

  const tiles = [
    { key: "total", value: String(total), hint: t("history.tiles.totalHint", { days: summary.activeDays }) },
    { key: "whitelist", value: `${percent(counts.whitelist, total)}%`, hint: t("history.tiles.whitelistHint", { count: counts.whitelist }) },
    { key: "ai", value: `${percent(counts.ai, total)}%`, hint: t("history.tiles.aiHint", { count: counts.ai }) },
    { key: "days", value: `${summary.whitelistDays} / ${summary.activeDays}`, hint: t("history.tiles.daysHint") },
  ];

  const tickEvery = Math.ceil(trend.length / MAX_TICKS);
  const tickFormat: Intl.DateTimeFormatOptions = unit === "month" ? { year: "numeric", month: "numeric" } : { month: "numeric", day: "numeric" };
  const trendColumns: Column[] = trend.map((bucket, index) => ({
    key: bucket.start,
    title:
      unit === "month"
        ? formatCalendarDate(bucket.start, i18n.language, { year: "numeric", month: "long" })
        : unit === "week"
          ? t("history.weekOf", { date: formatCalendarDate(bucket.start, i18n.language, { month: "long", day: "numeric" }) })
          : formatCalendarDate(bucket.start, i18n.language, { month: "long", day: "numeric", weekday: "short" }),
    tick: index % tickEvery === 0 ? formatCalendarDate(bucket.start, i18n.language, tickFormat) : undefined,
    segments: WATCH_CATEGORIES.map((category) => ({
      key: category,
      label: t(`history.categories.${category}`),
      value: bucket.counts[category],
      colorClass: CATEGORY_COLORS[category],
    })),
  }));

  const hourColumns: Column[] = summary.hours.map((value, hour) => ({
    key: String(hour),
    title: `${hour}:00–${hour + 1}:00`,
    tick: hour % HOUR_TICK_STEP === 0 ? `${hour}:00` : undefined,
    segments: [{ key: "views", label: t("history.views"), value, colorClass: "bg-primary" }],
  }));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {tiles.map((tile) => (
          <Card key={tile.key}>
            <CardContent className="space-y-1 p-4">
              <p className="text-sm text-muted-foreground">{t(`history.tiles.${tile.key}`)}</p>
              <p className="text-2xl font-semibold">{tile.value}</p>
              <p className="text-xs text-muted-foreground">{tile.hint}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t(`history.trend.${unit}`)}</CardTitle>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
              {WATCH_CATEGORIES.map((category) => (
                <span key={category} className="flex items-center gap-1.5">
                  <span className={cn("h-2.5 w-2.5 rounded-sm", CATEGORY_COLORS[category])} aria-hidden />
                  {t(`history.categories.${category}`)}
                </span>
              ))}
            </div>
          </CardHeader>
          <CardContent>
            <ColumnChart label={t(`history.trend.${unit}`)} columns={trendColumns} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("history.hoursTitle")}</CardTitle>
            <CardDescription>{t("history.hoursDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ColumnChart label={t("history.hoursTitle")} columns={hourColumns} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
