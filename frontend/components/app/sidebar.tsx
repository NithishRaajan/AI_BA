"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3, BrainCircuit, Database, LayoutDashboard, MessageSquareText, Plus, Search, TrendingUp,
} from "lucide-react";

import { LanguageSelect } from "@/components/app/language-select";
import { Logo } from "@/components/app/logo";
import { ThemeToggle } from "@/components/app/theme-toggle";
import { cn } from "@/lib/utils";

export const NAV = [
  { href: "", label: "Overview", icon: LayoutDashboard },
  { href: "/ask", label: "Ask AI", icon: MessageSquareText },
  { href: "/explore", label: "Explore", icon: BarChart3 },
  { href: "/insights", label: "Why it changed", icon: Search },
  { href: "/forecast", label: "Forecast", icon: TrendingUp },
  { href: "/models", label: "Models", icon: BrainCircuit },
  { href: "/data", label: "Data", icon: Database },
];

export function Sidebar({ id, name, rows }: { id: string; name: string; rows: number }) {
  const pathname = usePathname();
  const base = `/d/${id}`;

  return (
    <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r bg-sidebar md:flex">
      <div className="flex h-14 items-center justify-between px-4">
        <Logo />
        <ThemeToggle />
      </div>
      <div className="mx-3 mb-3 rounded-lg bg-sidebar-accent px-3 py-2.5">
        <p className="truncate text-sm font-medium" title={name}>
          {name}
        </p>
        <p className="text-xs text-muted-foreground tabular">{rows.toLocaleString()} rows</p>
      </div>
      <nav aria-label="Dataset" className="flex flex-1 flex-col gap-0.5 px-3">
        {NAV.map(({ href, label, icon: Icon }) => {
          const target = base + href;
          const active = href === "" ? pathname === base : pathname.startsWith(target);
          return (
            <Link
              key={label}
              href={target}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground",
                active && "bg-sidebar-accent font-medium text-foreground"
              )}
            >
              <Icon className={cn("size-4", active && "text-primary")} aria-hidden />
              {label}
            </Link>
          );
        })}
      </nav>
      <div className="flex flex-col gap-3 p-3">
        <LanguageSelect />
        <Link
          href="/"
          className="flex h-9 items-center justify-center gap-2 rounded-lg border text-sm font-medium transition-colors hover:bg-sidebar-accent"
        >
          <Plus className="size-4" aria-hidden /> New dataset
        </Link>
      </div>
    </aside>
  );
}

/** Horizontal navigation for small screens. */
export function MobileNav({ id }: { id: string }) {
  const pathname = usePathname();
  const base = `/d/${id}`;
  return (
    <div className="sticky top-0 z-20 border-b bg-background/90 backdrop-blur md:hidden">
      <div className="flex h-12 items-center justify-between px-4">
        <Logo />
        <div className="flex items-center gap-1">
          <LanguageSelect labelHidden className="w-36" />
          <ThemeToggle />
        </div>
      </div>
      <nav aria-label="Dataset" className="flex gap-1 overflow-x-auto px-3 pb-2">
        {NAV.map(({ href, label }) => {
          const target = base + href;
          const active = href === "" ? pathname === base : pathname.startsWith(target);
          return (
            <Link
              key={label}
              href={target}
              aria-current={active ? "page" : undefined}
              className={cn("shrink-0 rounded-md px-2.5 py-1.5 text-sm text-muted-foreground", active && "bg-muted font-medium text-foreground")}
            >
              {label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
