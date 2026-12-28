import { useTranslation } from "react-i18next";
import { Plug, ShieldCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { ExtensionLastRun } from "@/components/ExtensionLastRun";
import { IconButton } from "@/components/IconButton";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useBrowserExtension, useCleanupStatus, useConnectExtension, type CleanupStatus } from "@/hooks/useCleanup";
import type { Viewer } from "@/hooks/useViewers";
import { consentPath } from "@/hooks/useYouTubeLink";
import { formatDateTime } from "@/lib/format";

type SetupState = "off" | "attention" | "on";

function stateOf({ allowDislike, allowUnsubscribe, allowHide, extension }: CleanupStatus): SetupState {
  if (!allowDislike && !allowUnsubscribe && !allowHide) return "off";
  if (allowHide && (!extension || (extension.status !== null && extension.status !== "ok"))) return "attention";
  return "on";
}

const BADGES = { off: "outline", attention: "destructive", on: "default" } as const;

/** Whether clearing 不推薦 channels works for one viewer, and the next step if it does not. */
export function CleanupSetup({ viewer, canEdit }: { viewer: Viewer; canEdit: boolean }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const status = useCleanupStatus(viewer.id);
  const browser = useBrowserExtension();
  const connect = useConnectExtension(viewer.id);

  if (status.isPending) return <Skeleton className="h-28 w-full" />;
  if (status.isError) return <p className="text-sm text-destructive">{t("common.loadError", { message: status.error.message })}</p>;

  const { allowDislike, allowUnsubscribe, allowHide, agreedAt, extension, openHides, hidden } = status.data;
  const state = stateOf(status.data);
  const agreed = [allowDislike && "cleanup.dislike", allowUnsubscribe && "cleanup.unsubscribe", allowHide && "cleanup.hide"].filter((key) => key !== false);
  const here = extension !== null && (browser.data?.viewerIds.includes(viewer.id) ?? false);
  const ready = browser.data ? !browser.data.outdated : false;

  const connectHere = () =>
    connect.mutate(undefined, {
      onSuccess: () => toast.success(t("extension.connected")),
      onError: (error) => toast.error(t("extension.error", { message: error.message === "extension_refused" ? t("extension.refused") : error.message })),
    });

  return (
    <section className="space-y-2">
      <div className="flex items-center gap-2 pt-2">
        <h3 className="text-sm font-medium">{t("cleanupSetup.title")}</h3>
        <Badge variant={BADGES[state]}>{t(`cleanupSetup.states.${state}`)}</Badge>
      </div>
      <ul className="divide-y rounded-md border text-sm">
        <li className="flex items-center gap-2 px-3 py-2">
          <div className="flex-1">
            <p className="font-medium">{t("cleanupSetup.consent")}</p>
            <p className="text-muted-foreground">
              {agreedAt && agreed.length > 0
                ? t("cleanupSetup.agreed", { items: agreed.map((key) => t(key)).join(t("cleanupSetup.separator")), date: formatDateTime(agreedAt, i18n.language) })
                : t(viewer.linked ? "cleanupSetup.notAgreed" : "cleanupSetup.notLinked")}
            </p>
          </div>
          {canEdit && <IconButton icon={ShieldCheck} label={t("cleanupSetup.askHere")} variant={state === "off" ? "default" : "ghost"} onClick={() => navigate(consentPath(viewer.id))} />}
        </li>
        <li className="flex items-center gap-2 px-3 py-2">
          <div className="flex-1">
            <p className="font-medium">{t("cleanupSetup.extension")}</p>
            {!allowHide ? (
              <p className="text-muted-foreground">{t("cleanupSetup.hideFirst")}</p>
            ) : !extension ? (
              <p className="text-destructive">{t(ready ? "cleanupSetup.connectNow" : "cleanupSetup.installFirst")}</p>
            ) : (
              <>
                <p className="text-muted-foreground">
                  {t(here ? "cleanupSetup.here" : ready ? "cleanupSetup.elsewhere" : "cleanupSetup.connected")} {t("cleanupSetup.progress", { open: openHides, done: hidden })}
                </p>
                <ExtensionLastRun extension={extension} />
              </>
            )}
          </div>
          {canEdit && allowHide && ready && !here && (
            <IconButton icon={Plug} label={t(extension ? "cleanupSetup.moveHere" : "extension.connect")} variant={extension ? "ghost" : "default"} loading={connect.isPending} onClick={connectHere} />
          )}
        </li>
      </ul>
    </section>
  );
}
