import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { CHANGE_REASONS, useSaveChangeReason, type LabelChange } from "@/hooks/useLabels";

const VISIBLE_MS = 12_000;

/** Asks why a suggested label was changed. Ignoring it is fine: it closes by itself. */
function ChangeReasonToast({ id, name, change }: { id: string | number; name: string; change: LabelChange }) {
  const { t } = useTranslation();
  const save = useSaveChangeReason();
  return (
    <div className="w-80 space-y-2 rounded-lg border bg-background p-3 shadow-lg">
      <p className="text-sm">{t("labels.why", { name })}</p>
      <div className="flex flex-wrap gap-1.5">
        {CHANGE_REASONS.map((reason) => (
          <Button
            key={reason}
            size="sm"
            variant="outline"
            className="h-7 px-2 text-xs"
            disabled={save.isPending}
            onClick={() =>
              save.mutate(
                { ...change, reason },
                {
                  onSuccess: () => toast.dismiss(id),
                  onError: (error) => toast.error(t("labels.saveError", { message: error.message }), { id }),
                },
              )
            }
          >
            {t(`labels.reasons.${reason}`)}
          </Button>
        ))}
      </div>
    </div>
  );
}

export function askChangeReason(name: string, change: LabelChange): void {
  toast.custom((id) => <ChangeReasonToast id={id} name={name} change={change} />, { duration: VISIBLE_MS });
}
