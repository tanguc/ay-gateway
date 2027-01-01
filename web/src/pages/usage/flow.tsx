import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useId, useState } from "react";
import { useAccounts } from "@/api/accounts";
import { often } from "@/api/client";
import { useCan } from "@/api/session";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { type Column, Table } from "@/components/ui/table";
import { cn } from "@/lib/cn";
import { addDays, count, partOf, percent, plural, tokens, useNow, useTimes } from "@/lib/format";
import { keyName, list } from "@/lib/words";
import { TableBelow } from "./lanes";
import { limitsQuery } from "./limits";
import { liveRows, nameOf as modelName } from "./logic";
import { accountOf, cablesOf, ended, type Full, fullness, idlePx, isClose, type Link, linksOf, runs, type Say, sayFull, steps, type Window } from "./requests";
import { usePhone, type WatchProps } from "./watch";

const most = 30;
/** Accounts without use are drawn too while there is room, a full one always */
const few = 8;

type Side = "key" | "to";

/** Which key uses which account, and how full that one is. Without names of accounts it ends at models */
export function Flow({ usage, requests, now, names, named }: WatchProps & { named: boolean }) {
  const [at, setAt] = useState<{ side: Side; id: string } | null>(null);
  const [all, setAll] = useState(false);
  const [table, setTable] = useState(false);
  const reads = useId();
  const phone = usePhone();
  const to = named ? "account" : "model";
  const { fullOf, sayOf } = useFullness(named);

  const links = linksOf(requests, now, to);
  const done = ended(requests, now);
  const refused = new Map<string, number>();
  for (const r of done) if (r.state === "refused") refused.set(r.consumer, (refused.get(r.consumer) ?? 0) + 1);
  for (const c of usage.consumers ?? []) if (c.recent.refused) refused.set(c.consumer, c.recent.refused);
  const running = requests.filter(runs);
  const minute = links.reduce((sum, l) => sum + l.tokens, 0);

  const about = new Map<string | undefined, { name?: string; provider?: string }>([...requests.map((r) => [r.account_ref, { name: r.account_name, provider: r.provider }] as const), ...usage.accounts.map((a) => [a.account_ref, { name: a.account_name, provider: a.provider }] as const)]);
  const shownNames = new Map(named ? liveRows(usage, "account").map((r) => [r.id, r.name]) : []);
  const nameOf = (side: Side, id: string) => (side === "key" ? keyName(id) : named ? shownNames.get(id) || about.get(id)?.name || "Account not known" : modelName({ model: id }, "model"));
  const [full, said] = [(id: string) => fullOf(about.get(id)), (id: string) => sayOf(about.get(id))];

  const used = { key: new Set(requests.map((r) => r.consumer)), to: new Set(links.map((l) => l.to)) };
  const keys = names.key.filter((id) => used.key.has(id));
  const stopped = (id: string) => ["warn", "low", "bad"].includes(said(id).tone);
  let room = few - used.to.size;
  const ends = names[to].filter((id) => used.to.has(id) || (named && (stopped(id) || room-- > 0)));
  const quiet = names.key.filter((id) => !used.key.has(id));
  const [left, right] = all ? [keys, ends] : [keys.slice(0, most), ends.slice(0, most)];

  const height = Math.max(left.length * (phone ? 62 : 56), right.length * (named ? (phone ? 118 : 114) : 52), 120);
  const cables = cablesOf(links, left, right, height);
  const lit = (l: Link) => !at || l[at.side] === at.id;
  const sum = (side: Side, id: string) => links.reduce((n, l) => (l[side] === id ? { tokens: n.tokens + l.tokens, run: n.run + l.run } : n), { tokens: 0, run: 0 });
  // a request that has no account yet has no line, but its key works
  const runOf = (side: Side, id: string) => (side === "key" ? running.filter((r) => r.consumer === id).length : sum(side, id).run);

  const words = () => {
    const across = at!.side === "key" ? "to" : "key";
    const mine = links.filter((l) => l[at!.side] === at!.id && (l.tokens || l.run)).sort((a, b) => b.tokens - a.tokens);
    const each = mine.map((l) => (l.tokens ? `${tokens(l.tokens)} ${at!.side === "key" ? "to" : "from"} ${nameOf(across, l[across])}` : `${nameOf(across, l[across])} still runs`));
    return each.length ? `${nameOf(at!.side, at!.id)}, last minute: ${list(each, 6)}.` : `${nameOf(at!.side, at!.id)}: nothing in the last minute.`;
  };
  const box = (side: Side, id: string, children: ReactNode) => {
    const on = at?.side === side && at.id === id;
    const point = () => setAt({ side, id });
    return (
      <button
        key={id}
        type="button"
        className={cn("lv-nd", on && "lv-on", !sum(side, id).tokens && !runOf(side, id) && "off")}
        aria-describedby={on ? reads : undefined}
        onPointerEnter={point}
        onPointerLeave={(e) => e.pointerType === "mouse" && setAt(null)}
        onFocus={point}
        onBlur={() => setAt(null)}
        onClick={point}
      >
        <span>{children}</span>
      </button>
    );
  };
  const line = (l: Link) => (l.tokens ? "var(--foreground)" : l.run ? "var(--primary)" : "var(--input)");

  return (
    <Card
      className="ug"
      title={`Who uses which ${to}, last minute`}
      action={
        <span className="sec">
          <span className="num b text-foreground">{tokens(minute)}</span> tokens, <span className={running.length ? "low b" : undefined}>{plural(running.length, "runs", "run")} now</span>
        </span>
      }
    >
      <div className="px-card pb-3">
        <p className={cn("lv-read", at ? "b" : "sec")} id={reads}>
          {at ? words() : named ? "A line is as thick as its tokens. At its end stands how full the account is." : "A line is as thick as its tokens. You may not see accounts, so it ends at the model."}
        </p>
      </div>
      {left.length > 0 ? (
        <div className="lv-flow">
          <div className="lv-nds" style={{ height }}>
            {left.map((id) => {
              const [mine, run, no] = [sum("key", id), runOf("key", id), refused.get(id) ?? 0];
              return box(
                "key",
                id,
                <>
                  <span className="lv-ln">
                    <span className="b truncate">{nameOf("key", id)}</span>
                    <span className="num hm">{mine.tokens > 0 && partOf(mine.tokens, minute)}</span>
                  </span>
                  <span className="lv-ln sm">
                    <span className={no ? "bad" : run ? "low b" : "dim"}>{no ? `${count(no)} refused` : run ? `${count(run)} now` : "Idle"}</span>
                    <span className="num dim">{mine.tokens > 0 && tokens(mine.tokens)}</span>
                  </span>
                </>,
              );
            })}
          </div>
          <svg className="lv-cab" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" style={{ height }} aria-hidden="true" fill="none">
            {cables.map((l) => {
              const d = `M0 ${l.y1.toFixed(1)}C50 ${l.y1.toFixed(1)} 50 ${l.y2.toFixed(1)} 100 ${l.y2.toFixed(1)}`;
              return (
                <g key={JSON.stringify([l.key, l.to])}>
                  {/* an edge in the colour of the card, so lines that cross stay apart */}
                  <path d={d} stroke="var(--card)" strokeWidth={l.px + 4} />
                  <path d={d} stroke={line(l)} strokeWidth={l.px} opacity={lit(l) ? undefined : 0.18} />
                </g>
              );
            })}
            {left.map((id, i) => refused.has(id) && !links.some((l) => l.key === id) && <path key={id} d={`M0 ${((i + 0.5) * height) / left.length}H40`} stroke="var(--destructive)" strokeWidth="3" strokeDasharray="3 6" />)}
          </svg>
          <div className="lv-nds" style={{ height }}>
            {right.map((id) => {
              const mine = sum("to", id);
              return box(
                "to",
                id,
                <>
                  <span className="lv-ln">
                    <span className="b truncate">{nameOf("to", id)}</span>
                    <span className="num">
                      {mine.tokens > 0 && (
                        <>
                          <span className="dim hm mr-3">{tokens(mine.tokens)}</span>
                          {partOf(mine.tokens, minute)}
                        </>
                      )}
                    </span>
                  </span>
                  {named && <Fill full={full(id)} say={said(id)} phone={phone} />}
                </>,
              );
            })}
          </div>
        </div>
      ) : (
        <p className="sec px-card pb-4">No request in 5 minutes. The first line comes when one starts.</p>
      )}
      <div className="sm sec flex flex-wrap items-center gap-x-[18px] gap-y-1.5 border-t border-border px-card py-3">
        <span className="b">Tokens a minute</span>
        {steps.map((s) => (
          <Thick key={s.px} px={s.px} color="var(--foreground)">
            {s.words}
          </Thick>
        ))}
        <Thick px={2} color="var(--primary)">
          Runs, no tokens yet
        </Thick>
        <Thick px={idlePx} color="var(--input)">
          Used in the last 5 minutes
        </Thick>
      </div>
      {(quiet.length > 0 || keys.length > most || ends.length > most) && (
        <div className="sm sec flex flex-wrap items-center gap-3 border-t border-border px-card py-3 [overflow-wrap:anywhere]">
          {quiet.length > 0 && <p className="flex-[1_1_300px]">Not used in 5 minutes: {list(quiet.map(keyName), 10)}.</p>}
          {!all && (keys.length > most || ends.length > most) && (
            <Button small onClick={() => setAll(true)}>
              Show all {plural(keys.length, "key")}
            </Button>
          )}
        </div>
      )}
      <TableBelow open={table} onOpen={() => setTable(!table)}>
        <Links links={links.filter((l) => left.includes(l.key) && right.includes(l.to)).sort((a, b) => left.indexOf(a.key) - left.indexOf(b.key) || right.indexOf(a.to) - right.indexOf(b.to))} of={minute} nameOf={nameOf} full={named ? full : undefined} />
      </TableBelow>
    </Card>
  );
}

