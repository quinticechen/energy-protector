import { useTranslation } from "react-i18next";
import { ExtensionConnect } from "@/components/ExtensionConnect";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useCreateExtensionToken } from "@/hooks/useCleanup";
import { useViewerContext } from "@/hooks/useViewers";

/** For an owner sitting at the viewer's computer. */
export function ExtensionPage() {
  const { t } = useTranslation();
  const { current } = useViewerContext();
  const { mutateAsync: createToken } = useCreateExtensionToken();
  return (
    <Card className="max-w-xl">
      <CardHeader>
        <CardTitle>{t("extension.title")}</CardTitle>
        <CardDescription>{t("extension.forViewer", { name: current.name })}</CardDescription>
      </CardHeader>
      <CardContent>
        <ExtensionConnect getToken={() => createToken()} />
      </CardContent>
    </Card>
  );
}
