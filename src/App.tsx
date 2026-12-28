import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Toaster } from "sonner";
import { AppLayout } from "@/components/AppLayout";
import { AuthGate } from "@/components/AuthGate";
import { CookieBanner } from "@/components/CookieBanner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { pendingInvite } from "@/hooks/useYouTubeLink";
import { LEGAL_PATHS } from "@/lib/legal";
import { YOUTUBE_CALLBACK_PATH } from "@/lib/supabase";
import { AiUsagePage } from "@/pages/AiUsagePage";
import { FiltersPage } from "@/pages/FiltersPage";
import { HistoryPage } from "@/pages/HistoryPage";
import { LabelsPage } from "@/pages/LabelsPage";
import { LegalPage } from "@/pages/LegalPage";
import { RunsPage } from "@/pages/RunsPage";
import { SourcesPage } from "@/pages/SourcesPage";
import { ViewersPage } from "@/pages/ViewersPage";
import { ConnectCallbackPage, ConnectPage } from "@/pages/ConnectPage";
import { YouTubeCallbackPage } from "@/pages/YouTubeCallbackPage";

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } },
});

/** Everything for managers, behind the sign-in. */
function ManagerApp() {
  return (
    <AuthGate>
      <Routes>
        <Route element={<AppLayout />}>
          <Route index element={<SourcesPage />} />
          <Route path="ai-usage" element={<AiUsagePage />} />
          <Route path="extension" element={<Navigate to="/viewers" replace />} />
          <Route path="filters" element={<FiltersPage />} />
          <Route path="history" element={<HistoryPage />} />
          <Route path="labels" element={<LabelsPage />} />
          <Route path="runs" element={<RunsPage />} />
          <Route path="viewers" element={<ViewersPage />} />
          <Route path={YOUTUBE_CALLBACK_PATH} element={<YouTubeCallbackPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </AuthGate>
  );
}

/**
 * Google returns both managers and invited viewers to the same address. Not a route of its own: the routes
 * in ManagerApp would then count from that address, and show the start page instead of finishing the link.
 */
function ManagerOrInvited() {
  const { pathname } = useLocation();
  // Read once: finishing the link forgets it.
  const [invite] = useState(pendingInvite);
  return invite && pathname === YOUTUBE_CALLBACK_PATH ? <ConnectCallbackPage invite={invite} /> : <ManagerApp />;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/connect" element={<ConnectPage />} />
            {LEGAL_PATHS.map((document) => (
              <Route key={document} path={`/${document}`} element={<LegalPage document={document} />} />
            ))}
            <Route path="*" element={<ManagerOrInvited />} />
          </Routes>
          <CookieBanner />
        </BrowserRouter>
        <Toaster richColors position="top-center" />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
