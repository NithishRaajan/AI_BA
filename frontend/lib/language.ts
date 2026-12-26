import { useSyncExternalStore } from "react";

/** Language of AI answers, summaries and insight texts. Menus and buttons stay in English. */
export type Language = "en" | "hi" | "ta";

export const LANGUAGES: { value: Language; label: string }[] = [
  { value: "en", label: "English" },
  { value: "hi", label: "हिन्दी (Hindi)" },
  { value: "ta", label: "தமிழ் (Tamil)" },
];

const KEY = "asyst-language";
const listeners = new Set<() => void>();
// Used when the browser doesn't allow storage (private mode)
let picked: Language | null = null;

export function getLanguage(): Language {
  if (typeof window === "undefined") return "en";
  if (picked) return picked;
  try {
    return LANGUAGES.find((l) => l.value === localStorage.getItem(KEY))?.value ?? "en";
  } catch {
    return "en";
  }
}

export function setLanguage(language: Language) {
  picked = language;
  try {
    localStorage.setItem(KEY, language);
  } catch {
    /* private mode */
  }
  listeners.forEach((l) => l());
}

function subscribe(callback: () => void) {
  // Changed in another tab
  const onStorage = (e: StorageEvent) => {
    if (e.key !== KEY) return;
    picked = null;
    callback();
  };
  listeners.add(callback);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(callback);
    window.removeEventListener("storage", onStorage);
  };
}

export function useLanguage(): Language {
  return useSyncExternalStore(subscribe, getLanguage, () => "en");
}
