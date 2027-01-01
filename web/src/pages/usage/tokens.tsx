import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useAccounts } from "@/api/accounts";
import { api } from "@/api/client";
import { isCode } from "@/api/errors";
import { useKeys } from "@/api/keys";
import { useCan, useReadsNames } from "@/api/session";
import { tokensOf, type UsageGroup, type UsageStats, type UsageTotals, useStats } from "@/api/usage";
import { Button, TextButton } from "@/components/ui/button";
import { Card, Metric, Metrics } from "@/components/ui/card";
import { type Bucket, niceTop, StackedBars } from "@/components/ui/charts";
import { Segmented } from "@/components/ui/choice";
import { Select } from "@/components/ui/field";
import { SearchSelect } from "@/components/ui/search-select";
import { Loaded, State } from "@/components/ui/states";
import { type Column, Table } from "@/components/ui/table";
import { cn } from "@/lib/cn";
import { accountLabel, distinctLabels } from "@/lib/find";
import { addDays, count, dayName, money, ms, plural, share, tokens, useNow, useTimes } from "@/lib/format";
import { provider } from "@/lib/words";
import {
  type By,
  byWords,
  type Change,
  countTop,
  dims,
  hasHours,
  idOf,
  isUsed,
  type Metric as What,
  namesOf,
  nameOf,
  next,
  notRecorded,
  orderRows,
  questions,
  say,
  seriesOf,
  splits,
  ticksOf,
  unpriced,
  valueOf,
  type View,
  writeZoom,
} from "./logic";
import { PeriodPick } from "./period";
import { barsName, type Stretch, stretchName, zoomInto } from "./zoom";

const colors = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)"];
const restColor = "var(--chart-5)";
const oldColor = "var(--border)";
const others: By[] = ["key", "account", "model", "app"];

/** Tokens and requests: four numbers, the days or hours, and who it was */
export function Tokens({ view, change }: { view: View; change: Change }) {
  const times = useTimes();
  const now = useNow();
  const today = times.dayKey(now);
  const asked = questions(view, today);
  const options = { enabled: times.ready, keep: true, ...(!view.day && !view.zoom.length && { every: 60_000 }) };
  const chart = useStats(asked.chart, options);
  const table = useStats(asked.table, options);
  const filtered = Object.keys(view.filters).length > 0;
  const named = useReadsNames();
  const clear = () => change({ key: "", account: "", model: "", app: "", provider: "" });
  const gone = isCode(chart.error, "hours_gone") || isCode(chart.error, "minutes_gone");
  const back = () => change({ zoom: writeZoom(view.zoom.slice(0, -1)) });
  const nothing = chart.data && !isUsed(chart.data.totals) && table.data && !table.data.groups.some(isUsed);

  return (
    <>
      <div className="flt">
        <PeriodPick value={String(view.days)} live change={change} />
        <span className="hm grow" />
        <Filters view={view} change={change} from={addDays(today || "2026-01-01", 1 - view.days)} to={today} ready={times.ready && !!table.data} />
        {filtered && (
          <Button variant="ghost" onClick={clear}>
            Clear
          </Button>
        )}
      </div>
      {gone ? (
        <Card label="Chart">
          {view.zoom.length ? (
            <State icon="clock" title="This is too long ago for such small steps" action={<Button onClick={() => change({ zoom: "" })}>Zoom out</Button>}>
              The gateway keeps minutes for 3 hours and hours for 8 days.
            </State>
          ) : (
            <State icon="clock" title="The hours of this day are gone" action={<Button onClick={() => change({ day: "" })}>All days</Button>}>
              The gateway keeps the hours of the last 8 days. The day itself is still there.
            </State>
          )}
        </Card>
      ) : nothing ? (
        <Card label="Chart">
          <State icon="use" title="No usage here" action={filtered ? <Button onClick={clear}>Clear the filters</Button> : view.zoom.length ? <Button onClick={back}>Back</Button> : view.day ? <Button onClick={() => change({ day: "" })}>All days</Button> : undefined}>
            {filtered ? "Nothing matches these filters in this period." : "No request came in this period."}
          </State>
        </Card>
      ) : (
        <>
          <Card label="Chart" className={cn(chart.isPlaceholderData && "opacity-60")} aria-busy={chart.isPlaceholderData || undefined}>
            <Loaded what="Usage" query={chart}>
              {(stats) => <Chart stats={stats} table={table.data} view={view} today={today} change={change} />}
            </Loaded>
          </Card>
          <Card
            title={<span>By {byWords[view.by].toLowerCase()}</span>}
            label="Table"
            className={cn("ug", table.isPlaceholderData && "opacity-60")}
            aria-busy={table.isPlaceholderData || undefined}
            action={
              <Segmented
                label="Split by"
                value={view.by}
                items={splits(named).map((value) => ({ value, label: byWords[value] }))}
                onChange={(by) => change({ by: by === "key" ? "" : by })}
              />
            }
          >
            <Loaded what="Usage" query={table}>
              {(stats) => <Rows stats={stats} chart={chart.data} view={view} change={change} />}
            </Loaded>
          </Card>
        </>
      )}
    </>
  );
}

