import { useState } from "react";
import { useNamesAccounts } from "@/api/session";
import { type LiveUsage, useLive } from "@/api/live";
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
import { type Change, clockSeconds, type LiveRow, liveRows, unpriced } from "./logic";
import { PeriodPick } from "./period";

export function LiveView({ change }: { change: Change }) {
  // another number starts a new line to the gateway
  const [line, setLine] = useState(0);
  return (
    <>
      <div className="flt">
        <PeriodPick value="live" live change={change} />
      </div>
      <Stream key={line} onRetry={() => setLine(line + 1)} />
    </>
  );
}

function Stream({ onRetry }: { onRetry: () => void }) {
  const { state, usage, reason } = useLive();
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
  const quiet = !lost && !usage.totals.recent.requests && !usage.totals.recent.refused;
  return (
    <>
      {/* only the change of state is read aloud, not each number */}
      <Note
        onPage
        role="status"
        tone={lost ? "soon" : "ok"}
        className="items-center"
        title={lost ? "Connection lost, connecting again" : quiet ? "Live, nothing runs right now" : "Live"}
      >
        {lost
          ? `These are the last numbers, from ${clockSeconds(usage.at, times.zone)}.`
          : quiet
            ? "The last 5 minutes are empty. Numbers come back with the next request."
            : "Numbers change right after a request ends."}
      </Note>
      <div className={cn("flex min-w-0 flex-col gap-5", lost && "opacity-80")}>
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
  const named = useNamesAccounts();
  const [picked, setBy] = useState<"account" | "model">("account");
  const by = named ? picked : "model";
  const [all, setAll] = useState(false);
  const rows = liveRows(usage, by);
  const number = (id: string, head: string, cell: (r: LiveRow) => string, wide = true): Column<LiveRow> => ({ id, head, cell, right: true, wide });
  const columns: Column<LiveRow>[] = [
    { id: "name", head: by === "account" ? "Account" : "Model", width: 26, className: "b [overflow-wrap:anywhere]", cell: (r) => r.name },
    number("r5", "Requests, 5 min", (r) => count(r.recent.requests), false),
    number("t5", "Tokens, 5 min", (r) => tokens(tokensOf(r.recent)), false),
    number("r", "Requests today", (r) => count(r.today.requests)),
    number("t", "Tokens today", (r) => tokens(tokensOf(r.today))),
    number("c", "Cache reads today", (r) => tokens(r.today.cache_read_tokens)),
    number("p", "List price today", (r) => price(r.today)),
  ];
  return (
    <Card
      className="ug"
      title="Last 5 minutes and today"
      action={
        named && (
          <Segmented
            label="Split by"
            value={by}
            items={[
              { value: "account", label: "Account" },
              { value: "model", label: "Model" },
            ]}
            onChange={setBy}
          />
        )
      }
    >
      {rows.length ? (
        <Table className="lv" label="Last 5 minutes and today" tall rows={all ? rows : rows.slice(0, most)} rowKey={(r) => r.id} columns={columns} />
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
        Refused requests belong to no account or model. The live view has no split by key, choose Today for that. List prices of the makers, not your bill.
      </p>
    </Card>
  );
}
