import { useQuery } from "@tanstack/react-query";
import { setZone } from "@/lib/format";
import { api } from "./client";
import { isCode } from "./errors";

// GET /usage/stats, the same as /v8/management/observability/usage/stats

export type UsageTotals = {
  requests: number;
  failed: number;
  refused: number;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
  other_tokens: number;
  /** decimal text in USD, at the list prices of the makers */
  cost_usd?: string;
  cache_savings_usd?: string;
  unpriced_requests?: number;
  last_at?: string;
  avg_ttft_ms?: number | null;
  avg_duration_ms?: number | null;
  working_seconds?: number;
  sessions?: number;
};

export type Series = Partial<Record<keyof UsageTotals, number[]>>;

export type UsageGroup = UsageTotals & {
  consumer?: string;
  account?: string;
  account_ref?: string;
  account_name?: string;
  model?: string;
  provider?: string;
  app?: string;
  app_kind?: string;
  series?: Series;
};

export type UsageStats = {
  from: string;
  to: string;
  bucket?: "minute" | "hour" | "day";
  timezone: string;
  utc_offset: string;
  totals: UsageTotals;
  buckets?: string[];
  series?: Series;
  groups: UsageGroup[];
  rest?: UsageTotals & { groups: number; series?: Series };
  hours_since?: string;
  recording: boolean;
  persistent: boolean;
  unreadable: string[];
};

export type StatsQuery = {
  group_by?: string;
  consumer?: string | string[];
  account?: string | string[];
  model?: string | string[];
  provider?: string | string[];
  app?: string | string[];
  from?: string;
  to?: string;
  bucket?: "minute" | "hour" | "day";
  activity?: 1;
  order?: "tokens" | "requests" | "failed" | "refused";
  top?: number;
};

/**
 * The tokens of a row as the gateway counts them for limits: sent, written and
 * saved to the cache. Reads from the cache come on top and are shown apart.
 * The only place that puts them together, the answer has the parts alone.
 */
export function tokensOf(row: Pick<UsageTotals, "input_tokens" | "output_tokens" | "cache_write_tokens" | "other_tokens">) {
  return row.input_tokens + row.output_tokens + row.cache_write_tokens + row.other_tokens;
}

/** tokensOf for every bucket of a series */
export function tokenSeries(series: Series | undefined): number[] {
  const { input_tokens = [], output_tokens = [], cache_write_tokens = [], other_tokens = [] } = series ?? {};
  return input_tokens.map((n, i) => n + (output_tokens[i] ?? 0) + (cache_write_tokens[i] ?? 0) + (other_tokens[i] ?? 0));
}

// rows of another split or another stretch of time would stand under the wrong heading
const alike = (before: unknown, now: StatsQuery) =>
  !!before && (["group_by", "bucket", "from", "to", "activity"] as const).every((f) => (before as StatsQuery)[f] === now[f]);

/** keep: the last answer stays while other filters or another order load. fresh: for how long it is not asked again, in ms */
export function useStats(query: StatsQuery, options: { enabled?: boolean; every?: number; keep?: boolean; fresh?: number } = {}) {
  return useQuery({
    queryKey: ["usage", "stats", query],
    queryFn: ({ signal }) => api.get<UsageStats>("/usage/stats", { query, signal }),
    enabled: options.enabled,
    // an undefined one would take the place of the default
    ...(options.every && { refetchInterval: (query: { state: { error: Error | null } }) => (isCode(query.state.error, "unreachable") ? 10_000 : options.every) }),
    ...(options.fresh !== undefined && { staleTime: options.fresh }),
    ...(options.keep && { placeholderData: (last: UsageStats | undefined, before?: { queryKey: readonly unknown[] }) => (alike(before?.queryKey[2], query) ? last : undefined) }),
  });
}

/** Learns the time zone of the gateway. Once, in the shell */
export function useZone(enabled: boolean) {
  useQuery({
    queryKey: ["zone"],
    queryFn: async ({ signal }) => {
      const { timezone, utc_offset } = await api.get<UsageStats>("/usage/stats", { query: { top: 1 }, signal });
      setZone(timezone, utc_offset);
      return utc_offset;
    },
    enabled,
    staleTime: 3_600_000,
  });
}

export type Forecast = {
  account: string;
  window: string;
  used_percent?: number;
  seen_at?: string;
  resets_at?: string;
  state: "runs_out" | "lasts" | "used_up" | "unknown";
  runs_out_at?: string;
};

/** When limits run out, by account and window */
export function useForecast(enabled: boolean) {
  return useQuery({
    queryKey: ["forecast"],
    queryFn: ({ signal }) => api.get<{ forecasts: Forecast[] | null }>("/usage/forecast", { signal }).then((a) => a.forecasts ?? []),
    enabled,
    refetchInterval: 60_000,
  });
}
