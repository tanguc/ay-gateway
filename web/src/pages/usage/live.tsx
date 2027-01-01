import { useState } from "react";
import { useKeys } from "@/api/keys";
import { useCan, useReadsNames } from "@/api/session";
import { type Live, type LiveUsage, useLive } from "@/api/live";
import { tokensOf, type UsageTotals } from "@/api/usage";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Segmented } from "@/components/ui/choice";
import { Note } from "@/components/ui/note";
import { SkeletonRows } from "@/components/ui/skeleton";
import { useSlow } from "@/components/ui/states";
import { type Column, Table } from "@/components/ui/table";
import { cn } from "@/lib/cn";
import { count, money, plural, tokens, useTimes } from "@/lib/format";
import { byWords, type Change, type Chart, clockSeconds, type LiveBy, type LiveRow, liveRows, liveSplits, saysLive, unpriced } from "./logic";
import { PeriodPick } from "./period";
import { Watch } from "./watch";

export function LiveView({ chart, change }: { chart: Chart; change: Change }) {
  // another number starts a new line to the gateway
  const [line, setLine] = useState(0);
  return <Stream key={line} chart={chart} change={change} onRetry={() => setLine(line + 1)} />;
}

type StreamProps = { chart: Chart; change: Change; onRetry: () => void };

function Stream(props: StreamProps) {
  const live = useLive(true, true);
  return (
    <>
      <div className="flt">
        <PeriodPick value="live" live change={props.change} />
        {live.requests && live.state !== "stopped" && (
          <Segmented
            label="Chart"
            value={props.chart}
            items={[
              { value: "lanes", label: "Lanes" },
              { value: "flow", label: "Flow" },
            ]}
            onChange={(to) => props.change({ chart: to === "lanes" ? "" : to })}
          />
        )}
      </div>
      <Shown {...props} live={live} />
    </>
  );
}

function Shown({ live, chart, onRetry }: StreamProps & { live: Live }) {
  const { state, usage, requests, reason } = live;
  const times = useTimes();
  const slow = useSlow(state === "connecting");

  if (state === "stopped") {
    return (
      <Note onPage role="status" tone="out" title="Live view stopped" className="items-center">
        {reason === "not_found" ? "This gateway has no live view." : "You may not see usage any more. Ask an owner if you still need it."}
      </Note>
    );
  }
  if (!usage) {
    if (reason === "too_many_streams") {
      return (
        <Note onPage role="status" tone="out" title="Too many people are watching" action={<Button onClick={onRetry}>Try again</Button>}>
          The live view is full. Choose Today, or try again in a moment.
        </Note>
      );
    }
    if (state === "again") {
      return (
        <Note onPage role="status" tone="soon" title="No connection, trying again">
          The first numbers come as soon as the gateway answers.
        </Note>
      );
    }
    return slow ? (
      <Card label="Live">
        <p className="vh" role="status">
          Connecting
        </p>
        <SkeletonRows />
      </Card>
    ) : null;
  }

  const lost = state === "again";
  const at = clockSeconds(requests ? new Date(live.heard).toISOString() : usage.at, times.zone);
  const [title, text] = lost ? ["Connection lost, connecting again", `These are the last numbers, from ${at}.`] : saysLive(usage, requests, times);
  return (
    <>
      {/* only the change of state is read aloud, not each number */}
      <Note onPage role="status" tone={lost ? "soon" : "ok"} className="items-center" title={title}>
        {text}
      </Note>
      <div className={cn("flex min-w-0 flex-col gap-5", lost && (requests ? "lv-lost" : "opacity-80"))}>
        {requests && <Watch live={live} usage={usage} requests={requests} chart={chart} lost={lost ? at : undefined} />}
        <div className="two gap-5!">
          <Numbers title="Last 5 minutes" row={usage.totals.recent} none="No requests in the last 5 minutes." />
          <Numbers title="Today so far" row={usage.totals.today} none="No requests today." />
        </div>
        <Split usage={usage} />
      </div>
    </>
  );
}

