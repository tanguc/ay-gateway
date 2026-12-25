import type { UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";
import { type Series, tokenSeries, tokensOf, type UsageStats, useStats } from "@/api/usage";
import { Card, Metric, Metrics } from "@/components/ui/card";
import { CompareBars, LegendItem } from "@/components/ui/charts";
import { Loaded } from "@/components/ui/states";
import { addDays, count, money, plural, share, type Times, tokens, useNow, useTimes } from "@/lib/format";

type What = "tokens" | "requests" | "failed" | "refused";

const words: Record<What, { title: string; unit: string }> = {
  tokens: { title: "Tokens by hour", unit: "tokens" },
  requests: { title: "Requests by hour", unit: "requests" },
  failed: { title: "Requests that failed at a provider", unit: "failed" },
  refused: { title: "Requests no account could take", unit: "refused" },
};

const seriesOf = (what: What, series: Series | undefined) => (what === "tokens" ? tokenSeries(series) : (series?.[what] ?? []));

/** The values of a day on the 24 hours of its clock. The buckets are hours in UTC */
export function byHour(stats: UsageStats | undefined, what: What, times: Times): number[] {
  const out = Array<number>(24).fill(0);
  const values = seriesOf(what, stats?.series);
  stats?.buckets?.forEach((at, i) => {
    // two hours of a day can have the same name when the clock goes back
    out[times.hour(at)]! += values[i] ?? 0;
  });
  return out;
}

const two = (n: number) => String(n).padStart(2, "0");

/** Today, hour by hour, against yesterday */
export function Today({ query, day }: { query: UseQueryResult<UsageStats>; day: string }) {
  const [what, setWhat] = useState<What>("tokens");
  const times = useTimes();
  const now = useNow();
  const before = addDays(day, -1);
  const yesterday = useStats({ from: before, to: before, bucket: "hour" }, { enabled: times.ready });
  // the same stretch of yesterday, added up by the gateway. Hours are the finest it keeps
  const hour = new Date(Math.floor(now.getTime() / 3600_000) * 3600_000);
  const start = query.data?.from;
  const byNow = useStats(
    { from: start && new Date(Date.parse(start) - 24 * 3600_000).toISOString(), to: new Date(hour.getTime() - 24 * 3600_000).toISOString() },
    { enabled: !!start && hour.getTime() > Date.parse(start) },
  );

  return (
    <Card label="Today">
      <Loaded what="Usage" query={query}>
        {({ totals, ...stats }) => {
          const format = what === "tokens" ? tokens : count;
          const [a, b] = [byHour({ totals, ...stats }, what, times), byHour(yesterday.data, what, times)];
          const at = times.hour(now);
          const earlier = byNow.data?.totals;
          return (
            <>
              <Metrics>
                <Metric
                  name="Tokens today"
                  value={tokens(tokensOf(totals))}
                  note={earlier ? `${tokens(tokensOf(earlier))} yesterday by ${times.clock(hour)}` : " "}
                  on={what === "tokens"}
                  onPick={() => setWhat("tokens")}
                />
                <Metric
                  name="Requests"
                  value={count(totals.requests)}
                  note={earlier ? `${count(earlier.requests)} yesterday by ${times.clock(hour)}` : " "}
                  on={what === "requests"}
                  onPick={() => setWhat("requests")}
                />
                <Metric name="Failed" value={count(totals.failed)} note={`${share(totals.failed, totals.requests)} of all requests`} on={what === "failed"} onPick={() => setWhat("failed")} />
                <Metric
                  name="Refused"
                  value={count(totals.refused)}
                  note="no account could take them"
                  tone={totals.refused ? "bad" : undefined}
                  on={what === "refused"}
                  onPick={() => setWhat("refused")}
                />
              </Metrics>
              <div className="px-card pt-4 pb-3.5">
                <CompareBars
                  title={words[what].title}
                  format={format}
                  colors={[what === "failed" || what === "refused" ? "var(--destructive)" : "var(--chart-1)", "var(--chart-3)"]}
                  ticks={["00:00", "06:00", "12:00", "18:00", "23:00"]}
                  legend={
                    <>
                      <LegendItem color={what === "failed" || what === "refused" ? "var(--destructive)" : "var(--chart-1)"}>Today</LegendItem>
                      <LegendItem color="var(--chart-3)">Yesterday</LegendItem>
                    </>
                  }
                  buckets={a.map((n, i) => ({
                    key: two(i),
                    values: [n, b[i]!],
                    label: `${two(i)}:00 to ${two(i + 1)}:00: ${i > at ? "" : `${format(n)} ${words[what].unit}, `}${format(b[i])} yesterday`,
                  }))}
                />
              </div>
              <p className="sm dim border-t border-border px-card py-[11px]">
                {money(totals.cost_usd ?? 0)} at the list prices of the makers, not your bill.{" "}
                {totals.unpriced_requests ? `${plural(totals.unpriced_requests, "request has", "requests have")} no known price. ` : ""}
                Tokens count text sent, written and saved to the cache. Reads from the cache come on top: {tokens(totals.cache_read_tokens)}.
                {!stats.recording && " The gateway does not count usage right now, because the access rules are not running."}
              </p>
            </>
          );
        }}
      </Loaded>
    </Card>
  );
}
