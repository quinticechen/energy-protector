import { useTranslation } from "react-i18next";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useViewerContext } from "@/hooks/useViewers";

export function ViewerSwitcher() {
  const { t } = useTranslation();
  const { viewers, current, select } = useViewerContext();
  return (
    <Select value={current.id} onValueChange={select}>
      <SelectTrigger className="h-9 w-24 sm:w-32" aria-label={t("viewers.current")}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {viewers.map((viewer) => (
          <SelectItem key={viewer.id} value={viewer.id}>
            {viewer.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