const price = (row: UsageTotals) => (unpriced(row) ? "-" : money(row.cost_usd ?? 0));

function Numbers({ title, row, none }: { title: string; row: UsageTotals; none: string }) {
  const facts: [string, string][] = [
    ["Requests", count(row.requests)],
    ["Failed", count(row.failed)],
    ["Refused", count(row.refused)],
    ["Sent", tokens(row.input_tokens)],
    ["Written", tokens(row.output_tokens)],
    ["Saved to cache", tokens(row.cache_write_tokens)],
    ["Cache reads", tokens(row.cache_read_tokens)],
    ["List price", price(row)],
  ];
  return (
    <Card pad title={title}>
      <dl className="lg">
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt className="sm dim">{name}</dt>
            <dd className="num b text-[17px]/6">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="sm sec mt-3">
        {!row.requests ? none : row.unpriced_requests ? `${plural(row.unpriced_requests, "request has", "requests have")} no known price.` : "Every request has a known price."}
      </p>
    </Card>
  );
}

const most = 50;

function Split({ usage }: { usage: LiveUsage }) {
  const named = useReadsNames();
  const [picked, setBy] = useState<LiveBy>("account");
  const by = picked === "account" && !named ? "model" : picked;
  // the list of keys says what a key without a name is called
  useKeys(useCan()("keys") && by === "key");
  const [all, setAll] = useState(false);
  const rows = liveRows(usage, by);
  const refused = by === "key" && rows.some((r) => r.today.refused > 0);
  const number = (id: string, head: string, sort: (r: LiveRow) => number, cell: (r: LiveRow) => string, wide = true): Column<LiveRow> => ({ id, head, sort, cell, right: true, wide });
  const columns: Column<LiveRow>[] = [
    {
      id: "name",
      head: byWords[by],
      width: 26,
      sort: (r) => r.name,
      className: "b [overflow-wrap:anywhere]",
      cell: (r) => (
        <>
          {r.name}
          {refused && r.today.refused > 0 && <span className="mo sm bad font-normal">{count(r.today.refused)} refused today</span>}
        </>
      ),
    },
    number("r5", "Requests, 5 min", (r) => r.recent.requests, (r) => count(r.recent.requests), false),
    number("t5", "Tokens, 5 min", (r) => tokensOf(r.recent), (r) => tokens(tokensOf(r.recent)), false),
    number("r", "Requests today", (r) => r.today.requests, (r) => count(r.today.requests)),
    ...(refused ? [number("x", "Refused today", (r) => r.today.refused, (r) => count(r.today.refused))] : []),
    number("t", "Tokens today", (r) => tokensOf(r.today), (r) => tokens(tokensOf(r.today))),
    number("c", "Cache reads today", (r) => r.today.cache_read_tokens, (r) => tokens(r.today.cache_read_tokens)),
    number("p", "List price today", (r) => r.today.requests && !unpriced(r.today) ? Number(r.today.cost_usd ?? 0) : -1, (r) => (r.today.requests ? price(r.today) : "-")),
  ];
  return (
    <Card
      className="ug"
      title="Last 5 minutes and today"
      action={
        <Segmented label="Split by" value={by} items={liveSplits(named).map((value) => ({ value, label: byWords[value] }))} onChange={setBy} />
      }
    >
      {rows.length ? (
        <Table className="lv" label="Last 5 minutes and today" tall rows={rows} most={all ? undefined : most} rowKey={(r) => r.id} columns={columns} />
      ) : (
        <p className="sec px-card pb-5">No requests today.</p>
      )}
      {rows.length > most && !all && (
        <div className="px-card pt-3 pb-1">
          <Button small onClick={() => setAll(true)}>
            Show all {count(rows.length)}
          </Button>
        </div>
      )}
      <p className="sm sec border-t border-border px-card py-3">
        {by === "key" ? "A refused request counts for its key." : "Refused requests belong to no account or model, choose Key to see whose they are."} List prices of the makers, not your bill.
      </p>
    </Card>
  );
}
