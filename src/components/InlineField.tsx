import type { FocusEvent, KeyboardEvent } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

interface InlineFieldProps {
  value: string;
  onSave: (value: string, revert: () => void) => void;
  "aria-label": string;
  placeholder?: string;
  maxLength?: number;
  className?: string;
  /** Wraps long text instead of cutting it off. Enter still saves. */
  multiline?: boolean;
}

type Field = HTMLInputElement | HTMLTextAreaElement;

/** Text that saves when you press Enter or leave the field; Escape undoes the edit. */
export function InlineField({ value, onSave, multiline = false, ...props }: InlineFieldProps) {
  const field = {
    defaultValue: value,
    onKeyDown: (event: KeyboardEvent<Field>) => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === "Escape") event.currentTarget.value = value;
      if (event.key === "Enter" || event.key === "Escape") {
        event.preventDefault();
        event.currentTarget.blur();
      }
    },
    onBlur: (event: FocusEvent<Field>) => {
      const input = event.currentTarget;
      const next = input.value.replace(/\s*\n\s*/g, " ").trim();
      const revert = () => {
        input.value = value;
      };
      if (next === value) revert();
      else onSave(next, revert);
    },
    ...props,
  };
  // The key remounts the field when the stored value changes.
  return multiline ? (
    <Textarea key={value} rows={2} {...field} className="min-h-0 resize-none text-base [field-sizing:content] md:text-sm" />
  ) : (
    <Input key={value} {...field} />
  );
}
