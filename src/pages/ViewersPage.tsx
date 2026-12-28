import { CreateViewerCard } from "@/components/CreateViewerCard";
import { ExtensionCard } from "@/components/ExtensionCard";
import { ViewerCard } from "@/components/ViewerCard";
import { useViewerContext } from "@/hooks/useViewers";

export function ViewersPage() {
  const { viewers, canCreate, select } = useViewerContext();
  return (
    <div className="space-y-6">
      {viewers.map((viewer) => (
        <ViewerCard key={viewer.id} viewer={viewer} />
      ))}
      <ExtensionCard />
      {canCreate && <CreateViewerCard viewers={viewers} onCreated={select} />}
    </div>
  );
}
