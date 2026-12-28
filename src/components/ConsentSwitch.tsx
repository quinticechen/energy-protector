import { useId } from "react";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

interface ConsentSwitchProps {
  title: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/** One permission the viewer turns on themselves; always starts off. */
export function ConsentSwitch({ title, description, checked, onChange }: ConsentSwitchProps) {
  const id = useId();
  return (
    <div className="flex items-start gap-3 rounded-md border px-3 py-3">
      <div className="flex-1 space-y-1">
        <Label htmlFor={id} className="text-base leading-snug">
          {title}
        </Label>
        <p id={`${id}-description`} className="text-sm text-muted-foreground">
          {description}
        </p>
      </div>
      <Switch id={id} aria-describedby={`${id}-description`} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
