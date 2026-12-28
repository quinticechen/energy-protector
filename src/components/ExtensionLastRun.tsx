import { useTranslation } from "react-i18next";
import type { ExtensionState } from "@/hooks/useCleanup";
import { formatDateTime } from "@/lib/format";

/** How the viewer's Chrome extension did the last time it ran. */
export function ExtensionLastRun({ extension: { reportedAt, status, checked, hidden } }: { extension: ExtensionState }) {
  const { t, i18n } = useTranslation();
  if (!reportedAt || !status) return <p className="text-muted-foreground">{t("extension.waiting")}</p>;
  return (
    <p className={status === "ok" ? "text-muted-foreground" : "text-destructive"}>
      {t(`extension.status.${status}`, { date: formatDateTime(reportedAt, i18n.language) })}
      {status === "ok" && hidden !== null && ` ${hidden > 0 ? t("extension.pressed", { hidden, checked: checked ?? 0 }) : t("extension.pressedNone")}`}
    </p>
  );
}