function Thick({ px, color, children }: { px: number; color: string; children: ReactNode }) {
  return (
    <span className="st">
      <i className="block w-[26px] rounded-[1px]" style={{ height: px, background: color }} aria-hidden="true" />
      {children}
    </span>
  );
}

function Fill({ full, say, phone }: { full: Full | null; say: Say; phone: boolean }) {
  return (
    <>
      <Filled name={phone ? "5 h" : "5 hours"} window={full?.five} of={phone ? 10 : 20} />
      <Filled name="Week" window={full?.week} of={phone ? 10 : 20} />
      {say.text && <span className={cn("sm block", say.tone ? `${say.tone} b` : "dim")}>{say.text}</span>}
    </>
  );
}

function Filled({ name, window, of }: { name: string; window?: Window; of: number }) {
  if (!window) return null;
  const tone = window.used >= 100 ? "low" : isClose(window) ? "warn" : "";
  const blocks = window.used > 0 ? Math.max(1, Math.round((window.used / 100) * of)) : 0;
  return (
    <span className="lv-lim">
      <span className="sm dim">
        {name}
        <span className="vh"> used</span>
      </span>
      <span className={cn("bl", tone === "low" ? "o" : tone ? "a" : "w")} aria-hidden="true">
        {Array.from({ length: of }, (_, i) => (
          <i key={i} className={i < blocks ? "f" : undefined} />
        ))}
      </span>
      <span className={cn("num text-right", tone && `${tone} b`)}>
        {percent(window.used)}
      </span>
    </span>
  );
}

