import { tokenSeries, tokensOf, type UsageGroup, type UsageStats } from "@/api/usage";
import type { Times } from "@/lib/format";
import { dayName } from "@/lib/format";
import { hasHours } from "@/pages/usage/logic";

// The usage of one key: which stretch of time is on the screen, and its parts

/** from and to are days, or times for a stretch that starts within a day */
export type Stretch = { from: string; to: string; bucket: "minute" | "hour" | "day" };

const HOUR = 3600_000;
const iso = (at: number) => new Date(at).toISOString().replace(".000Z", "Z");
const isDay = (at: string) => at.length === 10;

/**
 * What to ask for after somebody picked the bars a to b: the same stretch in
 * the finest bars the gateway still has. Hours last 8 days, minutes 3 hours.
 * null when that would show the same again.
 */
export function zoomInto(stats: Pick<UsageStats, "bucket" | "buckets" | "hours_since">, a: number, b: number, times: Times, now: Date): Stretch | null {
  const { bucket = "day", buckets = [] } = stats;
  const first = buckets[Math.min(a, b)];
  const last = buckets[Math.max(a, b)];
  if (!first || !last) return null;
  const all = Math.abs(a - b) === buckets.length - 1;
  if (bucket === "day") {
    if (hasHours(first, stats, times, now)) return { from: first, to: last, bucket: "hour" };
    return all ? null : { from: first, to: last, bucket: "day" };
  }
  const from = Date.parse(first);
  const minute = Math.ceil(now.getTime() / 60_000) * 60_000;
  if (bucket === "hour" && from >= now.getTime() - 3 * HOUR) return { from: iso(from), to: iso(Math.min(Date.parse(last) + HOUR, minute)), bucket: "minute" };
  return all ? null : { from: iso(from), to: iso(Date.parse(last) + (bucket === "hour" ? HOUR : 60_000)), bucket };
}

/** "24 Dec", "22 Dec to 24 Dec", "24 Dec, 14:00 to 17:00" */
export function stretchName({ from, to }: Pick<Stretch, "from" | "to">, times: Times): string {
  if (isDay(from)) return from === to ? dayName(from) : `${dayName(from)} to ${dayName(to)}`;
  // midnight belongs to the day before it
  const same = times.dayKey(from) === times.dayKey(Date.parse(to) - 1);
  return same ? `${dayName(times.dayKey(from))}, ${times.clock(from)} to ${times.clock(to)}` : `${dayName(times.dayKey(from))} ${times.clock(from)} to ${dayName(times.dayKey(to))} ${times.clock(to)}`;
}

/** The name of the bars a to b */
export function barsName(stats: Pick<UsageStats, "bucket" | "buckets">, a: number, b: number, times: Times): string {
  const { bucket = "day", buckets = [] } = stats;
  const from = buckets[Math.min(a, b)];
  const to = buckets[Math.max(a, b)];
  if (!from || !to) return "";
  return stretchName({ from, to: bucket === "day" ? to : iso(Date.parse(to) + (bucket === "hour" ? HOUR : 60_000)) }, times);
}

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
