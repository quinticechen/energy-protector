import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { IconButton } from "@/components/IconButton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAddLabel, useDeleteLabel, useDescribeLabel, type EditableLabel, type LabelKind } from "@/hooks/useLabels";

interface LabelManagerProps {
  kind: LabelKind;
  labels: EditableLabel[];
  /** Names already taken by either kind of label. */
  takenNames: string[];
  /** Number of channels per label slug, with the whitelisted ones for topics. */
  usage: Map<string, { channels: number; enabled: number }>;
  /** Slugs that can never be deleted. */
  fixed?: string[];
}

export function LabelManager({ kind, labels, takenNames, usage, fixed = [] }: LabelManagerProps) {
  const { t } = useTranslation();
  const addLabel = useAddLabel(kind);
  const describeLabel = useDescribeLabel(kind);
  const deleteLabel = useDeleteLabel(kind);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const onError = (error: Error) => toast.error(t("labels.saveError", { message: error.message }));

  const trimmed = name.trim();
  const duplicate = takenNames.includes(trimmed);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!trimmed || duplicate) return;
    addLabel.mutate(
      { name: trimmed, description: description.trim(), labels },
      {
        onSuccess: () => {
          setName("");
          setDescription("");
          toast.success(t("labels.topicAdded", { name: trimmed }));
        },
        onError,
      },
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t(`labels.manage.${kind}.title`)}</CardTitle>
        <CardDescription>{t(`labels.manage.${kind}.description`)}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-32">{t("labels.name")}</TableHead>
              <TableHead>{t("labels.meaning")}</TableHead>
              <TableHead className="w-28 text-right">{t(`labels.manage.${kind}.count`)}</TableHead>
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {labels.map((label) => {
              const { channels, enabled } = usage.get(label.slug) ?? { channels: 0, enabled: 0 };
              const isFixed = fixed.includes(label.slug);
              return (
                <TableRow key={label.slug}>
                  <TableCell className="font-medium">{label.name}</TableCell>
                  <TableCell>
                    <Input
                      key={label.description}
                      defaultValue={label.description}
                      placeholder={t("labels.meaningEmpty")}
                      aria-label={`${label.name} · ${t("labels.meaning")}`}
                      className="h-9"
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && !event.nativeEvent.isComposing) event.currentTarget.blur();
                      }}
                      onBlur={(event) => {
                        const value = event.target.value.trim();
                        if (value === label.description) return;
                        describeLabel.mutate({ slug: label.slug, description: value }, { onSuccess: () => toast.success(t("labels.meaningSaved", { name: label.name })), onError });
                      }}
                    />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {kind === "topics" ? t("labels.enabledOfTotal", { enabled, count: channels }) : channels}
                  </TableCell>
                  <TableCell>
                    <IconButton
                      icon={Trash2}
                      label={isFixed ? t("labels.fixed") : channels > 0 ? t("labels.topicInUse") : t("labels.deleteTopic", { name: label.name })}
                      disabled={isFixed || channels > 0 || deleteLabel.isPending}
                      onClick={() => deleteLabel.mutate(label.slug, { onSuccess: () => toast.success(t("sources.deleted")), onError })}
                    />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        <form onSubmit={onSubmit} className="flex flex-wrap items-center gap-2">
          <Input value={name} onChange={(event) => setName(event.target.value)} placeholder={t("labels.newName")} aria-label={t("labels.newName")} maxLength={20} className="w-36" />
          <Input
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder={t(`labels.manage.${kind}.placeholder`)}
            aria-label={t("labels.meaning")}
            className="min-w-48 flex-1"
          />
          <IconButton type="submit" icon={Plus} label={t("labels.addTopic")} variant="default" disabled={!trimmed || duplicate} loading={addLabel.isPending} />
        </form>
        {duplicate && <p className="text-sm text-destructive">{t("labels.duplicate")}</p>}
      </CardContent>
    </Card>
  );
}
