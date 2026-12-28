import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Trash2, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { MAX_VIEWER_NAME } from "@/components/CreateViewerCard";
import { CleanupSetup } from "@/components/CleanupSetup";
import { IconButton } from "@/components/IconButton";
import { InlineField } from "@/components/InlineField";
import { YouTubeLinkStatus } from "@/components/YouTubeLinkStatus";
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
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  useAddManager,
  useDeleteViewer,
  useRemoveManager,
  useRenameViewer,
  useSetManagerRole,
  useViewerContext,
  type ManagerRole,
  type Viewer,
} from "@/hooks/useViewers";
import { youTubeLinkErrorCode } from "@/lib/youtubeLinkApi";

/** One viewer: name, YouTube link and managers. Only owners can change them. */
export function ViewerCard({ viewer }: { viewer: Viewer }) {
  const { t } = useTranslation();
  const { email: myEmail } = useViewerContext();
  const rename = useRenameViewer();
  const remove = useDeleteViewer();
  const addManager = useAddManager(viewer.id);
  const setRole = useSetManagerRole(viewer.id);
  const removeManager = useRemoveManager(viewer.id);
  const [email, setEmail] = useState("");

  const isOwner = viewer.managers.some((manager) => manager.email === myEmail && manager.role === "owner");
  const owners = viewer.managers.filter((manager) => manager.role === "owner").length;
  const onError = (error: Error) => {
    if (youTubeLinkErrorCode(error) === "revoke_failed") toast.error(t("youtube.errors.revoke_failed"));
    else toast.error(error.message.includes("last_owner") ? t("viewers.lastOwner") : t("viewers.error", { message: error.message }));
  };

  const invite = (event: FormEvent) => {
    event.preventDefault();
    const address = email.trim().toLowerCase();
    if (!address) return;
    if (viewer.managers.some((manager) => manager.email === address)) {
      toast.error(t("viewers.alreadyManager"));
      return;
    }
    addManager.mutate(address, {
      onSuccess: () => {
        setEmail("");
        toast.success(t("viewers.managerAdded", { email: address }));
      },
      onError,
    });
  };

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
        <div className="flex-1 space-y-1.5">
          <CardTitle className={isOwner ? "sr-only" : undefined}>{viewer.name}</CardTitle>
          {isOwner && (
            <InlineField
              value={viewer.name}
              aria-label={t("viewers.name")}
              maxLength={MAX_VIEWER_NAME}
              className="h-9 max-w-xs font-medium"
              onSave={(name, revert) => {
                if (!name) revert();
                else
                  rename.mutate(
                    { id: viewer.id, name },
                    {
                      onError: (error) => {
                        revert();
                        onError(error);
                      },
                    },
                  );
              }}
            />
          )}
        </div>
        {isOwner && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <IconButton icon={Trash2} label={t("viewers.delete", { name: viewer.name })} className="text-destructive hover:text-destructive" loading={remove.isPending} />
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t("viewers.deleteTitle", { name: viewer.name })}</AlertDialogTitle>
                <AlertDialogDescription>{t("viewers.deleteBody")}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t("actions.cancel")}</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  onClick={() => remove.mutate(viewer, { onSuccess: () => toast.success(t("sources.deleted")), onError })}
                >
                  {t("actions.delete")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        <h3 className="text-sm font-medium">YouTube</h3>
        <YouTubeLinkStatus viewer={viewer} canEdit={isOwner} />
        <CleanupSetup viewer={viewer} canEdit={isOwner} />
        <h3 className="pt-2 text-sm font-medium">{t("viewers.managers")}</h3>
        <ul className="divide-y rounded-md border">
          {viewer.managers.map((manager) => {
            const isLastOwner = manager.role === "owner" && owners === 1;
            const isMe = manager.email === myEmail;
            return (
              <li key={manager.email} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                <span className="flex-1 truncate">
                  {manager.email}
                  {isMe && <span className="text-muted-foreground"> {t("viewers.you")}</span>}
                </span>
                {isOwner && !isLastOwner ? (
                  <Select value={manager.role} onValueChange={(role) => setRole.mutate({ email: manager.email, role: role as ManagerRole }, { onError })}>
                    <SelectTrigger className="h-8 w-28" aria-label={`${manager.email} · ${t("viewers.role")}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="owner">{t("viewers.roles.owner")}</SelectItem>
                      <SelectItem value="manager">{t("viewers.roles.manager")}</SelectItem>
                    </SelectContent>
                  </Select>
                ) : (
                  <span className="text-muted-foreground">{t(`viewers.roles.${manager.role}`)}</span>
                )}
                {(isOwner || isMe) && (
                  <IconButton
                    icon={X}
                    label={isLastOwner ? t("viewers.lastOwner") : isMe ? t("viewers.leave") : t("viewers.removeManager", { email: manager.email })}
                    disabled={isLastOwner}
                    loading={removeManager.isPending && removeManager.variables === manager.email}
                    onClick={() => removeManager.mutate(manager.email, { onError })}
                  />
                )}
              </li>
            );
          })}
        </ul>
        {isOwner && (
          <form onSubmit={invite} className="flex gap-2">
            <Input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder={t("viewers.emailPlaceholder")} aria-label={t("viewers.email")} className="flex-1" />
            <IconButton type="submit" icon={UserPlus} label={t("viewers.addManager")} variant="default" disabled={!email.trim()} loading={addManager.isPending} />
          </form>
        )}
        {isOwner && <p className="text-sm text-muted-foreground">{t("viewers.managersHint")}</p>}
      </CardContent>
    </Card>
  );
}
