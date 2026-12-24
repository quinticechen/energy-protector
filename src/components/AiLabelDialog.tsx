import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import type { LabelProposal, LabelScope } from "@shared/aiLabels.ts";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { AiLabelError, useApplyProposal, useProposeLabels, useRunAiLabels } from "@/hooks/useAiLabels";

interface AiLabelDialogProps {
  scope: LabelScope;
  count: number;
  onClose: () => void;
}

/** First the labels that fit this viewer, which the user picks; then a suggestion for every channel. */
export function AiLabelDialog({ scope, count, onClose }: AiLabelDialogProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const propose = useProposeLabels(scope);
  const apply = useApplyProposal();
  const { run, progress, stop } = useRunAiLabels(scope);
  // Names the user switched off; everything proposed starts switched on.
  const [declined, setDeclined] = useState<ReadonlySet<string>>(new Set());
  const [total] = useState(count);

  const proposal = propose.data;
  const labelling = run.isPending || run.isSuccess || run.isError;
  const error = run.error ?? apply.error ?? propose.error;
  const busy = propose.isPending || apply.isPending || run.isPending;

  const toggle = (name: string) =>
    setDeclined((previous) => {
      const next = new Set(previous);
      if (!next.delete(name)) next.add(name);
      return next;
    });
  const accept = ({ add, remove }: LabelProposal) =>
    apply.mutate(
      { add: add.filter((label) => !declined.has(label.name)), remove: remove.filter((label) => !declined.has(label.name)) },
      { onSuccess: () => run.mutate() },
    );
  const close = () => {
    stop();
    onClose();
  };

  const working = (text: string) => (
    <p className="flex items-center gap-2 text-sm" role="status">
      <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden />
      {text}
    </p>
  );
  const row = (name: string, detail: string, badge: string) => (
    <li key={name} className="flex items-start gap-3 px-3 py-2 text-sm">
      <div className="flex-1 space-y-0.5">
        <p className="flex items-center gap-2 font-medium">
          {name}
          <Badge variant="outline" className="font-normal">
            {badge}
          </Badge>
        </p>
        {detail && <p className="text-muted-foreground">{detail}</p>}
      </div>
      <Switch checked={!declined.has(name)} onCheckedChange={() => toggle(name)} aria-label={name} />
    </li>
  );

  const hasChanges = proposal && proposal.add.length + proposal.remove.length > 0;

  return (
    <AlertDialog open onOpenChange={(open) => !open && close()}>
      <AlertDialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle>{t("aiLabels.title")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t(labelling ? "aiLabels.labelDescription" : proposal ? (hasChanges ? "aiLabels.reviewDescription" : "aiLabels.noChanges") : "aiLabels.intro", { count: total })}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {propose.isPending && working(t("aiLabels.proposing"))}
        {!labelling && hasChanges && (
          <ul className="divide-y rounded-md border">
            {proposal.add.map((label) =>
              row(
                label.name,
                `${label.description}${label.examples.length > 0 ? ` ${t("aiLabels.examples", { names: label.examples.join("、") })}` : ""}`,
                t(label.excluded ? "aiLabels.addExcluded" : "aiLabels.add"),
              ),
            )}
            {proposal.remove.map((label) => row(label.name, t("aiLabels.removeReason"), t("aiLabels.remove")))}
          </ul>
        )}
        {run.isPending && working(progress ? t("aiLabels.progress", { tried: progress.tried, count: progress.tried + progress.remaining }) : t("aiLabels.starting"))}
        {run.isSuccess && <p className="text-sm">{t("aiLabels.done", { saved: run.data.saved, unsure: run.data.tried - run.data.saved })}</p>}
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {t(`aiLabels.errors.${error instanceof AiLabelError ? error.code : "generic"}`, { message: error.message })}
            {progress && progress.saved > 0 && ` ${t("aiLabels.kept", { count: progress.saved })}`}
          </p>
        )}

        <AlertDialogFooter>
          <Button variant="outline" onClick={close} disabled={apply.isPending}>
            {t(run.isPending ? "aiLabels.stop" : run.isSuccess ? "actions.close" : "actions.cancel")}
          </Button>
          {!labelling && !proposal && (
            <>
              <Button variant="outline" disabled={busy} onClick={() => run.mutate()}>
                {t("aiLabels.useExisting")}
              </Button>
              <Button disabled={busy} onClick={() => propose.mutate()}>
                {t("aiLabels.propose")}
              </Button>
            </>
          )}
          {!labelling && proposal && (
            <Button disabled={busy} onClick={() => accept(proposal)}>
              {t("aiLabels.apply")}
            </Button>
          )}
          {run.isError && <Button onClick={() => run.mutate()}>{t("aiLabels.retry")}</Button>}
          {run.isSuccess && <Button onClick={() => navigate("/labels")}>{t("aiLabels.review")}</Button>}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
