import { useDeferredValue, useMemo, useState } from "react";
import { Link } from "wouter";
import { useAccounts } from "@/api/accounts";
import { part } from "@/api/client";
import { type KeyList, useKeys, usersText } from "@/api/keys";
import { useCan, useMe, useNamesAccounts, useNoOwner } from "@/api/session";
import { tokensOf } from "@/api/usage";
import { Button, TextButton } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox, Segmented } from "@/components/ui/choice";
import { SearchInput } from "@/components/ui/field";
import { Left } from "@/components/ui/limit";
import { Skeleton } from "@/components/ui/skeleton";
import { Empty, Loaded, NothingFound } from "@/components/ui/states";
import { Status, Tag } from "@/components/ui/status";
import { type Column, Table } from "@/components/ui/table";
import { cn } from "@/lib/cn";
import { finds } from "@/lib/find";
import { tokens, useNow, useTimes } from "@/lib/format";
import { useDay, usePrograms } from "./data";
import { appOf, blindText, choiceLabels, letters, limitLeft, type Row, rowsOf, sourceOf, type State, stateOf } from "./logic";

type Line = Row & { state: State; app: ReturnType<typeof appOf>; today: number };
/** more are drawn after a click, the search finds them all */
const most = 100;

type Which = "all" | "look" | "paused";
export type Bulk = "access" | "limits" | "pause" | "revoke";

type Props = { picked: string[]; onPick: (names: string[]) => void; onBulk: (what: Bulk, names: string[]) => void; onNew?: () => void; onName?: (row: Row) => void; mayChange: boolean };

export function Keys(props: Props) {
  const keys = useKeys();
  return (
    <Card label="Keys">
      <Loaded what="The keys" query={keys} loading={<Loading />}>
        {(list) => <Lines list={list} {...props} />}
      </Loaded>
    </Card>
  );
}

function Loading() {
  return (
    <div className="pad flex flex-col gap-3">
      {Array.from({ length: 8 }, (_, i) => (
        <Skeleton key={i} height={44} />
      ))}
    </div>
  );
}

