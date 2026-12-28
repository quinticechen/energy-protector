import { useTranslation } from "react-i18next";
import { CircleStop, Plug, Settings, ThumbsDown } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { ExtensionLastRun } from "@/components/ExtensionLastRun";
import { IconButton } from "@/components/IconButton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useCleanupStatus, useRunCleanup, useStopCleanup } from "@/hooks/useCleanup";
import { useViewerContext } from "@/hooks/useViewers";

/** What happens on YouTube to channels marked 不推薦, and what the viewer allowed. */
export function CleanupCard() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { current, email } = useViewerContext();
  const status = useCleanupStatus(current.id);
  const run = useRunCleanup();
  const stop = useStopCleanup();

  if (status.isPending) return <Skeleton className="h-40 w-full" />;
  if (status.isError) return <p className="text-sm text-destructive">{t("common.loadError", { message: status.error.message })}</p>;

  const { allowDislike, allowUnsubscribe, openDislikes, openUnsubscribes, disliked, unsubscribed, allowHide, openHides, hidden, extension } = status.data;
  const allowed = allowDislike || allowUnsubscribe || allowHide;
  const open = (allowDislike ? openDislikes : 0) + (allowUnsubscribe ? openUnsubscribes : 0);
  const isOwner = current.managers.some((manager) => manager.email === email && manager.role === "owner");
  const onError = (error: Error) => toast.error(t("cleanup.error", { message: error.message }));

  const runNow = () =>
    run.mutate(undefined, {
      onSuccess: (result) => {
        if (result.error) toast.error(t("cleanup.stopped", { disliked: result.disliked, unsubscribed: result.unsubscribed, message: result.error }), { duration: 10_000 });
        else if (result.disliked + result.unsubscribed + result.skipped === 0) toast.info(t("cleanup.limitReached"));
        else toast.success(t("cleanup.ran", { disliked: result.disliked, unsubscribed: result.unsubscribed }));
      },
      onError,
    });

  const rows = [
    { key: "dislike", allowed: allowDislike, open: openDislikes, done: disliked },
    { key: "unsubscribe", allowed: allowUnsubscribe, open: openUnsubscribes, done: unsubscribed },
    { key: "hide", allowed: allowHide, open: openHides, done: hidden },
  ] as const;

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
        <div className="space-y-1.5">
          <CardTitle>{t("cleanup.title")}</CardTitle>
          <CardDescription>{t(allowed ? "cleanup.description" : "cleanup.notAllowed")}</CardDescription>
        </div>
        <div className="flex gap-1">
          {allowed ? (
            <>
              {allowHide && isOwner && <IconButton icon={Plug} label={t("extension.title")} variant={extension ? "ghost" : "default"} onClick={() => navigate("/viewers")} />}
              <IconButton icon={ThumbsDown} label={t("cleanup.run")} variant="default" disabled={open === 0} loading={run.isPending} onClick={runNow} />
              {isOwner && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <IconButton icon={CircleStop} label={t("cleanup.stop")} loading={stop.isPending} />
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>{t("cleanup.stopTitle")}</AlertDialogTitle>
                      <AlertDialogDescription>{t("cleanup.stopBody")}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>{t("actions.cancel")}</AlertDialogCancel>
                      <AlertDialogAction onClick={() => stop.mutate(undefined, { onError })}>{t("cleanup.stop")}</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
            </>
          ) : (
            <IconButton icon={Settings} label={t("cleanup.askConsent")} variant="default" onClick={() => navigate("/viewers")} />
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <ul className="divide-y rounded-md border">
          {rows.map((row) => (
            <li key={row.key} className="flex flex-wrap items-center justify-between gap-x-4 px-3 py-2 tabular-nums">
              <span className="font-medium">{t(`cleanup.${row.key}`)}</span>
              <span className="text-muted-foreground">{t(row.allowed ? "cleanup.progress" : "cleanup.progressNotAllowed", { open: row.open, done: row.done })}</span>
            </li>
          ))}
        </ul>
        {allowHide ? (
          extension ? <ExtensionLastRun extension={extension} /> : <p className="text-muted-foreground">{t("extension.notConnected")}</p>
        ) : (
          <p className="text-muted-foreground">{t("cleanup.byHand")}</p>
        )}
      </CardContent>
    </Card>
  );
}
