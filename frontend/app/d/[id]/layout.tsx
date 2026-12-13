"use client";

import { use } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { DatasetProvider, useDatasetState } from "@/components/app/dataset-context";
import { FilterBar } from "@/components/app/filter-bar";
import { MobileNav, Sidebar } from "@/components/app/sidebar";
import { ErrorNote } from "@/components/app/states";
import { Skeleton } from "@/components/ui/skeleton";

/** Pages that use the global filters (Overview, Explore, Why it changed, Forecast). */
const FILTERED_PAGES = ["", "/explore", "/insights", "/forecast"];

function Shell({ id, children }: { id: string; children: React.ReactNode }) {
  const { dataset, error, loading, reload } = useDatasetState();
  const pathname = usePathname();
  const showFilters = FILTERED_PAGES.some((p) => pathname.replace(/\/$/, "") === `/d/${id}${p}`);

  if (error && !dataset) {
    return (
      <div className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-4 px-6">
        <ErrorNote message={error} onRetry={reload} />
        <Link href="/" className="text-sm text-primary hover:underline">
          ← Back to datasets
        </Link>
      </div>
    );
  }

  if (loading && !dataset) {
    return (
      <div className="flex min-h-dvh">
        <div className="hidden w-60 border-r md:block" />
        <div className="flex flex-1 flex-col gap-4 p-8">
          <Skeleton className="h-8 w-64" />
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-24" />
            ))}
          </div>
          <Skeleton className="h-80" />
        </div>
      </div>
    );
  }

  if (!dataset) return null;

  return (
    <div className="flex min-h-dvh">
      <Sidebar id={id} name={dataset.name} rows={dataset.rows} />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileNav id={id} />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-8 sm:py-8">
          {showFilters && <FilterBar />}
          {children}
        </main>
      </div>
    </div>
  );
}

export default function DatasetLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <DatasetProvider id={id}>
      <Shell id={id}>{children}</Shell>
    </DatasetProvider>
  );
}