type FilterProps = { view: View; change: Change; from: string; to: string; ready: boolean };

/** What was used in the period, and what is there now when this person may see it */
function Filters({ view, change, from, to, ready }: FilterProps) {
  const can = useCan();
  const named = useReadsNames();
  const keys = useKeys(can("keys"));
  const accounts = useAccounts(can("accounts"));
  // after the page has its own numbers, and seldom
  const options = { enabled: ready, fresh: 300_000 };
  const ask = (by: By) => ({ group_by: dims[by], order: "tokens" as const, from, to, top: 200 });
  const used: Partial<Record<By, UsageStats>> = {
    key: useStats(ask("key"), options).data,
    account: useStats(ask("account"), { ...options, enabled: ready && named }).data,
    model: useStats(ask("model"), options).data,
    app: useStats(ask("app"), options).data,
    provider: useStats(ask("provider"), options).data,
  };
  const choices = (by: By) => {
    const groups = (used[by]?.groups ?? []).filter((g) => idOf(g, by) !== "(other)");
    const picked = view.filters[by];
    const every = { value: "", label: `Every ${byWords[by].toLowerCase()}` };
    if (by === "account") {
      const entries = new Map<string, { name: string; source?: string; plan?: string | null; email?: string | null }>();
      for (const g of groups) {
        const id = idOf(g, by);
        entries.set(id, id === "(none)" || id === "(unknown)" ? { name: nameOf(g, by) } : { name: g.account_name || id, source: g.provider ? provider(g.provider) : undefined });
      }
      for (const a of accounts.data ?? []) for (const id of a.account_ids) {
        entries.set(id, { name: a.name, source: a.provider ? provider(a.provider) : undefined, plan: a.plan, email: a.email });
      }
      if (picked && !entries.has(picked)) entries.set(picked, { name: nameOf({ account: picked }, by) });
      const labels = new Map([...entries].map(([id, a]) => [id, accountLabel(a.name, a.source, a.plan)]));
      const unique = distinctLabels(labels);
      const items = [...entries].map(([value, a]) => ({
        value, label: a.name + unique.get(value)!.slice(labels.get(value)!.length),
        badge: a.source, detail: [a.source, a.plan].filter(Boolean).join(" · "), search: a.email ?? undefined,
      }));
      return [every, ...items.sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true }) || (a.badge ?? "").localeCompare(b.badge ?? ""))];
    }
    const names = namesOf(groups, by);
    if (by === "key") for (const k of keys.data?.consumers ?? []) names.has(k.name) || names.set(k.name, k.name);
    if (picked && !names.has(picked)) names.set(picked, nameOf({ [dims[by]]: picked }, by));
    const items = [...names].map(([value, label]) => ({ value, label }));
    if (by === "provider") items.sort((a, b) => a.label.localeCompare(b.label));
    return [every, ...items];
  };
  return [...others.filter((by) => named || by !== "account"), "provider" as const].map((by) => {
    const label = byWords[by];
    const props = { label, value: view.filters[by] ?? "", options: choices(by), onChange: (value: string) => change({ [by]: value }) };
    return by === "account" ? (
      <div key={by} className="account-filter min-w-0"><SearchSelect {...props} /></div>
    ) : (
      <label key={by} className="block min-w-0"><Select {...props} /></label>
    );
  });
}