function Lines({ list, picked, onPick, onBulk, onNew, onName, mayChange }: Props & { list: KeyList }) {
  const can = useCan();
  const now = useNow();
  const times = useTimes();
  const noOwner = useNoOwner();
  const me = useMe()?.person?.id;
  const seesUsage = can("usage");
  const accounts = useAccounts(can("accounts"));
  const named = useNamesAccounts();
  const programs = usePrograms(undefined, seesUsage);
  const day = useDay(times.dayKey(now), seesUsage && times.ready);
  const [text, setText] = useState("");
  const [which, setWhich] = useState<Which>("all");
  const [full, setFull] = useState(false);
  const asked = useDeferredValue(text.trim());
  const minute = Math.floor(now.getTime() / 60_000);

  const lines = useMemo(() => {
    const used = new Map((day.data?.totals ?? []).map((t) => [t.consumer, tokensOf(t)]));
    return rowsOf(list, accounts.data, programs.data?.apps, named).map((row): Line => ({ ...row, state: stateOf(row, new Date(minute * 60_000)), app: appOf(row, seesUsage), today: used.get(row.id) ?? 0 }));
  }, [list, accounts.data, programs.data, day.data, seesUsage, minute, named]);
  const of = { all: lines, look: lines.filter((l) => l.state.look), paused: lines.filter((l) => l.state.tone === "paused") };
  const shown = of[which].filter((l) => !asked || finds(asked, l.name, l.code, l.shown, l.app.name, l.app.below, l.key?.note, l.key?.answers?.same_as, ...(l.key?.users ?? []).map((u) => u.name), ...(l.blind ? [] : l.accounts.flatMap((a) => [a.name, sourceOf(a)]))));

  const pickable = (l: Line) => l.kind === "named" && !l.own && !l.key?.template;
  const open = shown.filter(pickable);
  // only what can be seen is changed
  const chosen = open.filter((l) => picked.includes(l.id)).map((l) => l.id);
  const flip = (id: string) => onPick(picked.includes(id) ? picked.filter((one) => one !== id) : [...picked, id]);

  if (!lines.length) {
    return (
      <Empty icon="key" title="No key yet" action={onNew && <Button variant="primary" icon="plus" onClick={onNew}>New key</Button>}>
        An app needs a key to use the gateway. Give each app its own, then you can see what it uses and stop it alone.
      </Empty>
    );
  }

  const columns: Column<Line>[] = [
    ...(mayChange
      ? [
          {
            id: "pick",
            width: 4,
            head: <Checkbox label="Select all keys shown" checked={!!open.length && chosen.length === open.length ? true : chosen.length ? "mixed" : false} disabled={!open.length} onChange={(on) => onPick(on ? open.map((l) => l.id) : [])} />,
            cell: (l: Line) => <Checkbox label={`Select ${l.kind === "named" ? l.name : `${l.name} ${l.shown}`}`} checked={picked.includes(l.id) && pickable(l)} disabled={!pickable(l)} onChange={() => flip(l.id)} />,
          },
        ]
      : []),
    {
      id: "key",
      head: "Key",
      width: 14,
      sort: (l) => (l.kind === "named" ? l.name : `~${l.code}`),
      cell: (l) => (
        <>
          <Link href={`/keys/${part(l.id)}`} className="block no-underline">
            <span className="b [overflow-wrap:anywhere]">{l.name}</span> <span className={cn("num dim text-[12px]", !l.nameless && "block")}>{l.shown}</span>
            {l.askAi && <span className="sm sec block">Ask AI runs on it</span>}
          </Link>
          {l.nameless && l.index !== undefined && onName && !(l.askAi && noOwner) && (
            <TextButton className="sm underline" aria-label={`Give the key ${l.shown} a name`} onClick={() => onName(l)}>
              Give it a name
            </TextButton>
          )}
        </>
      ),
    },
    {
      id: "app",
      head: "App",
      width: 14,
      sort: (l) => l.app.name,
      cell: (l) => (
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="ap" aria-hidden="true">
            {letters(l.app.name, l.app.known)}
          </span>
          <span className="min-w-0">
            <span className={cn("block truncate", l.app.known ? "b" : "dim")} title={l.app.name}>
              {l.app.name}
            </span>
            {l.app.below && (
              <span className="sm dim block truncate" title={l.app.below}>
                {l.app.below}
              </span>
            )}
          </span>
        </span>
      ),
    },
    { id: "use", head: "Can use", width: 18, sort: (l) => l.key?.answers?.same_as ? `Same as ${l.key.answers.same_as}` : l.blind ? blindText(l) : [...choiceLabels(l.accounts).values()].join(", ") || "Nothing", cell: (l) => <CanUse row={l} /> },
    {
      id: "who",
      head: "Who uses it",
      width: 11,
      sort: (l) => usersText(l.key, me) || (l.kind === "named" && !l.own ? "No command" : ""),
      cell: (l) => {
        const who = usersText(l.key, me);
        return who ? <span className="[overflow-wrap:anywhere]">{who}</span> : l.kind === "named" && !l.own && <span className="dim">No command</span>;
      },
    },
    ...(seesUsage ? [{ id: "today", head: "Tokens today", width: 11.5, right: true, sort: (l: Line) => l.today, cell: (l: Line) => (day.data ? tokens(l.today) : "") }] : []),
    {
      id: "left",
      head: "Limit left",
      width: 12,
      sort: (l) => limitLeft(l.key)?.left ?? Infinity,
      cell: (l) => {
        const left = limitLeft(l.key);
        return <Left left={left?.left}>{left?.per}</Left>;
      },
    },
    { id: "last", head: "Last use", width: 9, sort: (l) => (l.lastUsed ? Date.parse(l.lastUsed) : 0), cell: (l) => <span className="sec">{times.ago(l.lastUsed, now)}</span> },
    { id: "state", head: "Status", width: 12.5, sort: (l) => l.state.text, cell: (l) => <Status tone={l.state.tone} className="whitespace-normal">{l.state.text}</Status> },
  ];

  return (
    <>
      <div className="ch flex-wrap">
        <SearchInput label="Search keys" placeholder="Name, app, person or account" value={text} onChange={setText} />
        <Segmented
          label="Which keys"
          value={which}
          onChange={setWhich}
          items={[
            { value: "all", label: "All", count: of.all.length },
            { value: "look", label: "Needs a look", count: of.look.length },
            { value: "paused", label: "Paused", count: of.paused.length },
          ]}
        />
      </div>
      {chosen.length > 0 && (
        <div className="bulk" role="group" aria-label="Selected keys">
          <span className="b" role="status">
            {chosen.length} selected
          </span>
          <Button small onClick={() => onBulk("access", chosen)}>
            Change who answers
          </Button>
          <Button small onClick={() => onBulk("limits", chosen)}>
            Set a limit
          </Button>
          <Button small onClick={() => onBulk("pause", chosen)}>
            Pause
          </Button>
          {can("keys", "remove") && (
            <Button small variant="danger" onClick={() => onBulk("revoke", chosen)}>
              Revoke
            </Button>
          )}
          <span className="grow" />
          <Button small variant="ghost" onClick={() => onPick([])}>
            Clear
          </Button>
        </div>
      )}
      {shown.length ? (
        <Table label="Keys" rows={shown} rowKey={(l) => l.id} columns={columns} sorted={seesUsage ? "today" : "key"} tall most={full ? undefined : most} className="kt" phone={(l) => <PhoneLine line={l} seesUsage={seesUsage && !!day.data} />} />
      ) : asked ? (
        <NothingFound
          what={text.trim()}
          onClear={() => {
            setText("");
            setWhich("all");
          }}
        />
      ) : (
        <Empty icon="key" title="No key fits" action={<Button onClick={() => setWhich("all")}>Show all keys</Button>}>
          Nothing matches this filter.
        </Empty>
      )}
      {!full && shown.length > most && (
        <p className="border-t border-border px-card py-3">
          <TextButton className="underline" onClick={() => setFull(true)}>
            Show all {shown.length} keys
          </TextButton>
        </p>
      )}
      <p className="sm sec border-t border-border px-card py-3">Limits count text sent, written and saved to the cache, not cache reads.</p>
    </>
  );
}

