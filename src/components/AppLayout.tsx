import { NavLink, Outlet } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { LogOut } from "lucide-react";
import { IconButton } from "@/components/IconButton";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { RunNowButton } from "@/components/RunNowButton";
import { ViewerSwitcher } from "@/components/ViewerSwitcher";
import { signOut } from "@/hooks/useSession";
import { useViewerContext } from "@/hooks/useViewers";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { to: "/", key: "nav.sources" },
  { to: "/labels", key: "nav.labels" },
  { to: "/filters", key: "nav.filters" },
  { to: "/history", key: "nav.history" },
  { to: "/runs", key: "nav.runs" },
  { to: "/viewers", key: "nav.viewers" },
] as const;

export function AppLayout() {
  const { t } = useTranslation();
  const { current } = useViewerContext();
  return (
    <div className="min-h-screen bg-muted/40">
      <header className="sticky top-0 z-10 border-b bg-background/95 backdrop-blur">
        <div className="container flex flex-wrap items-center gap-x-4 md:h-14 md:flex-nowrap">
          <span className="flex min-h-14 flex-1 items-center text-sm font-semibold leading-tight tracking-tight md:flex-none md:text-base">{t("app.name")}</span>
          <nav className="order-last -mx-2 flex basis-full gap-0.5 overflow-x-auto pb-2 md:order-none md:mx-0 md:flex-1 md:gap-1 md:basis-auto md:pb-0">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end
                className={({ isActive }) =>
                  cn(
                    "whitespace-nowrap rounded-md px-1.5 py-2 md:px-3 md:py-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground",
                    isActive && "bg-muted font-medium text-foreground",
                  )
                }
              >
                {t(item.key)}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-1">
            <ViewerSwitcher />
            <RunNowButton />
            <LanguageSwitcher />
            <IconButton icon={LogOut} label={t("actions.signOut")} onClick={() => void signOut()} />
          </div>
        </div>
      </header>
      <main className="container py-6">
        {/* A new key drops drafts and filters that belong to the previous viewer. */}
        <Outlet key={current.id} />
      </main>
    </div>
  );
}
