import { ArrowDownRight, ArrowUpRight } from "lucide-react";

import { formatPct } from "@/lib/format";
import { cn } from "@/lib/utils";

export function StatTile({
  label,
  value,
  hint,
  change,
  className,
}: {
  label: string;
  value: string;
  hint?: string;
  change?: number | null;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1 rounded-xl bg-card p-4 ring-1 ring-border", className)}>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <span className="text-2xl font-semibold tracking-tight">{value}</span>
      {(change !== undefined && change !== null) || hint ? (
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {change !== undefined && change !== null && (
            <span className={cn("inline-flex items-center font-medium", change >= 0 ? "text-up" : "text-down")}>
              {change >= 0 ? <ArrowUpRight className="size-3.5" aria-hidden /> : <ArrowDownRight className="size-3.5" aria-hidden />}
              {formatPct(change, 1, true)}
            </span>
          )}
          {hint}
        </span>
      ) : null}
    </div>
  );
}
