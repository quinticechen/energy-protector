import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { Source, Topic } from "@shared/types.ts";
import { IconButton } from "@/components/IconButton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAddTopic, useDeleteTopic, useDescribeTopic } from "@/hooks/useLabels";

export function TopicManager({ topics, sources }: { topics: Topic[]; sources: Source[] }) {
  const { t } = useTranslation();
  const addTopic = useAddTopic();
  const describeTopic = useDescribeTopic();
  const deleteTopic = useDeleteTopic();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const onError = (error: Error) => toast.error(t("labels.saveError", { message: error.message }));

  const trimmed = name.trim();
  const duplicate = topics.some((topic) => topic.name === trimmed);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!trimmed || duplicate) return;
    addTopic.mutate(
      { name: trimmed, description: description.trim(), topics },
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
        <CardTitle>{t("labels.topicsTitle")}</CardTitle>
        <CardDescription>{t("labels.topicsDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-32">{t("labels.name")}</TableHead>
              <TableHead>{t("labels.meaning")}</TableHead>
              <TableHead className="w-28 text-right">{t("labels.channelCount")}</TableHead>
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {topics.map((topic) => {
              const using = sources.filter((source) => source.topicSlug === topic.slug);
              return (
                <TableRow key={topic.slug}>
                  <TableCell className="font-medium">{topic.name}</TableCell>
                  <TableCell>
                    <Input
                      key={topic.description}
                      defaultValue={topic.description}
                      placeholder={t("labels.meaningEmpty")}
                      aria-label={`${topic.name} · ${t("labels.meaning")}`}
                      className="h-9"
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && !event.nativeEvent.isComposing) event.currentTarget.blur();
                      }}
                      onBlur={(event) => {
                        const value = event.target.value.trim();
                        if (value === topic.description) return;
                        describeTopic.mutate({ slug: topic.slug, description: value }, { onSuccess: () => toast.success(t("labels.meaningSaved", { name: topic.name })), onError });
                      }}
                    />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {t("labels.enabledOfTotal", { enabled: using.filter((source) => source.enabled).length, count: using.length })}
                  </TableCell>
                  <TableCell>
                    <IconButton
                      icon={Trash2}
                      label={using.length > 0 ? t("labels.topicInUse") : t("labels.deleteTopic", { name: topic.name })}
                      disabled={using.length > 0 || deleteTopic.isPending}
                      onClick={() => deleteTopic.mutate(topic.slug, { onSuccess: () => toast.success(t("sources.deleted")), onError })}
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
            placeholder={t("labels.meaningPlaceholder")}
            aria-label={t("labels.meaning")}
            className="min-w-48 flex-1"
          />
          <IconButton type="submit" icon={Plus} label={t("labels.addTopic")} variant="default" disabled={!trimmed || duplicate} loading={addTopic.isPending} />
        </form>
        {duplicate && <p className="text-sm text-destructive">{t("labels.duplicate")}</p>}
      </CardContent>
    </Card>
  );
}
