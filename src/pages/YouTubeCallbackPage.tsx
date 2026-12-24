import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { useViewerContext } from "@/hooks/useViewers";
import { useFinishYouTubeLink, YouTubeLinkError } from "@/hooks/useYouTubeLink";

/** Google returns here after the viewer's YouTube sign-in. */
export function YouTubeCallbackPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { select } = useViewerContext();
  const { mutateAsync: finish } = useFinishYouTubeLink();
  const started = useRef(false);

  useEffect(() => {
    // The code works only once (StrictMode runs effects twice in development).
    if (started.current) return;
    started.current = true;
    finish(params)
      .then(({ viewerId, channelTitle }) => {
        toast.success(t("youtube.linkedNow", { channel: channelTitle }));
        select(viewerId);
      })
      .catch((error: Error) => {
        const code = error instanceof YouTubeLinkError ? error.code : "generic";
        toast.error(t(`youtube.errors.${code}`, { message: error.message }), { duration: 10_000 });
      })
      // Replaces the address, so the code does not stay in the browser history.
      .finally(() => navigate("/viewers", { replace: true }));
  }, [finish, navigate, params, select, t]);

  return (
    <p className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground" role="status">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
      {t("youtube.linking")}
    </p>
  );
}
