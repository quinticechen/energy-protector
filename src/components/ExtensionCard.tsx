import { useTranslation } from "react-i18next";
import { ExtensionInstall } from "@/components/ExtensionInstall";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useBrowserExtension } from "@/hooks/useCleanup";

/** Whether this browser can press "Don't recommend channel" for the viewers on this page. */
export function ExtensionCard() {
  const { t } = useTranslation();
  const extension = useBrowserExtension();
  const ready = extension.data && !extension.data.outdated;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("extension.title")}</CardTitle>
        <CardDescription>{t("extension.where")}</CardDescription>
      </CardHeader>
      <CardContent className="text-sm">{ready ? <p>{t("extension.ready", { count: extension.data?.viewerIds.length ?? 0 })}</p> : <ExtensionInstall extension={extension} />}</CardContent>
    </Card>
  );
}
