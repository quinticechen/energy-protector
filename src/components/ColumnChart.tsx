import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export interface ColumnSegment {
  key: string;
  label: string;
  value: number;
  colorClass: string;
}

export interface Column {
  key: string;
  /** Full name, shown in the tooltip. */
  title: string;
  /** Short axis label; omit to leave the tick blank. */
  tick?: string;
  /** Bottom to top. */
  segments: ColumnSegment[];
}

interface ColumnChartProps {
  label: string;
  columns: Column[];
}

/** Smallest 1/2/5 × 10ⁿ at or above the value, kept even so the middle gridline is whole. */
function niceMax(value: number): number {
  if (value <= 2) return 2;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 4, 6, 8, 10].find((item) => item * power >= value) ?? 10;
  return step * power;
}

export function ColumnChart({ label, columns }: ColumnChartProps) {
  const totals = columns.map((column) => column.segments.reduce((sum, segment) => sum + segment.value, 0));
  const max = niceMax(Math.max(0, ...totals));

  return (
    <div role="group" aria-label={label} className="flex gap-2 text-xs tabular-nums text-muted-foreground">
      <div className="flex h-40 flex-col justify-between text-right leading-none" aria-hidden>
        <span>{max}</span>
        <span>{max / 2}</span>
        <span>0</span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="relative h-40 border-b">
          <div className="absolute inset-x-0 top-0 border-t border-border/60" aria-hidden />
          <div className="absolute inset-x-0 top-1/2 border-t border-border/60" aria-hidden />
          <div className="relative flex h-full">
            {columns.map((column, index) => {
              const shown = column.segments.filter((segment) => segment.value > 0);
              const summary = shown.map((segment) => `${segment.label} ${segment.value}`).join(", ");
              return (
                <Tooltip key={column.key} delayDuration={0}>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-label={`${column.title}: ${summary || 0}`}
                      className="flex h-full min-w-0 flex-1 cursor-default items-end justify-center rounded-sm px-px hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="flex w-full max-w-6 flex-col-reverse gap-0.5" style={{ height: `${(totals[index] / max) * 100}%` }}>
                        {shown.map((segment, position) => (
                          <span
                            key={segment.key}
                            className={cn("min-h-0 w-full basis-0", segment.colorClass, position === shown.length - 1 && "rounded-t")}
                            style={{ flexGrow: segment.value }}
                          />
                        ))}
                      </span>
                    </button>
                  </TooltipTrigger>
                  <TooltipContent className="space-y-1">
                    <p className="font-medium">{column.title}</p>
                    {column.segments.map((segment) => (
                      <p key={segment.key} className="flex items-center gap-2 tabular-nums">
                        <span className={cn("h-2 w-2 rounded-sm", segment.colorClass)} aria-hidden />
                        {segment.label} {segment.value}
                      </p>
                    ))}
                  </TooltipContent>
                </Tooltip>
              );
            })}
          </div>
        </div>
        <div className="flex pt-1" aria-hidden>
          {columns.map((column) => (
            <span key={column.key} className="flex h-4 min-w-0 flex-1 justify-center overflow-visible whitespace-nowrap">
              {column.tick}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
