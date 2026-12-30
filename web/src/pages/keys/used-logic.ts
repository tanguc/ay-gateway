import { tokenSeries, tokensOf, type UsageGroup, type UsageStats } from "@/api/usage";

// The parts of the usage of one key

/** The largest groups for the chart, and all others as one more */
export function layers(stats: Pick<UsageStats, "groups" | "series">, most = 4): number[][] {
  const top = stats.groups.slice(0, most).map((g) => tokenSeries(g.series));
  const all = tokenSeries(stats.series);
  const rest = all.map((n, i) => Math.max(0, n - top.reduce((sum, one) => sum + (one[i] ?? 0), 0)));
  return rest.some((n) => n > 0) ? [...top, rest] : top;
}

export type Line = { requests: number; tokens: number; cost?: string | number };

/** The numbers of a group, of one bar when one is pointed at */
export function lineOf(g: UsageGroup, at: number | null): Line {
  const free = (requests: number, without: number | undefined, cost: string | number | undefined) => (requests > 0 && (without ?? 0) >= requests ? undefined : cost);
  if (at === null) return { requests: g.requests, tokens: tokensOf(g), cost: free(g.requests, g.unpriced_requests, g.cost_usd) };
  const requests = g.series?.requests?.[at] ?? 0;
  return { requests, tokens: tokenSeries(g.series)[at] ?? 0, cost: free(requests, g.series?.unpriced_requests?.[at], g.series?.cost_usd?.[at]) };
}