const units: Record<What, string> = { tokens: "tokens", requests: "requests", failed: "failed", refused: "refused" };

type ChartProps = { stats: UsageStats; table?: UsageStats; view: View; today: string; change: Change };

function Chart({ stats, table, view, today, change }: ChartProps) {
  const [at, setAt] = useState<number | null>(null);
  const times = useTimes();
  const now = useNow();
  const { totals, buckets = [] } = stats;
  const what = view.metric;
  const daily = stats.bucket === "day";
  const zoom = view.zoom.at(-1);
  const into = (to: Stretch | null) => to && change({ zoom: writeZoom([...view.zoom, to]) });
  /** the bars are of more than one day, so their names need it */
  const wide = !daily && new Set(buckets.map((b) => times.dayKey(b))).size > 1;
  const parts = partsOf(stats, table, view);
  const series = parts.map((one) => seriesOf(one.series, what));
  const all = seriesOf(stats.series, what);

  const bars: Bucket[] = buckets.map((bucket, i) => {
    const name = daily ? dayName(bucket) : wide ? barsName(stats, i, i, times) : barsName(stats, i, i, times).replace(/^.*, /, "");
    const day = daily && !zoom && hasHours(bucket, stats, times, now);
    const closer = daily && !zoom ? null : zoomInto(stats, i, i, times, now);
    return {
      key: bucket,
      label: `${name}, ${say(all[i] ?? 0, what)} ${units[what]}`,
      values: series.map((s) => s[i] ?? 0),
      ...(day ? { onOpen: () => change({ day: bucket }) } : closer && { onOpen: () => into(closer) }),
    };
  });
  const highest = Math.max(0, ...bars.map((b) => b.values.reduce((a, n) => a + n, 0)));
  const ticks = daily ? ticksOf(buckets.map((b) => dayName(b))) : wide ? ticksOf(buckets.map((b) => `${dayName(times.dayKey(b))} ${times.clock(b)}`), 3) : hourTicks(buckets.map((b) => times.clock(b)));
  const passed = daily ? buckets.length : buckets.filter((b) => Date.parse(b) <= now.getTime()).length;
  const clickable = bars.filter((b) => b.onOpen).length;
  const shown = at !== null && at < buckets.length ? at : null;
  const title = zoom ? stretchName(zoom, times) : view.day ? `${view.day === today ? "Today" : dayName(view.day)}, by hour` : view.days === 1 ? "Today, by hour" : `Last ${view.days} days, by day`;
  const pick = (to: What) => change({ show: to === "tokens" ? "" : to });

  return (
    <>
      <Metrics>
        <Metric name="Tokens" value={tokens(tokensOf(totals))} note={`plus ${tokens(totals.cache_read_tokens)} read from the cache`} on={what === "tokens"} onPick={() => pick("tokens")} />
        <Metric name="Requests" value={count(totals.requests)} note={`${count(totals.requests / Math.max(1, passed))} ${daily ? "a day" : stats.bucket === "hour" ? "an hour" : "a minute"}`} on={what === "requests"} onPick={() => pick("requests")} />
        <Metric name="Failed" value={count(totals.failed)} note={`${share(totals.failed, totals.requests)} of all requests`} on={what === "failed"} onPick={() => pick("failed")} />
        <Metric name="Refused" value={count(totals.refused)} note="no account could take them" tone={totals.refused ? "bad" : undefined} on={what === "refused"} onPick={() => pick("refused")} />
      </Metrics>
      <div className={cn("px-card pb-4", view.day || zoom ? "pt-3.5" : "pt-5")}>
        <StackedBars
          title={title}
          lead={
            zoom ? (
              <Button small icon="left" onClick={() => change({ zoom: writeZoom(view.zoom.slice(0, -1)) })}>
                Back
              </Button>
            ) : view.day && (
              <Button small icon="left" onClick={() => change({ day: "" })}>
                All days
              </Button>
            )
          }
          buckets={bars}
          ticks={ticks}
          format={what === "tokens" ? tokens : count}
          top={what === "tokens" ? niceTop(highest) : countTop(highest)}
          colors={parts.map((one) => one.color)}
          onPoint={setAt}
          onRange={(a, b) => into(zoomInto(stats, a, b, times, now))}
          rangeName={(a, b) => barsName(stats, a, b, times)}
        />
        <div className="sm sec mt-3 flex flex-wrap gap-x-[18px] gap-y-1.5">
          {parts.map((one, i) => (
            <span key={one.id} className="st min-w-0">
              <Dot color={one.color} />
              <span className="truncate">{one.name}</span> <span className="num text-[12px]">{say(shown === null ? valueOf(one, what) : (series[i]![shown] ?? 0), what)}</span>
            </span>
          ))}
          <span className="hm grow" />
          <span className="dim hm">Drag over the bars to zoom in.</span>
          {daily && !zoom && clickable > 1 && <span className="dim mo">Tap one of the last {clickable} days to see its hours.</span>}
        </div>
        {!stats.recording && <p className="sm warn mt-2">The gateway does not count usage right now, because the access rules are not running.</p>}
        {stats.unreadable.length > 0 && <p className="sm warn mt-2">{plural(stats.unreadable.length, "day")} could not be read from the disk, so these numbers are too low.</p>}
      </div>
    </>
  );
}

