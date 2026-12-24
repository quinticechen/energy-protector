import { useTranslation } from "react-i18next";
import { Link2, Unlink } from "lucide-react";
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
import type { Viewer } from "@/hooks/useViewers";
import { useStartYouTubeLink, useUnlinkYouTube, YouTubeLinkError } from "@/hooks/useYouTubeLink";

/** Which YouTube channel the playlists go to, and linking or unlinking it (owners only). */
export function YouTubeLinkStatus({ viewer, canEdit }: { viewer: Viewer; canEdit: boolean }) {
  const { t } = useTranslation();
  const start = useStartYouTubeLink();
  const unlink = useUnlinkYouTube();

  const onError = (error: Error) => {
    const code = error instanceof YouTubeLinkError ? error.code : "generic";
    toast.error(t(`youtube.errors.${code}`, { message: error.message }));
  };

  return (
    <div className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
      <span className="flex-1">
        {viewer.linked ? t("youtube.linked", { channel: viewer.channelTitle }) : t(canEdit ? "youtube.notLinked" : "youtube.askOwner")}
      </span>
      {canEdit && (
        <IconButton
          icon={Link2}
          label={viewer.linked ? t("youtube.relink") : t("youtube.link")}
          variant={viewer.linked ? "ghost" : "default"}
          loading={start.isPending}
          onClick={() => start.mutate(viewer.id, { onError })}
        />
      )}
      {canEdit && viewer.linked && (
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <IconButton icon={Unlink} label={t("youtube.unlink")} loading={unlink.isPending} />
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("youtube.unlinkTitle", { name: viewer.name })}</AlertDialogTitle>
              <AlertDialogDescription>{t("youtube.unlinkBody")}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t("actions.cancel")}</AlertDialogCancel>
              <AlertDialogAction onClick={() => unlink.mutate(viewer.id, { onSuccess: () => toast.success(t("youtube.unlinked")), onError })}>
                {t("youtube.unlink")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}
