import { useTranslation } from "react-i18next";
import { PrivacyNotice } from "@/components/PrivacyNotice";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/** Open to everyone: Google asks for a privacy notice that can be read at any time. */
export function PrivacyPage() {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-screen justify-center bg-muted/40 p-4">
      <Card className="h-fit w-full max-w-xl">
        <CardHeader>
          <CardTitle>{t("privacy.title")}</CardTitle>
        </CardHeader>
        <CardContent>
          <PrivacyNotice />
        </CardContent>
      </Card>
    </div>
  );
}
