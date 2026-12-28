import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2, Copy, Loader2, LogIn } from "lucide-react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { CONSENT_VERSION } from "@shared/consent.ts";
import { ConsentSwitch } from "@/components/ConsentSwitch";
import { ExtensionConnect } from "@/components/ExtensionConnect";
import { IconButton } from "@/components/IconButton";
import { LegalFooter } from "@/components/LegalFooter";
import { LegalText } from "@/components/LegalText";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useFinishYouTubeLink, useLinkRequest, useStartYouTubeLink, youTubeLinkErrorCode, type LinkTarget } from "@/hooks/useYouTubeLink";

const GOOGLE_PERMISSIONS_URL = "https://myaccount.google.com/permissions";
// Google refuses to sign in inside these apps' own browsers.
const IN_APP_BROWSER = /\bLine\/|FBAN|FBAV|Instagram|; wv\)/;

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-muted/40 p-4">
      <main className="w-full max-w-xl">
        <Card>{children}</Card>
      </main>
      <LegalFooter />
    </div>
  );
}

function Working({ text }: { text: string }) {
  return (
    <CardContent className="flex items-center justify-center gap-2 py-12 text-muted-foreground" role="status">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
      {text}
    </CardContent>
  );
}

/**
 * What the viewer reads and agrees to before Google asks for the permission. Opened from an invitation
 * link by the viewer, who is not signed in here (?invite=), or by a signed-in owner (?viewer=).
 */
export function ConnectPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const { state } = useLocation() as { state: { message?: string } | null };
  const [token, viewerId] = [params.get("invite"), params.get("viewer")];
  const target: LinkTarget | null = token ? { invite: token } : viewerId ? { viewerId } : null;
  const failed = params.get("failed");
  const invite = useLinkRequest(target);
  const start = useStartYouTubeLink();
  // Nothing is chosen for the viewer in advance.
  const [privacy, setPrivacy] = useState(false);
  const [adult, setAdult] = useState(false);
  const [dislike, setDislike] = useState(false);
  const [unsubscribe, setUnsubscribe] = useState(false);
  const [hide, setHide] = useState(false);

  if (invite.isPending) return <Shell><Working text={t("common.loading")} /></Shell>;
  if (invite.isError) {
    const code = youTubeLinkErrorCode(invite.error);
    return (
      <Shell>
        <CardHeader>
          <CardTitle as="h1">{t("connect.unavailable")}</CardTitle>
          <CardDescription className="text-base">{t(`youtube.errors.${code}`, { message: invite.error.message })}</CardDescription>
        </CardHeader>
      </Shell>
    );
  }

  const inAppBrowser = IN_APP_BROWSER.test(navigator.userAgent);
  const copyAddress = () => {
    navigator.clipboard
      .writeText(window.location.href)
      .then(() => toast.success(t("youtube.invite.copied")))
      .catch(() => toast.error(t("youtube.invite.copyFailed")));
  };

  return (
    <Shell>
      <CardHeader>
        <CardTitle as="h1">{t("connect.title")}</CardTitle>
        <CardDescription className="text-base">{t(token ? "connect.intro" : "connect.introOwner", { email: invite.data.invitedBy, name: invite.data.viewerName })}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5 text-base">
        {failed && (
          <Alert variant="destructive">
            <AlertDescription>{t(`youtube.errors.${youTubeLinkErrorCode(failed)}`, { message: state?.message ?? failed })}</AlertDescription>
          </Alert>
        )}
        <div>
          <p className="font-medium">{t("connect.willTitle")}</p>
          <ul className="list-disc pl-5">
            <li>{t("connect.willSubscriptions")}</li>
            <li>{t("connect.willPlaylists")}</li>
          </ul>
        </div>
        <p>{t("connect.wont")}</p>
        <section className="space-y-2">
          <h2 className="font-medium">{t("consent.optionalTitle")}</h2>
          <p className="text-sm text-muted-foreground">{t("consent.optionalHint")}</p>
          <ConsentSwitch title={t("consent.dislike")} description={t("consent.dislikeHint")} checked={dislike} onChange={setDislike} />
          <ConsentSwitch title={t("consent.unsubscribe")} description={t("consent.unsubscribeHint")} checked={unsubscribe} onChange={setUnsubscribe} />
          <ConsentSwitch title={t("consent.hide")} description={t("consent.hideHint")} checked={hide} onChange={setHide} />
        </section>
        <section className="space-y-2">
          <h2 className="font-medium">{t("legal.privacy.title")}</h2>
          <LegalText document="privacy" heading="h3" />
          <Link to="/terms" target="_blank" className="block underline">
            {t("consent.readTerms")}
          </Link>
          <ConsentSwitch title={t("consent.privacy")} description={t("consent.privacyHint")} checked={privacy} onChange={setPrivacy} />
          <ConsentSwitch title={t("consent.adult")} description={t("consent.adultHint")} checked={adult} onChange={setAdult} />
        </section>
        <p className="text-sm text-muted-foreground">{t("connect.googleNote")}</p>
        {invite.data.channelTitle && <p className="rounded-md bg-muted px-3 py-2 font-medium">{t("connect.chooseAccount", { channel: invite.data.channelTitle })}</p>}
        {inAppBrowser ? (
          <div className="flex items-center gap-2 rounded-md border px-3 py-2">
            <span className="flex-1">{t("connect.inAppBrowser")}</span>
            <IconButton icon={Copy} label={t("youtube.invite.copy")} variant="default" onClick={copyAddress} />
          </div>
        ) : (
          <div className="flex items-center gap-2 rounded-md border px-3 py-2">
            <span className="flex-1">{t(privacy && adult ? "connect.action" : "connect.readFirst")}</span>
            <IconButton
              icon={LogIn}
              label={t("connect.agree")}
              variant="default"
              disabled={!privacy || !adult || !target}
              loading={start.isPending}
              onClick={() =>
                target &&
                start.mutate(
                  { target, consent: { version: CONSENT_VERSION, dislike, unsubscribe, hide } },
                  { onError: (error) => toast.error(t(`youtube.errors.${youTubeLinkErrorCode(error)}`, { message: error.message })) },
                )
              }
            />
          </div>
        )}
        <p className="text-sm text-muted-foreground">
          {t("connect.revoke")}{" "}
          <a href={GOOGLE_PERMISSIONS_URL} target="_blank" rel="noreferrer" className="underline">
            {t("connect.revokeLink")}
          </a>
        </p>
      </CardContent>
    </Shell>
  );
}

