import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { PROPOSAL_CREDITS, type LabelProposal, type LabelScope } from "@shared/aiLabels.ts";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAiAllowance } from "@/hooks/useAiUsage";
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
  const allowance = useAiAllowance();
  const { run, progress, stop } = useRunAiLabels(scope);
  // Names the user switched off; everything proposed starts switched on.
  const [declined, setDeclined] = useState<ReadonlySet<string>>(new Set());
  // Labelling brings the count down; the texts keep the one from the start.
  const [total] = useState(count);

  const proposal = propose.data;
  // While unknown, the server decides.
  const remaining = allowance.data?.remaining ?? Infinity;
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
  /** One kind of change. The state is written out, because a bare switch does not say what it does. */
  const section = (kind: "add" | "remove", rows: { name: string; detail?: string; examples?: string[]; excluded: boolean }[]) =>
    rows.length > 0 && (
      <fieldset className="space-y-2">
        <legend className="font-medium">{t(`aiLabels.${kind}Title`)}</legend>
        <p className="text-sm text-muted-foreground">{t(`aiLabels.${kind}Hint`)}</p>
        <ul className="divide-y rounded-md border">
          {rows.map(({ name, detail, examples, excluded }) => {
            const chosen = !declined.has(name);
            return (
              <li key={name}>
                <label className="flex cursor-pointer items-start gap-3 p-3 text-sm">
                  <input
                    type="checkbox"
                    checked={chosen}
                    onChange={() => toggle(name)}
                    className={cn("mt-0.5 h-5 w-5 shrink-0", kind === "add" ? "accent-primary" : "accent-destructive")}
                  />
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="font-medium">{name}</span>
                      <span className={cn("shrink-0 text-xs", !chosen ? "text-muted-foreground" : kind === "add" ? "text-primary" : "text-destructive")}>
                        {t(`aiLabels.state.${kind}.${chosen ? "on" : "off"}`)}
                      </span>
                    </span>
                    {excluded && <span className="block text-xs text-muted-foreground">{t("aiLabels.excluded")}</span>}
                    {detail && <span className="block text-muted-foreground">{detail}</span>}
                    {examples && examples.length > 0 && <span className="block text-xs text-muted-foreground">{t("aiLabels.examples", { names: examples.join("、") })}</span>}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </fieldset>
    );

  const hasChanges = proposal && proposal.add.length + proposal.remove.length > 0;
  const chosenIn = (labels: { name: string }[] = []) => labels.filter((label) => !declined.has(label.name)).length;
  const adding = chosenIn(proposal?.add);
  const removing = chosenIn(proposal?.remove);

  return (
    <AlertDialog open onOpenChange={(open) => !open && close()}>
      <AlertDialogContent className="flex max-w-2xl flex-col overflow-hidden">
        <AlertDialogHeader>
          <AlertDialogTitle>{t("aiLabels.title")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t(labelling ? "aiLabels.labelDescription" : proposal ? (hasChanges ? "aiLabels.reviewDescription" : "aiLabels.noChanges") : "aiLabels.intro", { count: total })}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {!labelling && !proposal && !propose.isPending && allowance.data && (
          <p className="text-sm">{t("aiLabels.cost", { propose: PROPOSAL_CREDITS, label: total })}{" "}
            {allowance.data.unlimited ? t("aiUsage.unlimitedHint") : t("aiLabels.left", { remaining })}</p>
        )}
        {propose.isPending && working(t("aiLabels.proposing"))}
        {!labelling && hasChanges && (
          // Only the list scrolls, so the buttons stay in reach.
          <div className="-mx-1 min-h-0 flex-1 space-y-5 overflow-y-auto px-1">
            {section("add", proposal.add.map(({ name, description, examples, excluded }) => ({ name, detail: description, examples, excluded })))}
            {section("remove", proposal.remove)}
          </div>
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
              <Button variant="outline" disabled={busy || remaining === 0} onClick={() => run.mutate()}>
                {t("aiLabels.useExisting")}
              </Button>
              <Button disabled={busy || remaining < PROPOSAL_CREDITS} onClick={() => propose.mutate()}>
                {t("aiLabels.propose")}
              </Button>
            </>
          )}
          {!labelling && proposal && (
            <Button disabled={busy} onClick={() => accept(proposal)}>
              {adding + removing > 0 ? t("aiLabels.apply", { adding, removing }) : t("aiLabels.applyNone")}
            </Button>
          )}
          {run.isError && <Button onClick={() => run.mutate()}>{t("aiLabels.retry")}</Button>}
          {run.isSuccess && <Button onClick={() => navigate("/labels")}>{t("aiLabels.review")}</Button>}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
