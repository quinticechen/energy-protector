import { useTranslation } from "react-i18next";
import { Download, RefreshCw } from "lucide-react";
import { IconButton } from "@/components/IconButton";
import type { useBrowserExtension } from "@/hooks/useCleanup";

const DOWNLOAD_URL = "https://github.com/quinticechen/energy-protector/archive/refs/heads/main.zip";
const INSTALL = ["download", "load", "return"] as const;
const UPDATE = ["download", "replace", "return"] as const;

/** How to install or update the extension in this browser. */
export function ExtensionInstall({ extension }: { extension: ReturnType<typeof useBrowserExtension> }) {
  const { t } = useTranslation();
  if (extension.isPending) return <p className="text-muted-foreground">{t("common.loading")}</p>;
  const outdated = extension.data?.outdated ?? false;
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 rounded-md border px-3 py-2">
        <span className="flex-1">{t(outdated ? "extension.outdated" : "extension.missing")}</span>
        <IconButton icon={Download} label={t("extension.download")} variant="default" onClick={() => window.location.assign(DOWNLOAD_URL)} />
        <IconButton icon={RefreshCw} label={t("extension.checkAgain")} loading={extension.isFetching} onClick={() => void extension.refetch()} />
      </div>
      <ol className="list-decimal space-y-1 pl-5 text-sm">
        {(outdated ? UPDATE : INSTALL).map((step) => (
          <li key={step}>{t(`extension.steps.${step}`)}</li>
        ))}
      </ol>
    </div>
  );
}
