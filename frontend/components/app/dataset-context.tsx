"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";

import { api, type Dataset, type Filters } from "@/lib/api";
import { activeFilters } from "@/lib/filters";

interface DatasetState {
  dataset: Dataset | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
  /** Swap in an updated dataset returned by the API (e.g. after a column change), without reloading. */
  replace: (dataset: Dataset) => void;
  /** Global filters for Overview, Explore, Why it changed and Forecast; null when nothing is filtered. */
  filters: Filters | null;
  setFilters: (filters: Filters) => void;
}

const DatasetContext = createContext<DatasetState | null>(null);

export function DatasetProvider({ id, children }: { id: string; children: React.ReactNode }) {
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  // Filters belong to one dataset: switching datasets starts unfiltered
  const [filterState, setFilterState] = useState<{ id: string; filters: Filters | null }>({ id, filters: null });
  const filters = filterState.id === id ? filterState.filters : null;
  const setFilters = useCallback((f: Filters) => setFilterState({ id, filters: activeFilters(f) }), [id]);

  useEffect(() => {
    let active = true;
    api
      .getDataset(id)
      .then((d) => active && (setDataset(d), setError(null)))
      .catch((e: Error) => active && setError(e.message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [id, version]);

  const reload = useCallback(() => {
    setLoading(true);
    setVersion((v) => v + 1);
  }, []);

  const replace = useCallback((d: Dataset) => {
    setDataset(d);
    setError(null);
  }, []);

  return <DatasetContext.Provider value={{ dataset, error, loading, reload, replace, filters, setFilters }}>{children}</DatasetContext.Provider>;
}

export function useDatasetState(): DatasetState {
  const ctx = useContext(DatasetContext);
  if (!ctx) throw new Error("useDatasetState must be used inside DatasetProvider");
  return ctx;
}

/** The active global filters (null when none) and a setter. */
export function useFilters(): { filters: Filters | null; setFilters: (filters: Filters) => void } {
  const { filters, setFilters } = useDatasetState();
  return { filters, setFilters };
}

/** For pages rendered inside the dataset layout, which only renders children once the dataset is loaded. */
export function useDataset(): Dataset {
  const { dataset } = useDatasetState();
  if (!dataset) throw new Error("Dataset not loaded");
  return dataset;
}
