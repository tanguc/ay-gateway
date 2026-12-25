import { useQuery } from "@tanstack/react-query";
import { api, part } from "@/api/client";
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
    staleTime: 60_000,
  });
}

/** One day of every key. Unlike /usage/stats it has no end at 200 */
export function useDay(day: string, enabled: boolean) {
  return useQuery({
    queryKey: ["usage", "day", day],
    queryFn: ({ signal }) => api.get<{ totals: (UsageTotals & { consumer: string })[] | null }>("/usage", { query: { from: day, to: day }, signal }),
    enabled,
    refetchInterval: 60_000,
  });
}

export type Forecast = { account: string; window: string; state: "runs_out" | "lasts" | "used_up" | "unknown"; runs_out_at?: string; resets_at?: string };

export function useForecast(enabled: boolean) {
  return useQuery({
    queryKey: ["usage", "forecast"],
    queryFn: ({ signal }) => api.get<{ forecasts: Forecast[] | null }>("/usage/forecast", { signal }).then((a) => a.forecasts ?? []),
    enabled,
    staleTime: 60_000,
  });
}

export type Model = { id: string; name?: string; other_names?: string[]; accounts: { id: string; enabled: boolean }[] };

export function useModels(enabled: boolean) {
  return useQuery({
    queryKey: ["models"],
    queryFn: ({ signal }) => api.get<{ models: Model[] }>("/models", { signal }).then((a) => a.models),
    enabled,
    staleTime: 60_000,
  });
}

export type Pool = { name: string; note?: string; order: string; accounts: { id: string; present?: boolean }[]; shared?: boolean };

export function usePools(enabled: boolean) {
  return useQuery({ queryKey: ["pools"], queryFn: ({ signal }) => api.get<{ pools: Pool[] }>("/pools", { signal }), enabled });
}

/** Never has the key in it */
export type Setup = {
  addresses: { base: string; claude: string; openai: string; gemini: string };
  only_this_machine: boolean;
};

export function useSetup(name: string, app: string, enabled = true) {
  return useQuery({
    queryKey: ["setup", name, app],
    queryFn: ({ signal }) => api.get<Setup>(`/consumers/${part(name)}/setup`, { query: { app }, signal }),
    enabled,
  });
}

export type AuditLine = { time: string; front: string; method: string; route: string; target?: string; result: string; detail?: string; person?: string; with_ai?: boolean };

export function useAudit(name: string, enabled: boolean) {
  return useQuery({
    queryKey: ["audit", "key"],
    queryFn: ({ signal }) => api.get<{ entries: AuditLine[] | null }>("/audit", { query: { limit: 1000 }, signal }).then((a) => a.entries ?? []),
    enabled,
    select: (all) => all.filter((e) => e.target === name && e.result === "ok"),
  });
}
