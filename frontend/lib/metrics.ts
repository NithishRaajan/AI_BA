import type { Profile } from "@/lib/api";

/** Custom metrics with a division (margins, rates) only make sense averaged, never summed. */
export function isRatioMetric(profile: Profile, column: string): boolean {
  return profile.columns.some((c) => c.name === column && !!c.formula?.includes("/"));
}
