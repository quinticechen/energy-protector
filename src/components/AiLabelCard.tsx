import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Sparkles } from "lucide-react";
import type { LabelScope } from "@shared/aiLabels.ts";
import { AiLabelDialog } from "@/components/AiLabelDialog";
import type { AiLabelCosts } from "@/hooks/useAiLabels";
import { IconButton } from "@/components/IconButton";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** Offers AI labelling where new channels arrive: after the subscriptions and after the watch history. */
export function AiLabelCard({ scope, costs }: { scope: LabelScope; costs: AiLabelCosts }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  // Stays while the dialog is open: labelling brings the count to zero.
  if (costs.label === 0 && !open) return null;
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-4 space-y-0">
        <div className="space-y-1.5">
          <CardTitle>{t("aiLabels.title")}</CardTitle>
          <CardDescription>{t(`aiLabels.waiting.${scope}`, { count: costs.label })}</CardDescription>
        </div>
        <IconButton icon={Sparkles} label={t("aiLabels.start")} variant="default" onClick={() => setOpen(true)} />
      </CardHeader>
      {open && <AiLabelDialog scope={scope} costs={costs} onClose={() => setOpen(false)} />}
    </Card>
  );
}
