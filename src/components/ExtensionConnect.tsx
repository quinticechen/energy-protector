import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { CheckCircle2, Download, Plug, RefreshCw } from "lucide-react";
import { IconButton } from "@/components/IconButton";
import { connectExtension, isExtensionInstalled } from "@/lib/extension";

const DOWNLOAD_URL = "https://github.com/quinticechen/energy-protector/archive/refs/heads/main.zip";
const STEPS = ["download", "load", "return"] as const;

/** Hands the permission just given to the Chrome extension in this browser. */
export function ExtensionConnect({ getToken }: { getToken: () => Promise<string> }) {
  const { t } = useTranslation();
  const installed = useQuery({ queryKey: ["extension-installed"], queryFn: isExtensionInstalled, refetchOnWindowFocus: true, gcTime: 0 });
  const connect = useMutation({
    mutationFn: async () => {
      if (!(await connectExtension(await getToken()))) throw new Error(t("extension.refused"));
    },
  });

  if (connect.isSuccess) {
    return (
      <p className="flex items-start gap-2 rounded-md border px-3 py-3" role="status">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
        {t("extension.connected")}
      </p>
    );
  }
  return (
    <div className="space-y-3">
      <p>{t("extension.where")}</p>
      <div className="flex items-center gap-2 rounded-md border px-3 py-2">
        <span className="flex-1">{t(installed.data ? "extension.ready" : installed.isPending ? "common.loading" : "extension.missing")}</span>
        {installed.data ? (
          <IconButton icon={Plug} label={t("extension.connect")} variant="default" loading={connect.isPending} onClick={() => connect.mutate()} />
        ) : (
          <>
            <IconButton icon={Download} label={t("extension.download")} variant="default" onClick={() => window.location.assign(DOWNLOAD_URL)} />
            <IconButton icon={RefreshCw} label={t("extension.checkAgain")} loading={installed.isFetching} onClick={() => void installed.refetch()} />
          </>
        )}
      </div>
      {installed.data === false && (
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          {STEPS.map((step) => (
            <li key={step}>{t(`extension.steps.${step}`)}</li>
          ))}
        </ol>
      )}
      {connect.isError && (
        <p className="text-sm text-destructive" role="alert">
          {t("extension.error", { message: connect.error.message })}
        </p>
      )}
    </div>
  );
}