/** Google returns the viewer here. */
export function ConnectCallbackPage({ invite }: { invite: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { mutateAsync: finish } = useFinishYouTubeLink();
  const [channel, setChannel] = useState<{ title: string; extensionToken: string | null } | null>(null);
  const started = useRef(false);

  useEffect(() => {
    // The code works only once (StrictMode runs effects twice in development).
    if (started.current) return;
    started.current = true;
    finish(params)
      .then(({ channelTitle, extensionToken }) => {
        setChannel({ title: channelTitle, extensionToken });
        window.history.replaceState(null, "", "/connect");
      })
      .catch((error: Error) => navigate(`/connect?${new URLSearchParams({ invite, failed: youTubeLinkErrorCode(error) })}`, { replace: true, state: { message: error.message } }));
  }, [finish, invite, navigate, params]);

  if (channel === null) return <Shell><Working text={t("youtube.linking")} /></Shell>;
  return (
    <Shell>
      <CardHeader>
        <CardTitle as="h1" className="flex items-center gap-2">
          <CheckCircle2 className="h-6 w-6 text-primary" aria-hidden />
          {t("connect.doneTitle")}
        </CardTitle>
        <CardDescription className="text-base">{t("connect.doneBody", { channel: channel.title })}</CardDescription>
      </CardHeader>
      {channel.extensionToken && (
        <CardContent className="space-y-3">
          <h2 className="font-medium">{t("extension.title")}</h2>
          <ExtensionConnect token={channel.extensionToken} />
        </CardContent>
      )}
    </Shell>
  );
}
