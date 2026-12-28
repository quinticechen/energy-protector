import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { useViewerContext } from "@/hooks/useViewers";
import { consentPath, pendingTarget, useFinishYouTubeLink, youTubeLinkErrorCode } from "@/hooks/useYouTubeLink";

/** Google returns here after the viewer's YouTube sign-in. */
export function YouTubeCallbackPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { select } = useViewerContext();
  const { mutateAsync: finish } = useFinishYouTubeLink();
  // Read once: finishing the link forgets it.
  const [target] = useState(pendingTarget);
  const started = useRef(false);

  useEffect(() => {
    // The code works only once (StrictMode runs effects twice in development).
    if (started.current) return;
    started.current = true;
    finish(params)
      .then(({ channelTitle }) => {
        toast.success(t("youtube.linkedNow", { channel: channelTitle }));
        if (target && "viewerId" in target) select(target.viewerId);
        // Replaces the address, so the code does not stay in the browser history.
        navigate("/viewers", { replace: true });
      })
      .catch((error: Error) => {
        const code = youTubeLinkErrorCode(error);
        // Back to the page to try again, where the reason stays in view.
        if (target && "viewerId" in target) navigate(`${consentPath(target.viewerId)}&failed=${code}`, { replace: true, state: { message: error.message } });
        else {
          toast.error(t(`youtube.errors.${code}`, { message: error.message }), { duration: 10_000 });
          navigate("/viewers", { replace: true });
        }
      });
  }, [finish, navigate, params, select, t, target]);

  return (
    <p className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground" role="status">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
      {t("youtube.linking")}
    </p>
  );
}
