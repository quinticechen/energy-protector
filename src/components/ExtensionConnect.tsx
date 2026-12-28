import { useEffect, useRef } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { CheckCircle2, Plug } from "lucide-react";
import { ExtensionInstall } from "@/components/ExtensionInstall";
import { IconButton } from "@/components/IconButton";
import { useBrowserExtension } from "@/hooks/useCleanup";
import { connectExtension } from "@/lib/extension";

/** Hands the permission the viewer just gave to the Chrome extension in this browser, as soon as it is there. */
export function ExtensionConnect({ token }: { token: string }) {
  const { t } = useTranslation();
  const extension = useBrowserExtension();
  const connect = useMutation({
    mutationFn: async () => {
      if (!(await connectExtension(token))) throw new Error(t("extension.refused"));
    },
  });
  const { mutate } = connect;
  const ready = extension.data ? !extension.data.outdated : false;
  const started = useRef(false);
  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    mutate();
  }, [mutate, ready]);

  if (connect.isSuccess) {
    return (
      <p className="flex items-start gap-2 rounded-md border px-3 py-3" role="status">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
        {t("extension.connected")}
      </p>
    );
  }
  if (!ready) {
    return (
      <div className="space-y-3">
        <p>{t("extension.where")}</p>
        <ExtensionInstall extension={extension} />
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2 rounded-md border px-3 py-2">
      <span className={connect.isError ? "flex-1 text-destructive" : "flex-1"} role="status">
        {connect.isError ? t("extension.error", { message: connect.error.message }) : t("extension.connecting")}
      </span>
      <IconButton icon={Plug} label={t("extension.connect")} variant="default" loading={connect.isPending} onClick={() => mutate()} />
    </div>
  );
}
