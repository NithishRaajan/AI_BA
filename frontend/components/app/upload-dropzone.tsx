"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileSpreadsheet, Loader2, UploadCloud } from "lucide-react";

import { ErrorNote } from "@/components/app/states";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

const ACCEPT = ".csv,.xlsx";

export function UploadDropzone({ compact = false }: { compact?: boolean }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    if (!/\.(csv|xlsx)$/i.test(file.name)) {
      setError("Please choose a .csv or .xlsx file.");
      return;
    }
    setError(null);
    setBusy(file.name);
    try {
      const ds = await api.upload(file);
      router.push(`/d/${ds.id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        disabled={!!busy}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleFile(e.dataTransfer.files?.[0]);
        }}
        className={cn(
          "group flex w-full flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed bg-card text-center transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
          compact ? "px-6 py-8" : "px-8 py-14",
          dragging ? "border-primary bg-accent" : "border-border hover:border-primary/50 hover:bg-accent/40",
          busy && "cursor-wait"
        )}
      >
        <div className="flex size-12 items-center justify-center rounded-xl bg-accent text-accent-foreground">
          {busy ? <Loader2 className="size-6 animate-spin" /> : <UploadCloud className="size-6" />}
        </div>
        {busy ? (
          <div>
            <p className="font-medium">Analysing {busy}…</p>
            <p className="mt-1 text-sm text-muted-foreground">Cleaning, profiling and finding the first insights.</p>
          </div>
        ) : (
          <div>
            <p className="font-medium">Drop a spreadsheet here, or click to browse</p>
            <p className="mt-1 flex items-center justify-center gap-1.5 text-sm text-muted-foreground">
              <FileSpreadsheet className="size-4" aria-hidden /> CSV or Excel (.xlsx), up to 50 MB
            </p>
          </div>
        )}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          handleFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {error && <ErrorNote message={error} />}
    </div>
  );
}
