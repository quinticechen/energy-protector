import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Sparkles } from "lucide-react";
import type { LabelScope } from "@shared/aiLabels.ts";
import { AiLabelDialog } from "@/components/AiLabelDialog";
import type { UnlabelledCount } from "@/hooks/useAiLabels";
import { IconButton } from "@/components/IconButton";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** Offers AI labelling where new channels arrive: after the subscriptions and after the watch history. */
export function AiLabelCard({ scope, count }: { scope: LabelScope; count: UnlabelledCount }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  // Stays while the dialog is open: labelling brings the count to zero.
  if (count.total === 0 && !open) return null;
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-4 space-y-0">
        <div className="space-y-1.5">
          <CardTitle>{t("aiLabels.title")}</CardTitle>
          <CardDescription>{t(`aiLabels.waiting.${scope}`, { count: count.total })}
            {count.run < count.total && ` ${t("aiLabels.firstOnly", { count: count.run })}`}</CardDescription>
        </div>
        <IconButton icon={Sparkles} label={t("aiLabels.start")} variant="default" onClick={() => setOpen(true)} />
      </CardHeader>
      {open && <AiLabelDialog scope={scope} count={count.run} onClose={() => setOpen(false)} />}
    </Card>
  );
}
