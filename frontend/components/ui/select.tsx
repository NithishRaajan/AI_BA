import * as React from "react";
import { ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";

export interface SelectOption {
  value: string;
  label: string;
}

/** Native select styled to match the design system (accessible and keyboard friendly). */
export function Select({
  label,
  labelHidden = false,
  value,
  onChange,
  options,
  placeholder,
  className,
  disabled,
}: {
  label?: string;
  /** Keep the label for screen readers only. */
  labelHidden?: boolean;
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  className?: string;
  disabled?: boolean;
}) {
  const id = React.useId();
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      {label && (
        <label htmlFor={id} className={labelHidden ? "sr-only" : "text-xs font-medium text-muted-foreground"}>
          {label}
        </label>
      )}
      <div className="relative">
        <select
          id={id}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          className="h-9 w-full appearance-none truncate rounded-lg border border-input bg-card pl-3 pr-8 text-sm outline-none transition-colors hover:border-foreground/20 focus-visible:ring-3 focus-visible:ring-ring/40 disabled:opacity-50"
        >
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      </div>
    </div>
  );
}
