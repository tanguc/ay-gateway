import type { ReactNode } from "react";
import { useAccounts } from "@/api/accounts";
import { isCode, say } from "@/api/errors";
import { askFollows, type KeyList, useKeys } from "@/api/keys";
import { useCan, useMe, useNamesAccounts, useNoOwner } from "@/api/session";
import { tokensOf, type UsageStats, useStats } from "@/api/usage";
import { Button, TextButton, TextLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { copyText } from "@/components/ui/copy";
import { LimitBar } from "@/components/ui/limit";
import { Note } from "@/components/ui/note";
import { Loaded } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { type Column, Table } from "@/components/ui/table";
import { count, money, percent, plural, tokens, useNow, useTimes } from "@/lib/format";
import { toast } from "@/lib/toast";
import { app as appWord, keyEnd } from "@/lib/words";
import { useAudit } from "@/api/audit";
import { type Program, usePrograms, useSetup } from "./data";
import { WhoAnswers } from "./answers";
import { OldKey } from "./dialogs";
import { setupPrompt } from "./setup";
import { appOf, auditWords, endsIn, mainProgram, noteOf, type Row, stateOf, warningOf } from "./logic";
import { canFollow, followersOf } from "./turns";
import { Used } from "./used";
import { WhoUses } from "./users";

export type Ask = "renew" | "replace" | "pause" | "revoke" | "access" | "same" | "edit" | "sees" | "label" | "name";
type Props = { row: Row; list: KeyList; onAsk: (what: Ask) => void; mayChange: boolean; /** false: the key sees all usage, so a new or kept key for it is for owners */ mayKey: boolean; /** the config file is broken */ locked: boolean };

/** Everything about one key */
export function KeyDetail({ row, list, onAsk, mayChange, mayKey, locked }: Props) {
  const can = useCan();
  const now = useNow();
  const times = useTimes();
  const today = times.dayKey(now);
  const { key } = row;
  const state = stateOf(row, now);
  const full = useStats({ from: today, to: today, consumer: row.id, top: 1 }, { enabled: can("usage") && times.ready && row.kind !== "group" });
  const warn = warningOf(row, state, times, full.data?.totals.refused);
  const old = key?.key_list.find((one) => one.present && one.ends_at && Date.parse(one.ends_at) > now.getTime());
  const free = mayChange && row.kind === "named" && !row.own;
  const names = useNamesAccounts();
  // what the key of Ask AI follows is for owners, as that key is
  const asker = list.consumers.find((one) => one.ask_ai)?.name;
  const forOwners = useNoOwner() && askFollows(list) === row.name;
  return (
    <>
      {warn && (
        <Note
          onPage
          tone={state.tone === "out" ? "out" : state.tone === "soon" ? "soon" : state.tone === "paused" ? "paused" : "look"}
          role="status"
          action={mayChange && mayKey && !locked && row.kind === "open" && !row.own ? <Button small onClick={() => onAsk("name")}>Choose its accounts</Button> : undefined}
        >
          {warn}
        </Note>
      )}
      {old && <OldKey row={row} code={keyEnd(old)} ends={old.ends_at!} mayChange={mayChange && mayKey && !locked} />}
      <div className="kd">
        <div className="flex min-w-0 flex-col gap-5">
          <WhoAnswers row={row} may={free && !locked && !key?.template && !forOwners && (names || !followersOf(row).length)} owners={forOwners ? `Ask AI answers with ${asker}, which follows this key. So only an owner changes these accounts.` : undefined} mayFollow={canFollow(list, [row.name]).length > 0} onChange={(asSame) => onAsk(asSame ? "same" : "access")} />
          {can("usage") && row.kind !== "group" && (
            <>
              <Used row={row} />
              <Seen row={row} />
            </>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          {row.kind === "named" && !row.own && <WhoUses row={row} mayAdd={free && mayKey && !locked} mayTake={free && !locked} onRenew={free && mayKey && !locked ? () => onAsk("replace") : undefined} />}
          {row.kind === "named" && <SetUp row={row} />}
          <About row={row} onAsk={onAsk} mayChange={free} mayName={mayChange && !locked} maySee={can("usage")} />
          {row.kind === "named" && !row.own && <Limits row={row} list={list} today={full.data} action={free && !key?.template && <Button small onClick={() => onAsk("edit")}>Change</Button>} />}
          {can("history") && row.kind === "named" && <History row={row} />}
        </div>
      </div>
    </>
  );
}

const kinds: Record<string, string> = { sdk: "SDK", script: "Script", automation: "Automation", coding_agent: "Coding agent", chat_app: "Chat app", chat: "Chat app", editor: "Editor" };

function Seen({ row }: { row: Row }) {
  const now = useNow();
  const times = useTimes();
  const query = usePrograms(row.id, true);
  const columns: Column<Program>[] = [
    {
      id: "app",
      head: "App",
      sort: (p) => `${appWord(p.app)} ${p.app_version ?? ""}`,
      cell: (p) => (
        <>
          <span className="b [overflow-wrap:anywhere]">{p.app === "(not recorded)" ? "Not recorded" : appWord(p.app)}</span> <span className="num dim text-[12px]">{p.app_version}</span>
          <span className="sm dim block">{Object.hasOwn(kinds, p.app_kind) ? kinds[p.app_kind] : p.app_kind === "unknown" ? "Not recognised" : ""}</span>
          <span className="sm dim mo">Last seen {times.ago(p.last_seen, now)}</span>
        </>
      ),
    },
    { id: "first", head: "First seen", wide: true, sort: (p) => Date.parse(p.first_seen ?? "") || 0, cell: (p) => <span className="sec">{times.date(p.first_seen, now)}</span> },
    { id: "last", head: "Last seen", wide: true, sort: (p) => Date.parse(p.last_seen ?? "") || 0, cell: (p) => <span className="sec">{times.ago(p.last_seen, now)}</span> },
    { id: "requests", head: "Requests", right: true, wide: true, sort: (p) => p.requests, cell: (p) => count(p.requests) },
    { id: "tokens", head: "Tokens", right: true, sort: (p) => tokensOf(p), cell: (p) => tokens(tokensOf(p)) },
    { id: "cost", head: "List price", right: true, wide: true, sort: (p) => p.cost_usd ?? -1, cell: (p) => money(p.cost_usd) },
  ];
  return (
    <Card title="Seen with this key" action={<span className="sm dim">Last 30 days</span>}>
      <Loaded what="The apps" query={query}>
        {({ apps }) =>
          apps?.length ? (
            <Table label="Apps seen with this key" rows={apps} rowKey={(p) => `${p.app} ${p.app_version ?? ""} ${p.app_kind}`} columns={columns} sorted="requests" tall />
          ) : (
            <p className="sec px-card pb-4">No app used it in the last 30 days.</p>
          )
        }
      </Loaded>
      <p className="sm sec border-t border-border px-card py-3">The gateway recognises the app by itself, from the name the app gives. Take this as information, not as protection.</p>
    </Card>
  );
}

function SetUp({ row }: { row: Row }) {
  const app = appOf(row);
  const called = (app.known && !row.own ? app.name : "my app").slice(0, 80);
  const setup = useSetup(row.name, called);
  return (
    <Card pad label="Set it up somewhere else" className="flex flex-col items-start gap-2.5">
      <h2>Set it up somewhere else</h2>
      <p className="sec">Give this prompt to your coding agent. It doesn't hold the key.</p>
      <Button
        small
        icon="copy"
        disabled={!setup.data && !setup.isError}
        onClick={() => {
          if (setup.data) return void copyText(setupPrompt(called, setup.data), "The prompt is copied, without the key");
          void setup.refetch();
          toast({ text: say(setup.error), tone: "warn" });
        }}
      >
        Copy the setup prompt
      </Button>
    </Card>
  );
}

function About({ row, onAsk, mayChange, mayName, maySee }: { row: Row; onAsk: (what: Ask) => void; mayChange: boolean; mayName: boolean; maySee: boolean }) {
  const me = useMe();
  const now = useNow();
  const times = useTimes();
  const { key } = row;
  const app = appOf(row, maySee);
  const seen = mainProgram(row.programs);
  const seenAs = seen && seen.app !== "(not recorded)" ? `${appWord(seen.app)}${seen.app_version ? ` ${seen.app_version}` : ""}` : "";
  const ends = endsIn(key, now);
  const models = key?.rules?.models ?? [];
  const line = (name: string, value: ReactNode) => (
    <div>
      <dt>{name}</dt>
      <dd>{value}</dd>
    </div>
  );
  const { sees } = row;
  return (
    <Card
      title="About"
      action={
        row.kind !== "named" && row.index !== undefined
          ? mayName && (
              <Button small onClick={() => onAsk("label")}>
                {row.nameless ? "Give it a name" : "Change the name"}
              </Button>
            )
          : mayChange && (
              <Button small onClick={() => onAsk("edit")}>
                Edit
              </Button>
            )
      }
    >
      <dl className="abt pb-2.5">
        {line(
          "App",
          <>
            <span className={app.known ? "b" : "dim"}>{app.name}</span>
            {seenAs && seenAs !== app.name && <span className="sm dim block">Seen as {seenAs}</span>}
          </>,
        )}
        {row.kind === "named" && line("Note", noteOf(key) || "None")}
        {key?.created_at && line("Made", times.date(key.created_at, now))}
        {line("Expires", ends === null ? "Never" : <span className={ends < 7 * 24 * 3600_000 ? "warn b" : undefined}>{times.date(key?.rules?.expires_at, now)}{ends > 0 ? `, in ${plural(Math.ceil(ends / (24 * 3600_000)), "day")}` : ", over"}</span>)}
        {line("Models", models.length ? models.join(", ") : "All models")}
        {sees &&
          line(
            "Sees",
            <>
              {sees === "all" ? "All usage, of everyone" : "Its own usage only"}{" "}
              {mayChange && (!me?.person || me.person.owner) && (
                <TextButton className="underline" aria-label="Change what it sees" onClick={() => onAsk("sees")}>
                  Change
                </TextButton>
              )}
            </>,
          )}
      </dl>
    </Card>
  );
}

function Limits({ row, today, list, action }: { row: Row; list: KeyList; today?: UsageStats; action: ReactNode }) {
  const { rules, use } = row.key!;
  const per = (name: string, most: number | null | undefined, used: number, again: string) => {
    const left = most ? Math.max(0, (1 - used / most) * 100) : 0;
    return (
      <div className="flex flex-col gap-1.5 px-card py-2">
        <div className="flex justify-between gap-3">
          <span className="sec">{name}</span>
          {most ? <span className={left < 10 ? "low b" : left < 25 ? "warn b" : "b"}>{percent(left)} left</span> : <span className="dim">No limit</span>}
        </div>
        {!!most && (
          <>
            <LimitBar left={left} of={16} />
            <span className="sm dim">
              {tokens(used)} of {tokens(most)} used, {again}
            </span>
          </>
        )}
      </div>
    );
  };
  const reads = today?.totals.cache_read_tokens;
  return (
    <Card title="Limits" action={action}>
      {per("Tokens a day", rules?.tokens_per_day, use?.day.tokens ?? 0, "again at 00:00")}
      {per("Tokens a month", rules?.tokens_per_month, use?.month.tokens ?? 0, "again on the 1st")}
      <div className="flex justify-between gap-3 px-card py-2">
        <span className="sec">Requests a minute</span>
        {rules?.requests_per_minute ? <span className="b">{count(rules.requests_per_minute)}</span> : <span className="dim">No limit</span>}
      </div>
      <p className="sm dim px-card pt-1.5 pb-4">
        Counts text sent, text written and text saved to the cache, not cache reads{reads ? ` (${tokens(reads)} today)` : ""}. At a limit the gateway refuses the request and says why.
        {list.limits_available === false && " Token limits need the gateway's store, which is off."}
      </p>
    </Card>
  );
}

function History({ row }: { row: Row }) {
  const now = useNow();
  const times = useTimes();
  const query = useAudit(true, (all) => all.filter((e) => e.target === row.name && e.result === "ok"));
  if (isCode(query.error, "no_right")) return null;
  return (
    <Card title="History" action={<TextLink to="/history" className="sec">All changes</TextLink>}>
      <Loaded what="The history" query={query}>
        {(entries) =>
          entries.length ? (
            <ol className="flex flex-col gap-3 px-card pb-4">
              {entries.slice(0, 8).map((e, i) => (
                <li key={i} className="flex gap-3">
                  <span className="dim w-[92px] shrink-0" title={times.full(e.time)}>
                    {times.date(e.time, now)}
                  </span>
                  <span className="min-w-0 [overflow-wrap:anywhere]">{auditWords(e, times)}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="sec px-card pb-4">Nothing changed lately.</p>
          )
        }
      </Loaded>
    </Card>
  );
}

/** What stands next to the name on top of the page */
export function Mark({ row }: { row: Row }) {
  const state = stateOf(row, useNow());
  return <Status tone={state.tone}>{state.text}</Status>;
}

export function useRowData() {
  const can = useCan();
  const keys = useKeys();
  const accounts = useAccounts(can("accounts"));
  const programs = usePrograms(undefined, can("usage"));
  return { keys, accounts, programs, named: useNamesAccounts() };
}
