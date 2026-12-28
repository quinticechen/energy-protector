import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Upload } from "lucide-react";
import { ConsentSwitch } from "@/components/ConsentSwitch";
import { IconButton } from "@/components/IconButton";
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

/** A watch history is someone's personal data: the manager confirms each time that the viewer agreed. */
export function HistoryImportButton({ loading, onConfirm }: { loading: boolean; onConfirm: () => void }) {
  const { t } = useTranslation();
  const [agreed, setAgreed] = useState(false);
  return (
    <AlertDialog onOpenChange={() => setAgreed(false)}>
      <AlertDialogTrigger asChild>
        <IconButton icon={Upload} label={t("history.upload")} variant="default" loading={loading} />
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("history.upload")}</AlertDialogTitle>
          <AlertDialogDescription>{t("history.consentBody")}</AlertDialogDescription>
        </AlertDialogHeader>
        <ConsentSwitch title={t("history.consent")} description={t("history.consentHint")} checked={agreed} onChange={setAgreed} />
        <AlertDialogFooter>
          <AlertDialogCancel>{t("actions.cancel")}</AlertDialogCancel>
          <AlertDialogAction disabled={!agreed} onClick={onConfirm}>
            {t("history.chooseFile")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
