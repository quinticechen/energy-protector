import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { IconButton } from "@/components/IconButton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCreateViewer, type Viewer } from "@/hooks/useViewers";
import { useStartYouTubeLink, YouTubeLinkError } from "@/hooks/useYouTubeLink";

/** Radix Select cannot use an empty value. */
const BUILT_IN = "built-in";
export const MAX_VIEWER_NAME = 40;

export function CreateViewerCard({ viewers, onCreated }: { viewers: Viewer[]; onCreated?: (id: string) => void }) {
  const { t } = useTranslation();
  const create = useCreateViewer();
  const link = useStartYouTubeLink();
  const [name, setName] = useState("");
  const [labels, setLabels] = useState(viewers[0]?.id ?? BUILT_IN);
  const trimmed = name.trim();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!trimmed) return;
    create.mutate(
      { name: trimmed, copyLabelsFrom: labels === BUILT_IN ? null : labels },
      {
        onSuccess: (id) => {
          setName("");
          toast.success(t("viewers.created", { name: trimmed }));
          onCreated?.(id);
          // Straight on to Google; cancelling there keeps the viewer, without a channel.
          link.mutate(id, {
            onError: (error) => toast.error(t(`youtube.errors.${error instanceof YouTubeLinkError ? error.code : "generic"}`, { message: error.message })),
          });
        },
        onError: (error) => toast.error(t("viewers.error", { message: error.message })),
      },
    );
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
          <IconButton type="submit" icon={Plus} label={t("viewers.create")} variant="default" disabled={!trimmed} loading={create.isPending || link.isPending} />
        </form>
      </CardContent>
    </Card>
  );
}
