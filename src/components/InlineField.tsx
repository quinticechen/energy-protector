import { Input } from "@/components/ui/input";

interface InlineFieldProps {
  value: string;
  onSave: (value: string, revert: () => void) => void;
  "aria-label": string;
  placeholder?: string;
  maxLength?: number;
  className?: string;
}

/** Text that saves when you press Enter or leave the field; Escape undoes the edit. */
export function InlineField({ value, onSave, ...props }: InlineFieldProps) {
  return (
    <Input
      // Remount when the stored value changes.
      key={value}
      defaultValue={value}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape") event.currentTarget.value = value;
        if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur();
      }}
      onBlur={(event) => {
        const input = event.currentTarget;
        const next = input.value.trim();
        const revert = () => {
          input.value = value;
        };
        if (next === value) revert();
        else onSave(next, revert);
      }}
      {...props}
    />
  );
}
