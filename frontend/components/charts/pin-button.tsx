"use client";

import { useState } from "react";
import { Pin, PinOff } from "lucide-react";

import { useDataset, useDatasetState } from "@/components/app/dataset-context";
import { Button } from "@/components/ui/button";
import { api, type PinSpec } from "@/lib/api";
import { findPin } from "@/lib/pins";

/** Pins a chart to the Overview, or unpins it when it's already there. */
export function PinButton({ spec, disabled = false }: { spec: PinSpec; disabled?: boolean }) {
  const ds = useDataset();
  const { replace } = useDatasetState();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pinned = findPin(ds.pins, spec);

  const toggle = async () => {
    setBusy(true);
    setError(null);
    try {
      replace(pinned ? await api.unpin(ds.id, pinned.id) : await api.pin(ds.id, spec));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {error && <span role="alert" className="max-w-64 text-xs text-down">{error}</span>}
      <Button variant="outline" size="sm" onClick={toggle} disabled={busy || disabled}
        title={pinned ? "Remove this chart from the Overview" : "Show this chart on the Overview"}>
        {pinned ? <PinOff /> : <Pin />} {pinned ? "Unpin" : "Pin to Overview"}
      </Button>
    </>
  );
}
