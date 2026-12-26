"use client";

import { Select } from "@/components/ui/select";
import { LANGUAGES, setLanguage, useLanguage, type Language } from "@/lib/language";

/** Language for AI answers, summaries and insights; remembered in this browser. */
export function LanguageSelect({ labelHidden = false, className }: { labelHidden?: boolean; className?: string }) {
  const language = useLanguage();
  return (
    <Select label="Answer language" labelHidden={labelHidden} value={language} onChange={(v) => setLanguage(v as Language)}
      options={LANGUAGES} className={className} />
  );
}
