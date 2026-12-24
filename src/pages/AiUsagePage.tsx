import { useTranslation } from "react-i18next";
import { PROPOSAL_CREDITS } from "@shared/aiLabels.ts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAiAllowance, useAiUsage } from "@/hooks/useAiUsage";
import { useViewerContext } from "@/hooks/useViewers";
import { groupUsage, type AiStep } from "@/lib/aiUsage";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

const STEPS: AiStep[] = ["propose", "label"];
/** From here on the bar warns. */
const LOW_SHARE = 0.1;

export function AiUsagePage() {
  const { t, i18n } = useTranslation();
  const { current } = useViewerContext();
  const allowance = useAiAllowance();
  const usage = useAiUsage(allowance.data?.monthStart);
  const error = allowance.error ?? usage.error;

  if (error) return <p className="text-sm text-destructive">{t("common.loadError", { message: error.message })}</p>;
  if (!allowance.data || !usage.data) return <Skeleton className="h-96 w-full" />;

  const { unlimited, limit, used, remaining, resetsAt } = allowance.data;
  const number = (value: number) => value.toLocaleString(i18n.language);
  const low = remaining <= limit * LOW_SHARE;
  const runs = groupUsage(usage.data);
  const total = usage.data.reduce((sum, row) => sum + row.channels, 0);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>{t("aiUsage.title")}</CardTitle>
          <CardDescription>{t("aiUsage.description", { name: current.name })}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {unlimited ? (
            <div className="space-y-2">
              <p className="text-3xl font-semibold">{t("aiUsage.unlimited")}</p>
              <p className="text-sm text-muted-foreground">
                {t("aiUsage.unlimitedHint")} {t("aiUsage.usedTotal", { used: number(total) })}
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">{t("aiUsage.remaining")}</p>
              <p className="text-3xl font-semibold tabular-nums">
                {number(remaining)}
                <span className="ml-2 text-base font-normal text-muted-foreground">{t("aiUsage.ofLimit", { limit: number(limit) })}</span>
              </p>
              <div
                className="h-3 overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-label={t("aiUsage.used", { used: number(used) })}
                aria-valuemin={0}
                aria-valuemax={limit}
                aria-valuenow={Math.min(used, limit)}
              >
                <div className={cn("h-full rounded-full", low ? "bg-destructive" : "bg-primary")} style={{ width: `${limit > 0 ? Math.min(100, (used / limit) * 100) : 100}%` }} />
              </div>
              <p className="flex flex-wrap justify-between gap-x-4 text-sm text-muted-foreground">
                <span>{t("aiUsage.used", { used: number(used) })}</span>
                <span>{t("aiUsage.resets", { date: formatDate(resetsAt, i18n.language) })}</span>
              </p>
            </div>
          )}
          {remaining === 0 && <p className="text-sm text-destructive">{t("aiUsage.empty")}</p>}
          <dl className="grid gap-3 sm:grid-cols-2">
            {STEPS.map((step) => (
              <div key={step} className="rounded-md border p-3">
                <dt className="text-sm font-medium">{t(`aiUsage.steps.${step}`)}</dt>
                <dd className="mt-1 text-sm text-muted-foreground">{t(`aiUsage.stepHints.${step}`, { count: PROPOSAL_CREDITS })}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("aiUsage.historyTitle")}</CardTitle>
          {!unlimited && total !== used && <CardDescription>{t("aiUsage.exemptNote")}</CardDescription>}
        </CardHeader>
        <CardContent>
          {runs.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("aiUsage.noHistory")}</p>
          ) : (
            <Table stacked>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("aiUsage.when")}</TableHead>
                  <TableHead>{t("aiUsage.what")}</TableHead>
                  <TableHead>{t("aiUsage.who")}</TableHead>
                  <TableHead className="text-right">{t("aiUsage.amount")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {runs.map((run) => (
                  <TableRow key={`${run.createdAt}-${run.step}`}>
                    <TableCell className="whitespace-nowrap text-muted-foreground max-md:order-last">{formatDateTime(run.createdAt, i18n.language)}</TableCell>
                    <TableCell className="font-medium max-md:grow">{t(`aiUsage.steps.${run.step}`)}</TableCell>
                    <TableCell className="break-all text-muted-foreground max-md:order-last">{run.email}</TableCell>
                    <TableCell className="text-right tabular-nums">{number(run.channels)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
