import { useState } from "react";
import { isCode } from "@/api/errors";
import { useReadsNames } from "@/api/session";
import { tokensOf, type UsageGroup, type UsageStats, useStats } from "@/api/usage";
import { Button } from "@/components/ui/button";
import { Card, Fact, Facts } from "@/components/ui/card";
import { seriesColors, StackedBars } from "@/components/ui/charts";
import { Segmented } from "@/components/ui/choice";
import { Skeleton } from "@/components/ui/skeleton";
import { Loaded, State } from "@/components/ui/states";
import { type Column, Table } from "@/components/ui/table";
import { addDays, count, dayName, money, ms, plural, tokens, useNow, useTimes } from "@/lib/format";
import { idOf, isUsed, nameOf, namesOf, ticksOf } from "@/pages/usage/logic";
import { barsName, type Stretch, stretchName, zoomInto } from "@/pages/usage/zoom";
import type { Row } from "./logic";
import { layers, lineOf } from "./used-logic";

type Span = "24h" | "7d" | "30d";
type Split = "model" | "account";

/** Tokens of one key over time, by model or account. Dragging over the bars zooms in */
export function Used({ row }: { row: Row }) {
  const now = useNow();
  const times = useTimes();
  const named = useReadsNames();
  const [span, setSpan] = useState<Span>("30d");
  const [split, setSplit] = useState<Split>("model");
  /** each zoom on top of the one before */
  const [zooms, setZooms] = useState<Stretch[]>([]);
  const zoom = zooms.at(-1);
  // a model keeps its colour from one stretch to the next
  const [tints] = useState({ model: new Map<string, number>(), account: new Map<string, number>() });
  const today = times.dayKey(now);
  const hour = Math.floor(now.getTime() / 3600_000) * 3600_000;
  const iso = (at: number) => new Date(at).toISOString().replace(".000Z", "Z");
  const when: Stretch =
    zoom ?? (span === "24h" ? { from: iso(hour - 23 * 3600_000), to: iso(hour + 3600_000), bucket: "hour" } : { from: addDays(today || "2026-01-01", span === "7d" ? -6 : -29), to: today, bucket: "day" });
  const by = named ? split : "model";
  // no key uses that many models, so the list is whole
  const query = useStats({ group_by: by, consumer: row.id, top: 40, ...when }, { enabled: times.ready, ...(!zoom && { every: 60_000 }) });
  const back = () => setZooms((all) => all.slice(0, -1));
  const pick = (
    <Segmented
      label="Time"
      value={span}
      onChange={(value) => {
        setSpan(value);
        setZooms([]);
      }}
      items={[
        { value: "24h", label: "24 hours" },
        { value: "7d", label: "7 days" },
        { value: "30d", label: "30 days" },
      ]}
    />
  );
  return (
    <Card title={query.data ? `${tokens(tokensOf(query.data.totals))} tokens` : "Tokens"} label="Usage of this key" action={pick} className="[&>.ch]:flex-wrap">
      {isCode(query.error, "minutes_gone") || isCode(query.error, "hours_gone") ? (
        <State icon="clock" title="This is too long ago for such small steps" action={<Button onClick={back}>Back</Button>}>
          The gateway keeps minutes for 3 hours and hours for 8 days.
        </State>
      ) : (
        <Loaded what="The usage" query={query} loading={<div className="px-card pb-5"><Skeleton height={230} /></div>}>
          {(stats) => (
            <Chart
              // another stretch starts without a bar that is pointed at
              key={`${when.from} ${when.to} ${when.bucket}`}
              stats={stats}
              by={by}
              tints={tints[by]}
              zoom={zoom}
              onBack={back}
              onZoom={(to) => setZooms((all) => [...all, to])}
              onSplit={named ? setSplit : undefined}
            />
          )}
        </Loaded>
      )}
    </Card>
  );
}

type ChartProps = { stats: UsageStats; by: Split; tints: Map<string, number>; zoom?: Stretch; onBack: () => void; onZoom: (to: Stretch) => void; onSplit?: (by: Split) => void };

