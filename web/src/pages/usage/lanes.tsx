import { type CSSProperties, type KeyboardEvent, memo, type MouseEvent, type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { keepsMost, type LiveRequest } from "@/api/live";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Segmented } from "@/components/ui/choice";
import { type Column, Table } from "@/components/ui/table";
import { cn } from "@/lib/cn";
import { count, plural, tokens, useTimes } from "@/lib/format";
import { list } from "@/lib/words";
import { byWords } from "./logic";
import { ended, laneName, laneOf, minute, pitchOf, placeRows, type RowBy, runs, speed, type Sums, sumOf, sumsOf, tellRequest, took } from "./requests";
import { type Ink, type Inks, usePhone, type WatchProps } from "./watch";

const most = 50;

type Lane = { id: string; name: string; all: LiveRequest[]; run: number; sums: Sums };

/** A row for each key or app, a block for each request, as long as it took */
export function Lanes({ usage, requests, now, lost, names, inks }: WatchProps) {
  const [by, setBy] = useState<RowBy>("key");
  const [picked, setAt] = useState<string | null>(null);
  // what the arrow keys came to, for a screen reader. Not each second of it
  const [said, say] = useState("");
  const [all, setAll] = useState(false);
  const [table, setTable] = useState(false);
  const [origin] = useState(now);
  const phone = usePhone();
  const times = useTimes();
  const reads = useId();
  const { ref, width } = useWidth();
  const span = (phone ? 2 : 5) * minute;

  const rowsBy = useRef({ key: new Map<string, number>(), app: new Map<string, number>() });
  const rows = useMemo(() => (rowsBy.current[by] = placeRows(rowsBy.current[by], requests, by)), [requests, by]);

  const recent = new Map(usage.consumers?.map((c) => [c.consumer, c.recent]));
  const mine = new Map<string, LiveRequest[]>();
  for (const r of requests) {
    const id = laneOf(r, by);
    mine.has(id) ? mine.get(id)!.push(r) : mine.set(id, [r]);
  }
  const lanes: Lane[] = names[by].map((id) => {
    const own = mine.get(id) ?? [];
    const counted = by === "key" ? recent.get(id) : undefined;
    return { id, name: laneName(id, by), all: own, run: own.filter(runs).length, sums: counted ? sumsOf(counted) : sumOf(own, now) };
  });
  const busy = lanes.filter((lane) => lane.all.length);
  const shown = all ? busy : busy.slice(0, most);
  const quiet = lanes.filter((lane) => !lane.all.length);

  const running = requests.filter(runs);
  const five = sumsOf(usage.totals.recent);
  const bad = five.failed + five.refused;
  const last = speed(requests, now, requests.length < keepsMost);
  const seen = (r: LiveRequest) => r.end > now - span;
  const at = requests.find((r) => r.id === picked && seen(r));

  const go = (e: KeyboardEvent) => {
    if (e.key === "Escape") return setAt(null);
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1], Home: [-Infinity, 0], End: [Infinity, 0] }[e.key];
    if (!step) return;
    e.preventDefault();
    const order = shown.map((lane) => lane.all.filter(seen).sort((a, b) => a.start - b.start)).filter((lane) => lane.length);
    if (!order.length) return;
    const within = (n: number, of: unknown[]) => Math.max(0, Math.min(of.length - 1, n));
    const row = at ? order.findIndex((lane) => lane.includes(at)) : -1;
    let next: LiveRequest;
    if (row < 0) next = order[0]!.at(-1)!;
    else if (step[1]) next = order[within(row + step[1], order)]!.reduce((a, b) => (Math.abs(b.start - at!.start) < Math.abs(a.start - at!.start) ? b : a));
    else next = order[row]![within(order[row]!.indexOf(at!) + step[0]!, order[row]!)]!;
    setAt(next.id);
    say(tellRequest(next, now, times));
  };

  const ticks = phone ? [90, 60, 30] : [240, 180, 120, 60];
  const place = { now, span, origin, phone, px: width / span, inks };
  return (
    <Card className="ug" label="Requests, by key or app">
      <dl className="lv-sum">
        <Big name="Run now" value={count(running.length)} tone={running.length ? "low" : undefined} note={running.length ? `by ${plural(new Set(running.map((r) => r.consumer)).size, "key")}` : "Nothing at work"} />
        <Big name="Tokens, last minute" value={tokens(last.last)} note={last.words} />
        <Big name="Requests, 5 minutes" value={count(five.requests)} note={`${tokens(five.tokens)} tokens`} />
        <Big name="Failed or refused" value={count(bad)} tone={bad ? "bad" : undefined} note="In 5 minutes" />
      </dl>
      <div className="ch">
        <h2>Last {phone ? 2 : 5} minutes, one block is one request</h2>
        <Segmented
          label="A row for each"
          value={by}
          items={(["key", "app"] as const).map((value) => ({ value, label: byWords[value] }))}
          onChange={(to) => {
            setBy(to);
            setAt(null);
          }}
        />
      </div>
      <div className="px-card pb-2.5">
        <p className={cn("lv-read", at ? "b" : "sec")} id={reads}>
          {at
            ? tellRequest(at, now, times)
            : busy.length
              ? `As long as it took. Blocks above each other ran at the same time. ${phone ? "Tap one." : "Point at one, or use the arrow keys."}`
              : "No request in this time. The next one starts at the right edge."}
        </p>
        <p className="vh" aria-live="polite">
          {said}
        </p>
        <Legend inks={inks} />
      </div>
      <div className="lv-lane num pt-0! pb-2! text-[11px]/4 text-muted-foreground" aria-hidden="true">
        <span className="hm" />
        <span className="relative h-4" ref={ref}>
          {ticks.map((s) => (
            <span key={s} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${100 - ((s * 1000) / span) * 100}%` }}>
              {s % 60 ? `${s} s` : `${s / 60} min`}
            </span>
          ))}
          <span className="b absolute right-0 text-foreground">{lost ?? "Now"}</span>
        </span>
        <span className="hm" />
      </div>
      {shown.length > 0 && (
        <div
          className="lv-all"
          role="group"
          tabIndex={0}
          aria-label={`Requests by ${by}. Left and right: requests, up and down: rows`}
          aria-describedby={reads}
          onKeyDown={go}
          onBlur={() => setAt(null)}
          onClick={(e) => setAt(nearest(e))}
          onPointerOver={(e) => e.pointerType === "mouse" && setAt((e.target as Element).closest<HTMLElement>("[data-r]")?.dataset.r ?? null)}
          onPointerLeave={(e) => e.pointerType === "mouse" && setAt(null)}
        >
          {shown.map((lane) => (
            <Row key={`${by} ${lane.id}`} lane={lane} rows={rows} at={at && laneOf(at, by) === lane.id ? at : undefined} {...place} />
          ))}
        </div>
      )}
      {busy.length > most && !all && (
        <div className="border-t border-border px-card py-3">
          <Button small onClick={() => setAll(true)}>
            Show all {count(busy.length)}
          </Button>
        </div>
      )}
      <p className="sm sec border-t border-border px-card py-3 [overflow-wrap:anywhere]">
        {quiet.length > 0 && `Quiet: ${list(quiet.map((lane) => lane.name), 10)}. `}
        The number at the right is tokens in 5 minutes, without cache reads.
        {requests.length >= keepsMost && ` Only the newest ${count(keepsMost)} requests are drawn.`}
      </p>
      <Numbers by={by} lanes={all ? lanes : lanes.slice(0, most)} now={now} open={table} onOpen={() => setTable(!table)} />
    </Card>
  );
}

function Big({ name, value, note, tone }: { name: string; value: string; note: string; tone?: "low" | "bad" }) {
  return (
    <div>
      <dt className="sec">{name}</dt>
      <dd className={cn("v", tone)}>{value}</dd>
      <dd className="sm dim">{note}</dd>
    </div>
  );
}

const inkStyle = ({ color, index }: Ink): CSSProperties => ({ background: color, borderColor: color, ...(index === 4 && { color: "var(--foreground)" }) });

function Legend({ inks }: { inks: Inks }) {
  const other = inks.of();
  return (
    <div className="sm sec flex flex-wrap gap-x-4 gap-y-1.5">
      {[...inks.models, { name: "Other models", ink: other }].map(({ name, ink }) => (
        <span key={name} className="st min-w-0">
          <i className="lv-box" style={inkStyle(ink)} aria-hidden="true">
            {ink.letter}
          </i>
          <span className="truncate">{name}</span>
        </span>
      ))}
      <span className="st">
        <i className="lv-box run" aria-hidden="true" />
        Runs now
      </span>
      <span className="st">
        <i className="lv-box no" aria-hidden="true">
          ×
        </i>
        Failed or refused
      </span>
    </div>
  );
}

type Place = {
  now: number;
  /** ms from the left edge to the right one, and how many px one of them is */
  span: number;
  px: number;
  origin: number;
  phone: boolean;
  inks: Inks;
};

function Row({ lane, rows, at, ...place }: Place & { lane: Lane; rows: Map<string, number>; at?: LiveRequest }) {
  const { now, span, origin, px, inks } = place;
  const seen = lane.all.filter((r) => r.end > now - span);
  const high = Math.max(1, ...seen.map((r) => rows.get(r.id)! + 1));
  const pitch = pitchOf(high);
  const { failed, refused } = lane.sums;
  const done = seen.filter((r) => !runs(r));
  return (
    <div className="lv-lane">
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <span className="b">{lane.name}</span>
        {failed + refused > 0 && <span className="sm bad block">{[failed && `${count(failed)} failed`, refused && `${count(refused)} refused`].filter(Boolean).join(", ")}</span>}
      </span>
      <div className="lv-trk" style={{ height: high * pitch - 2 }} aria-hidden="true">
        {/* what ended lies on a strip that moves by itself, so a second draws one element for each lane */}
        <div className="lv-film" style={{ transform: `translateX(${-((now - origin) / span) * 100}%)` }}>
          <Blocks list={done} rows={rows} pitch={pitch} span={span} origin={origin} px={px} inks={inks} />
          {at && !runs(at) && <i className="lv-bx lv-on" style={boxOf(at, rows.get(at.id)!, pitch, span, origin)} />}
        </div>
        {seen.filter(runs).map((r) => {
          const ink = inks.of(r.model);
          const long = Math.min(span, Math.max(0, now - r.start));
          return (
            <i key={r.id} data-r={r.id} className={cn("lv-bx run", at === r && "lv-on")} style={{ top: rows.get(r.id)! * pitch, height: pitch - 2, width: `${(long / span) * 100}%`, borderColor: `${ink.color} var(--primary) ${ink.color} ${ink.color}` }}>
              {pitch === 16 && long * px > 18 && ink.letter}
            </i>
          );
        })}
      </div>
      <span className="text-right">
        <span className={cn("b", lane.run ? "low" : "dim")}>{lane.run ? `${count(lane.run)} now` : "Idle"}</span>
        <br className="hm" />
        <span className="num dim"> {tokens(lane.sums.tokens)}</span>
      </span>
    </div>
  );
}

type BlocksProps = Pick<Place, "span" | "origin" | "px" | "inks"> & { list: LiveRequest[]; rows: Map<string, number>; pitch: number };

/** From the right edge at the moment `origin` */
function boxOf(r: LiveRequest, row: number, pitch: number, span: number, origin: number): CSSProperties {
  const at = (n: number) => 100 + ((n - origin) / span) * 100;
  const same = { top: row * pitch, height: pitch - 2 };
  if (r.state === "refused") return { ...same, left: `calc(${at(r.end)}% - 13px)`, width: 13 };
  return { ...same, left: `${at(r.start)}%`, width: `${((r.end - r.start) / span) * 100}%` };
}

const Blocks = memo(
  function Blocks({ list, rows, pitch, span, origin, px, inks }: BlocksProps) {
    return list.map((r) => {
      const wide = (r.end - r.start) * px;
      const bad = r.state !== "ok";
      const ink = inks.of(r.model);
      return (
        <i key={r.id} data-r={r.id} className={bad ? "lv-bx no" : "lv-bx"} style={{ ...boxOf(r, rows.get(r.id)!, pitch, span, origin), ...(!bad && inkStyle(ink)) }}>
          {pitch === 16 && (bad ? (r.state === "refused" || wide > 11) && "×" : wide > 13 && ink.letter)}
        </i>
      );
    });
  },
  // the row of a request never changes, so rows need no look
  (a, b) => a.pitch === b.pitch && a.span === b.span && a.px === b.px && a.inks === b.inks && a.list.length === b.list.length && a.list.every((r, i) => r === b.list[i]),
);

/** The block below the finger, or the closest one in the same lane: most are thinner than a finger */
function nearest(e: MouseEvent): string | null {
  const target = e.target as Element;
  const hit = target.closest<HTMLElement>("[data-r]");
  if (hit) return hit.dataset.r!;
  let best: string | null = null;
  let least = 20;
  for (const one of target.closest(".lv-lane")?.querySelectorAll<HTMLElement>("[data-r]") ?? []) {
    const box = one.getBoundingClientRect();
    const away = Math.hypot(Math.max(box.left - e.clientX, 0, e.clientX - box.right), Math.max(box.top - e.clientY, 0, e.clientY - box.bottom));
    if (away < least) [best, least] = [one.dataset.r!, away];
  }
  return best;
}

/** How wide the track is, to know which block has room for a letter */
function useWidth() {
  const ref = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const watch = new ResizeObserver(([one]) => setWidth(Math.round(one!.contentRect.width)));
    watch.observe(ref.current!);
    return () => watch.disconnect();
  }, []);
  return { ref, width };
}

function Numbers({ by, lanes, now, open, onOpen }: { by: RowBy; lanes: Lane[]; now: number; open: boolean; onOpen: () => void }) {
  const number = (id: string, head: string, sort: (one: Lane) => number, cell: (one: Lane) => string, wide = true): Column<Lane> => ({ id, head, sort, cell, right: true, wide });
  const longest = (one: Lane) => Math.max(...ended(one.all, now).map((r) => (r.state === "refused" ? 0 : r.end - r.start)));
  const columns: Column<Lane>[] = [
    { id: "name", head: byWords[by], width: 26, className: "b [overflow-wrap:anywhere]", sort: (one) => one.name, cell: (one) => one.name },
    number("now", "Run now", (one) => one.run, (one) => count(one.run), false),
    number("r", "Requests, 5 min", (one) => one.sums.requests, (one) => count(one.sums.requests)),
    number("l", "Longest", longest, (one) => (longest(one) > 0 ? took(longest(one)) : "-")),
    number("f", "Failed", (one) => one.sums.failed, (one) => count(one.sums.failed)),
    number("x", "Refused", (one) => one.sums.refused, (one) => count(one.sums.refused)),
    number("t", "Tokens, 5 min", (one) => one.sums.tokens, (one) => tokens(one.sums.tokens), false),
    number("c", "Cache reads, 5 min", (one) => one.sums.reads, (one) => tokens(one.sums.reads)),
  ];
  return (
    <TableBelow open={open} onOpen={onOpen}>
      <Table className="lv" label={`Requests of the last 5 minutes by ${by}`} rows={lanes} rowKey={(one) => one.id} columns={columns} />
    </TableBelow>
  );
}

/** The numbers of a chart as a table. It is always there for a screen reader, and for everybody with the button */
export function TableBelow({ open, onOpen, children }: { open: boolean; onOpen: () => void; children: ReactNode }) {
  return (
    <>
      <div className="border-t border-border px-card py-3">
        <Button small aria-expanded={open} onClick={onOpen}>
          {open ? "Hide the table" : "Show as a table"}
        </Button>
      </div>
      <div className={open ? "border-t border-border" : "vh"}>{children}</div>
    </>
  );
}