function CanUse({ row }: { row: Row }) {
  const same = row.key?.answers?.same_as;
  if (same) return <Tag className="h-auto min-h-[22px] max-w-full whitespace-normal [overflow-wrap:anywhere]">Same as {same}</Tag>;
  const { accounts } = row;
  if (!accounts.length && !row.blind) return <span className="dim">Nothing</span>;
  if (row.blind) return accounts.length || row.kind !== "named" ? <Tag className="max-w-full">{blindText(row)}</Tag> : <span className="dim">Nothing</span>;
  const names = choiceLabels(accounts);
  return (
    <span className="flex flex-wrap gap-1.5 py-1.5" title={[...names.values()].slice(0, 20).join("; ")}>
      {accounts.slice(0, 2).map((a) => (
        <Tag key={a.id} className="max-w-full gap-1.5">
          <span className="min-w-0 truncate">{a.name}</span>
          {sourceOf(a) && <span className="sec max-w-[48%] truncate">{sourceOf(a)}</span>}
        </Tag>
      ))}
      {accounts.length > 2 && <Tag className="bg-transparent">+ {accounts.length - 2}</Tag>}
    </span>
  );
}

function PhoneLine({ line: l, seesUsage }: { line: Line; seesUsage: boolean }) {
  const times = useTimes();
  const who = usersText(l.key, useMe()?.person?.id);
  return (
    <Link href={`/keys/${part(l.id)}`} className="kc">
      <span>
        <span className="b min-w-0 [overflow-wrap:anywhere]">
          {l.name} <span className="num dim text-[12px] font-normal">{l.shown}</span>
        </span>
        {seesUsage && (
          <span className="shrink-0">
            <span className="num">{tokens(l.today)}</span> <span className="sm sec">today</span>
          </span>
        )}
      </span>
      <span className="sm sec">
        <span className="truncate">{l.app.name}</span>
        <span className="shrink-0">{l.lastUsed ? `used ${times.ago(l.lastUsed)}` : "never used"}</span>
      </span>
      <Status tone={l.state.tone} className="sm self-start">
        {l.state.text}
      </Status>
      {who && <span className="sm sec">Used by {who.replace(/^You\b/, "you")}</span>}
    </Link>
  );
}
