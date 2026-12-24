import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { useViewerContext } from "@/hooks/useViewers";
import { useFinishYouTubeLink, youTubeLinkErrorCode } from "@/hooks/useYouTubeLink";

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
      .then(({ target, channelTitle }) => {
        toast.success(t("youtube.linkedNow", { channel: channelTitle }));
        if ("viewerId" in target) select(target.viewerId);
      })
      .catch((error: Error) => {
        toast.error(t(`youtube.errors.${youTubeLinkErrorCode(error)}`, { message: error.message }), { duration: 10_000 });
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