function Chart({ stats, by, tints, zoom, onBack, onZoom, onSplit }: ChartProps) {
  const [at, setAt] = useState<number | null>(null);
  const times = useTimes();
  const now = useNow();
  const { totals, buckets = [] } = stats;
  const groups = stats.groups.filter(isUsed);
  const series = layers({ ...stats, groups });
  const names = namesOf(groups, by);
  const nameAt = (i: number) => barsName(stats, i, i, times);
  const into = (a: number, b: number) => zoomInto(stats, a, b, times, now);
  const lead = zoom && (
    <Button small icon="left" onClick={onBack}>
      Back
    </Button>
  );
  const day = stats.bucket === "day" ? null : new Set(buckets.map((b) => times.dayKey(b))).size > 1;
  const ticks = ticksOf(buckets.map((b) => (day === null ? dayName(b) : day ? `${dayName(times.dayKey(b))} ${times.clock(b)}` : times.clock(b))), day ? 3 : 5);
  for (const g of groups) if (!tints.has(idOf(g, by))) tints.set(idOf(g, by), tints.size);
  const color = (g: UsageGroup) => seriesColors[Math.min(tints.get(idOf(g, by))!, 4)]!;
  const columns: Column<UsageGroup>[] = [
    {
      id: "name",
      head: by === "model" ? "Model" : "Account",
      sort: (g) => names.get(idOf(g, by)) ?? nameOf(g, by),
      cell: (g) => (
        <span className="st whitespace-normal">
          <span className="size-2.5 shrink-0 rounded-[2px]" style={{ background: color(g) }} aria-hidden="true" />
          <span className="[overflow-wrap:anywhere]">{names.get(idOf(g, by)) ?? nameOf(g, by)}</span>
        </span>
      ),
    },
    { id: "requests", head: "Requests", right: true, sort: (g) => lineOf(g, at).requests, cell: (g) => count(lineOf(g, at).requests) },
    { id: "tokens", head: "Tokens", right: true, sort: (g) => lineOf(g, at).tokens, cell: (g) => tokens(lineOf(g, at).tokens) },
    { id: "cost", head: "List price", right: true, wide: true, sort: (g) => lineOf(g, at).cost ?? -1, cell: (g) => (lineOf(g, at).cost === undefined ? "-" : money(lineOf(g, at).cost)) },
  ];
  if (!totals.requests && !totals.refused)
    return (
      <div className="flex flex-wrap items-center gap-2.5 px-card pt-2 pb-6">
        {lead}
        <p className="sec">No request with this key in this time.</p>
      </div>
    );
  return (
    <>
      <div className="px-card pb-4">
        <StackedBars
          title={zoom ? stretchName(zoom, times) : <span className="sec font-normal"><span className="hm">Drag over the bars to zoom in</span><span className="mo">Tap a bar to zoom in</span></span>}
          lead={lead}
          height={150}
          format={tokens}
          ticks={ticks}
          colors={[...groups.slice(0, 4).map(color), seriesColors[4]!]}
          onPoint={setAt}
          onRange={(a, b) => {
            const to = into(a, b);
            if (to) onZoom(to);
          }}
          rangeName={(a, b) => barsName(stats, a, b, times)}
          buckets={buckets.map((key, i) => {
            const to = into(i, i);
            const sum = series.reduce((all, one) => all + (one[i] ?? 0), 0);
            return { key, label: `${nameAt(i)}: ${tokens(sum)} tokens`, values: series.map((one) => one[i] ?? 0), ...(to && { onOpen: () => onZoom(to) }) };
          })}
        />
      </div>
      {onSplit && (
        <div className="flex justify-end px-card pb-1">
          <Segmented
            label="Split by"
            value={by}
            onChange={onSplit}
            items={[
              { value: "model", label: "Model" },
              { value: "account", label: "Account" },
            ]}
          />
        </div>
      )}
      <Table label={by === "model" ? "Models of this key" : "Accounts of this key"} rows={groups} rowKey={(g) => idOf(g, by)} columns={columns} />
      <div className="border-t border-border px-card py-3.5">
        <Facts className="[&>div]:flex-[1_1_84px]">
          <Fact name="Cache reads"><span className="num">{tokens(totals.cache_read_tokens)}</span></Fact>
          <Fact name="Requests"><span className="num">{count(totals.requests)}</span></Fact>
          <Fact name="Failed"><span className="num">{count(totals.failed)}</span></Fact>
          <Fact name="Refused"><span className="num">{count(totals.refused)}</span></Fact>
          <Fact name="First token after"><span className="num">{totals.avg_ttft_ms == null ? "-" : ms(totals.avg_ttft_ms)}</span></Fact>
          <Fact name="List price"><span className="num">{money(totals.cost_usd)}</span></Fact>
        </Facts>
        <p className="sm dim mt-3">
          List price of the makers, not your bill.
          {!!totals.unpriced_requests && ` ${plural(totals.unpriced_requests, "request has", "requests have")} no known price and ${totals.unpriced_requests === 1 ? "is" : "are"} not in it.`}
        </p>
      </div>
    </>
  );
}