type Part = UsageTotals & { id: string; name: string; color: string; series?: UsageGroup["series"] };

/** The largest groups with a colour each, and the rest as the gateway adds it up */
function partsOf(stats: UsageStats, table: UsageStats | undefined, { by }: View): Part[] {
  const groups = orderRows(stats.groups.filter(isUsed), by);
  const names = namesOf(table?.groups ?? stats.groups, by);
  const parts: Part[] = groups.map((g, i) => {
    const id = idOf(g, by);
    return { ...g, id, name: names.get(id) ?? nameOf(g, by), color: id === notRecorded ? oldColor : colors[i]! };
  });
  if (!stats.rest || !isUsed(stats.rest)) return parts;
  const only = stats.rest.groups === 1 ? table?.groups.find((g) => !stats.groups.some((one) => idOf(one, by) === idOf(g, by))) : undefined;
  const name = only ? (names.get(idOf(only, by)) ?? "Other") : `${count(stats.rest.groups)} others`;
  return [...parts, { ...stats.rest, id: "rest of all", name, color: restColor }];
}

function hourTicks(names: string[]) {
  if (names.length < 20) return ticksOf(names);
  return [0, 6, 12, 18, names.length - 1].map((i) => names[i]!);
}

function Dot({ color }: { color: string }) {
  return <span className="size-2.5 shrink-0 rounded-[2px]" style={{ background: color }} aria-hidden="true" />;
}

const price = (row: UsageTotals) => (unpriced(row) || !row.requests ? "-" : money(row.cost_usd ?? 0));

/** Since when the gateway notes which app a request comes from. /usage/apps says it */
function RecordedSince({ some }: { some: boolean }) {
  const times = useTimes();
  const today = times.dayKey();
  const { data } = useQuery({
    queryKey: ["usage", "apps", "since"],
    queryFn: ({ signal }) => api.get<{ recorded_since?: string }>("/usage/apps", { query: { from: today, to: today }, signal }),
    enabled: times.ready,
    staleTime: 3600_000,
  });
  if (data?.recorded_since) return ` The gateway notes apps since ${times.longDate(data.recorded_since)}.${some ? " Days before that show as not recorded." : ""}`;
  return some ? " Days from before the gateway noted apps show as not recorded." : null;
}

