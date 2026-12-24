import { useMemo, useState, type ReactNode } from "react";
import { ViewerContext, type Viewer } from "@/hooks/useViewers";

const STORAGE_KEY = "handpicked-viewer";

interface ViewerProviderProps {
  /** At least one. */
  viewers: Viewer[];
  email: string;
  canCreate: boolean;
  children: ReactNode;
}

/** Holds which viewer the app is showing; remembered on this device. */
export function ViewerProvider({ viewers, email, canCreate, children }: ViewerProviderProps) {
  const [selected, setSelected] = useState(() => localStorage.getItem(STORAGE_KEY));
  const current = viewers.find((viewer) => viewer.id === selected) ?? viewers[0];

  const value = useMemo(
    () => ({
      viewers,
      current,
      email,
      canCreate,
      select: (id: string) => {
        localStorage.setItem(STORAGE_KEY, id);
        setSelected(id);
      },
    }),
    [viewers, current, email, canCreate],
  );
  return <ViewerContext.Provider value={value}>{children}</ViewerContext.Provider>;
}
