import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link2, Send } from "lucide-react";
import { toast } from "sonner";
import { IconButton } from "@/components/IconButton";
import { YouTubeInviteDialog } from "@/components/YouTubeInviteDialog";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCreateViewer, type Viewer } from "@/hooks/useViewers";
import { useCreateYouTubeInvite, useStartYouTubeLink, youTubeLinkErrorCode } from "@/hooks/useYouTubeLink";

/** Radix Select cannot use an empty value. */
const BUILT_IN = "built-in";
export const MAX_VIEWER_NAME = 40;

export function CreateViewerCard({ viewers, onCreated }: { viewers: Viewer[]; onCreated?: (id: string) => void }) {
  const { t } = useTranslation();
  const create = useCreateViewer();
  const link = useStartYouTubeLink();
  const invite = useCreateYouTubeInvite();
  const [invited, setInvited] = useState<{ id: string; name: string; url: string } | null>(null);
  const busy = create.isPending || link.isPending || invite.isPending;
  const [name, setName] = useState("");
  const [labels, setLabels] = useState(viewers[0]?.id ?? BUILT_IN);
  const trimmed = name.trim();

  /** Adds the viewer, then links YouTube here or makes a link to send to them. */
  const add = async (next: "link" | "invite") => {
    if (!trimmed || busy) return;
    let id: string;
    try {
      id = await create.mutateAsync({ name: trimmed, copyLabelsFrom: labels === BUILT_IN ? null : labels });
    } catch (error) {
      toast.error(t("viewers.error", { message: (error as Error).message }));
      return;
    }
    setName("");
    toast.success(t("viewers.created", { name: trimmed }));
    try {
      if (next === "link") await link.mutateAsync({ viewerId: id });
      else setInvited({ id, name: trimmed, url: await invite.mutateAsync(id) });
    } catch (error) {
      toast.error(t(`youtube.errors.${youTubeLinkErrorCode(error as Error)}`, { message: (error as Error).message }));
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void add("link");
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("viewers.createTitle")}</CardTitle>
        <CardDescription>{t("viewers.createDescription")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row">
          <Input value={name} onChange={(event) => setName(event.target.value)} placeholder={t("viewers.namePlaceholder")} aria-label={t("viewers.name")} maxLength={MAX_VIEWER_NAME} className="flex-1" />
          <Select value={labels} onValueChange={setLabels}>
            <SelectTrigger className="sm:w-56" aria-label={t("viewers.labelsFrom")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {viewers.map((viewer) => (
                <SelectItem key={viewer.id} value={viewer.id}>
                  {t("viewers.copyLabels", { name: viewer.name })}
                </SelectItem>
              ))}
              <SelectItem value={BUILT_IN}>{t("viewers.builtInLabels")}</SelectItem>
            </SelectContent>
          </Select>
          <IconButton type="submit" icon={Link2} label={t("viewers.createAndLink")} variant="default" disabled={!trimmed} loading={busy} />
          <IconButton icon={Send} type="button" label={t("viewers.createAndInvite")} variant="outline" disabled={!trimmed || busy} onClick={() => void add("invite")} />
        </form>
        <YouTubeInviteDialog
          viewerName={invited?.name ?? ""}
          url={invited?.url ?? null}
          onClose={() => {
            // Selecting the viewer reloads the page's content, so it waits until the link was copied.
            if (invited) onCreated?.(invited.id);
            setInvited(null);
          }}
        />
      </CardContent>
    </Card>
  );
}