function Rows({ stats, chart, view, change }: { stats: UsageStats; chart?: UsageStats; view: View; change: Change }) {
  const { by } = view;
  const names = namesOf(stats.groups, by);
  const tint = new Map(chart ? partsOf(chart, stats, view).map((one) => [one.id, one.color]) : []);
  const rows = orderRows(stats.groups.filter(isUsed), by);
  if (stats.rest && isUsed(stats.rest)) rows.push({ ...stats.rest, [dims[by]]: "(other)" });
  if (!rows.length) return <p className="sec px-card pb-5">Nothing in this period.</p>;

  const number = (id: string, head: string, cell: (g: UsageGroup) => string, sort: (g: UsageGroup) => number, wide = true): Column<UsageGroup> => ({ id, head, cell, sort, right: true, wide, className: "whitespace-nowrap" });
  const columns: Column<UsageGroup>[] = [
    {
      id: "name",
      head: byWords[by],
      width: 21,
      sort: (g) => names.get(idOf(g, by)) ?? nameOf(g, by),
      cell: (g) => {
        const id = idOf(g, by);
        const name = names.get(id) ?? nameOf(g, by);
        const inside = (
          <>
            <Dot color={tint.get(id) ?? restColor} />
            <span className="[overflow-wrap:anywhere]">{name}</span>
          </>
        );
        return (
          <>
            {id === "(other)" ? (
              <span className="st whitespace-normal">{inside}</span>
            ) : (
              <TextButton className="st max-w-full whitespace-normal text-left" onClick={() => change({ [by]: id, by: next[by] })}>
                {inside}
              </TextButton>
            )}
            <span className="mo sm dim pl-[17px] whitespace-nowrap">{plural(g.requests, "request")}</span>
          </>
        );
      },
    },
    number("tokens", "Tokens", (g) => tokens(tokensOf(g)), tokensOf, false),
    number("sent", "Sent", (g) => tokens(g.input_tokens), (g) => g.input_tokens),
    number("written", "Written", (g) => tokens(g.output_tokens), (g) => g.output_tokens),
    number("saved", "Saved to cache", (g) => tokens(g.cache_write_tokens), (g) => g.cache_write_tokens),
    number("reads", "Cache reads", (g) => tokens(g.cache_read_tokens), (g) => g.cache_read_tokens),
    number("requests", "Requests", (g) => count(g.requests), (g) => g.requests),
    number("failed", "Failed", (g) => count(g.failed), (g) => g.failed),
    number("refused", "Refused", (g) => count(g.refused), (g) => g.refused),
    number("first", "First token", (g) => (g.avg_ttft_ms == null ? "-" : ms(g.avg_ttft_ms)), (g) => g.avg_ttft_ms ?? -1),
    number("price", "List price", price, (g) => g.cost_usd == null || unpriced(g) ? -1 : Number(g.cost_usd)),
  ];
  const { totals } = stats;
  return (
    <>
      <Table className="ut" label={`Usage by ${byWords[by].toLowerCase()}`} tall rows={rows} rowKey={(g) => idOf(g, by)} columns={columns} foot={{ name: "Total", row: totals }} />
      <p className="sm sec border-t border-border px-card py-3">
        Tokens are text sent, written and saved to the cache. That is also what a limit counts. Cache reads stand apart. List prices of the makers, not your bill.
        {!!totals.unpriced_requests && ` ${plural(totals.unpriced_requests, "request has", "requests have")} no known price.`}
      </p>
      {by === "app" && (
        <p className="sm sec -mt-1 px-card pb-3.5">
          An app tells the gateway its own name. Take this as information, not as protection.
          <RecordedSince some={rows.some((g) => g.app === notRecorded)} />
        </p>
      )}
    </>
  );
}
