"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";

import { api, type Dataset } from "@/lib/api";

interface DatasetState {
  dataset: Dataset | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
}

const DatasetContext = createContext<DatasetState | null>(null);

export function DatasetProvider({ id, children }: { id: string; children: React.ReactNode }) {
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);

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

  return <DatasetContext.Provider value={{ dataset, error, loading, reload }}>{children}</DatasetContext.Provider>;
}

export function useDatasetState(): DatasetState {
  const ctx = useContext(DatasetContext);
  if (!ctx) throw new Error("useDatasetState must be used inside DatasetProvider");
  return ctx;
}

/** For pages rendered inside the dataset layout, which only renders children once the dataset is loaded. */
export function useDataset(): Dataset {
  const { dataset } = useDatasetState();
  if (!dataset) throw new Error("Dataset not loaded");
  return dataset;
}
