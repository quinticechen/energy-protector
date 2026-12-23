import { useRef, type ChangeEvent } from "react";
import { useTranslation } from "react-i18next";
import { ExternalLink, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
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
import { TakeoutImportError, useClearHistory, useImportHistory } from "@/hooks/useWatchHistory";
import { formatDateTime } from "@/lib/format";
import type { StoredHistory } from "@/lib/historyStore";

const TAKEOUT_URL = "https://takeout.google.com/settings/takeout/custom/youtube";
const STEPS = ["account", "history", "upload"] as const;

export function HistoryImportCard({ history }: { history: StoredHistory }) {
  const { t, i18n } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const importHistory = useImportHistory();
  const clear = useClearHistory();
  const hasHistory = history.entries.length > 0;

  const onError = (error: Error) => toast.error(t("history.errors.generic", { message: error.message }));

  const onFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ""; // Lets the same file be chosen again.
    if (!file) return;
    importHistory.mutate(file, {
      onSuccess: ({ added, adsSkipped, undated }) => {
        toast.success(t("history.imported", { added, ads: adsSkipped }));
        if (undated > 0) toast.warning(t("history.undated", { count: undated }));
      },
      onError: (error) => (error instanceof TakeoutImportError ? toast.error(t(`history.errors.${error.code}`)) : onError(error)),
    });
  };

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
        <div className="space-y-1.5">
          <CardTitle>{t("history.title")}</CardTitle>
          <CardDescription>
            {hasHistory && history.importedAt
              ? t("history.stored", { count: history.entries.length, date: formatDateTime(history.importedAt, i18n.language) })
              : t("history.description")}
          </CardDescription>
          <p className="text-sm text-muted-foreground">{t("history.privacy")}</p>
        </div>
        <div className="flex shrink-0 gap-1">
          <IconButton icon={ExternalLink} label={t("history.openTakeout")} onClick={() => window.open(TAKEOUT_URL, "_blank", "noreferrer")} />
          {(hasHistory || history.aiChannels.length > 0) && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <IconButton icon={Trash2} label={t("history.clear")} className="text-destructive hover:text-destructive" loading={clear.isPending} />
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t("history.clearTitle")}</AlertDialogTitle>
                  <AlertDialogDescription>{t("history.clearBody")}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{t("actions.cancel")}</AlertDialogCancel>
                  <AlertDialogAction
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    onClick={() => clear.mutate(undefined, { onSuccess: () => toast.success(t("history.cleared")), onError })}
                  >
                    {t("actions.delete")}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
          <IconButton icon={Upload} label={t("history.upload")} variant="default" loading={importHistory.isPending} onClick={() => input.current?.click()} />
          <input ref={input} type="file" accept=".html,.json,text/html,application/json" className="hidden" onChange={onFile} aria-label={t("history.upload")} />
        </div>
      </CardHeader>
      {!hasHistory && (
        <CardContent>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            {STEPS.map((step) => (
              <li key={step}>{t(`history.steps.${step}`)}</li>
            ))}
          </ol>
        </CardContent>
      )}
    </Card>
  );
}