type LinksProps = { links: Link[]; of: number; nameOf: (side: Side, id: string) => string; full?: (id: string) => Full | null };

function Links({ links, of, nameOf, full }: LinksProps) {
  const number = (id: string, head: string, sort: (l: Link) => number, cell: (l: Link) => string, wide = true): Column<Link> => ({ id, head, sort, cell, right: true, wide });
  const used = (window?: Window) => (window ? percent(window.used) : "-");
  const columns: Column<Link>[] = [
    { id: "key", head: "Key", width: 22, className: "b [overflow-wrap:anywhere]", sort: (l) => nameOf("key", l.key), cell: (l) => nameOf("key", l.key) },
    { id: "to", head: full ? "Account" : "Model", className: "[overflow-wrap:anywhere]", sort: (l) => nameOf("to", l.to), cell: (l) => nameOf("to", l.to) },
    number("t", "Tokens, 1 min", (l) => l.tokens, (l) => tokens(l.tokens), false),
    number("p", "Part of all", (l) => l.tokens, (l) => partOf(l.tokens, of)),
    number("n", "Run now", (l) => l.run, (l) => count(l.run)),
    ...(full ? [number("5", "5 hours used", (l) => full(l.to)?.five?.used ?? -1, (l) => used(full(l.to)?.five)), number("w", "Week used", (l) => full(l.to)?.week?.used ?? -1, (l) => used(full(l.to)?.week))] : []),
  ];
  return <Table className="lv" label="Tokens of the last minute, by key and where they went" rows={links} rowKey={(l) => JSON.stringify([l.key, l.to])} columns={columns} />;
}

/** From the history of the Limits tab, and the state of the account for who sees accounts */
function useFullness(on: boolean) {
  const times = useTimes();
  const now = useNow();
  const today = times.dayKey(now);
  // a value stays noted while it does not change, and a week starts again after 7 days
  const history = useQuery({ ...limitsQuery(today && addDays(today, -7)), enabled: on && times.ready, refetchInterval: often });
  const accounts = useAccounts(useCan()("accounts") && on);
  const find = fullness(history.data, now);
  type Named = { name?: string; provider?: string };
  const seen = (one?: Named) => find(one?.provider, one?.name);
  const account = (one?: Named) => accountOf(accounts.data, seen(one)?.id, one?.provider, one?.name);
  return {
    // the history still has the limits of a plan that ended
    fullOf: (one?: Named) => (account(one)?.state === "plan_ended" ? null : seen(one)),
    sayOf: (one?: Named) => sayFull(seen(one), account(one), times, now),
  };
}
