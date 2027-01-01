import { useQuery } from "@tanstack/react-query";
import { api, often, part } from "@/api/client";
import type { UsageTotals } from "@/api/usage";

/** A program the gateway saw with a key, see "Programs" in docs/management-api-v8.md */
export type Program = UsageTotals & {
  consumer: string;
  app: string;
  app_kind: string;
  app_version?: string;
  first_seen?: string;
  last_seen?: string;
};

export function usePrograms(consumer: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["usage", "apps", consumer ?? ""],
    queryFn: ({ signal }) => api.get<{ from: string; apps: Program[] }>("/usage/apps", { query: { consumer }, signal }),
    enabled,
    refetchInterval: often,
  });
}

/** One day of every key. Unlike /usage/stats it has no end at 200 */
export function useDay(day: string, enabled: boolean) {
  return useQuery({
    queryKey: ["usage", "day", day],
    queryFn: ({ signal }) => api.get<{ totals: (UsageTotals & { consumer: string })[] | null }>("/usage", { query: { from: day, to: day }, signal }),
    enabled,
    refetchInterval: often,
  });
}

/** Never has the key in it */
export type Setup = {
  /** mcp is missing when the gateway has it turned off */
  addresses: { base: string; claude: string; openai: string; gemini: string; mcp?: string };
  only_this_machine: boolean;
};

export function useSetup(name: string, app: string, enabled = true) {
  return useQuery({
    queryKey: ["setup", name, app],
    queryFn: ({ signal }) => api.get<Setup>(`/consumers/${part(name)}/setup`, { query: { app }, signal }),
    enabled,
  });
}
