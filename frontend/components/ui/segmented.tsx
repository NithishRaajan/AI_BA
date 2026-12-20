"use client";

import { cn } from "@/lib/utils";

/** Small segmented control used for chart type / view switches. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
  labelHidden = false,
  className,
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string; icon?: React.ReactNode }[];
  label?: string;
  /** Keep the label for screen readers only. */
  labelHidden?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      {label && !labelHidden && <span className="text-xs font-medium text-muted-foreground">{label}</span>}
      <div role="radiogroup" aria-label={label} className="inline-flex h-9 items-center gap-0.5 rounded-lg bg-muted p-0.5">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={value === o.value}
            onClick={() => onChange(o.value)}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm text-muted-foreground transition-colors hover:text-foreground [&_svg]:size-4",
              value === o.value && "bg-card text-foreground shadow-sm ring-1 ring-border"
            )}
          >
            {o.icon}
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
