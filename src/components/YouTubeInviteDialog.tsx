import { useTranslation } from "react-i18next";
import { Copy, Share2 } from "lucide-react";
import { toast } from "sonner";
import { IconButton } from "@/components/IconButton";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";

interface YouTubeInviteDialogProps {
  viewerName: string;
  /** The invitation link, or null while closed. */
  url: string | null;
  onClose: () => void;
}

/** Shows the link to send to the viewer. */
export function YouTubeInviteDialog({ viewerName, url, onClose }: YouTubeInviteDialogProps) {
  const { t } = useTranslation();
  const text = t("youtube.invite.message");

  const copy = () => {
    navigator.clipboard
      .writeText(`${text}\n${url}`)
      .then(() => toast.success(t("youtube.invite.copied")))
      .catch(() => toast.error(t("youtube.invite.copyFailed")));
  };
  // Closing the share sheet rejects; that is not an error.
  const share = () => void navigator.share({ text, url: url ?? undefined }).catch(() => undefined);

  return (
    <AlertDialog open={url !== null} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("youtube.invite.title", { name: viewerName })}</AlertDialogTitle>
          <AlertDialogDescription>{t("youtube.invite.body")}</AlertDialogDescription>
        </AlertDialogHeader>
        <div className="flex gap-2">
          <Input readOnly value={url ?? ""} aria-label={t("youtube.invite.link")} onFocus={(event) => event.target.select()} className="flex-1" />
          <IconButton icon={Copy} label={t("youtube.invite.copy")} variant="default" onClick={copy} />
          {"share" in navigator && <IconButton icon={Share2} label={t("youtube.invite.share")} variant="outline" onClick={share} />}
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("actions.close")}</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
