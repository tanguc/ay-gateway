import { type ReactNode, useState } from "react";
import { Icon } from "@/components/icon";
import { useAccounts } from "@/api/accounts";
import { isCode, say } from "@/api/errors";
import { type KeyList, useKeys } from "@/api/keys";
import { useCan, useMe, useNamesAccounts } from "@/api/session";
import { type StatsQuery, tokenSeries, tokensOf, type UsageStats, useStats } from "@/api/usage";
import { api, part } from "@/api/client";
import { useReadAgain } from "@/api/gateway";
import { Button, TextButton, TextLink } from "@/components/ui/button";
import { Card, Fact, Facts } from "@/components/ui/card";
import { LegendItem, seriesColors, StackedBars } from "@/components/ui/charts";
import { Segmented } from "@/components/ui/choice";
import { copyText } from "@/components/ui/copy";
import { Left, LimitBar } from "@/components/ui/limit";
import { Note } from "@/components/ui/note";
import { Skeleton } from "@/components/ui/skeleton";
import { Loaded } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { type Column, Table } from "@/components/ui/table";
import { useConfirmed } from "@/confirm";
import { cn } from "@/lib/cn";
import { addDays, count, dayName, money, ms, percent, plural, tokens, useNow, useTimes } from "@/lib/format";
import { toast } from "@/lib/toast";
import { app as appWord, keyEnd, list as listed } from "@/lib/words";
import { useAudit } from "@/api/audit";
import { type Forecast, useForecast } from "@/api/usage";
import { type Program, usePrograms, useSetup } from "./data";
import { OldKey } from "./dialogs";
import { setupPrompt } from "./setup";
import { TypeName } from "./fields";
import { Dialog, DialogBody, DialogFoot } from "@/components/ui/dialog";
import { appOf, auditWords, blindNote, blindText, type Choice, endsIn, howFull, mainProgram, noteOf, type Row, stateOf, warningOf, works } from "./logic";

export type Ask = "renew" | "pause" | "revoke" | "access" | "edit" | "sees" | "label" | "name";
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
      {free && !locked && <Undo row={row} />}
      <div className="kd">
        <div className="flex min-w-0 flex-col gap-5">
          <Access row={row} action={free && !key?.template && <Button small onClick={() => onAsk("access")}>Change access</Button>} />
          {can("usage") && row.kind !== "group" && (
            <>
              <Used row={row} />
              <Seen row={row} />
            </>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          {row.kind === "named" && <SetUp row={row} />}
          <About row={row} onAsk={onAsk} mayChange={free} mayName={mayChange && !locked} maySee={can("usage")} />
          {row.kind === "named" && !row.own && <Limits row={row} list={list} today={full.data} action={free && !key?.template && <Button small onClick={() => onAsk("edit")}>Change</Button>} />}
          {can("history") && row.kind === "named" && <History row={row} />}
        </div>
      </div>
    </>
  );
}

/** The change of accounts can be taken back for a day */
function Undo({ row }: { row: Row }) {
  const now = useNow();
  const times = useTimes();
  const readAgain = useReadAgain();
  const confirmed = useConfirmed();
  const undo = row.key?.undo;
  const [kept, setKept] = useState("");
  // a key made outside of the back office changes only with its name typed
  const typing = !!row.key?.protected;
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState("");
  if (!undo || kept === undo.at || now.getTime() - Date.parse(undo.at) > 24 * 3600_000) return null;
  const back = async () => {
    if (typing && typed !== row.name) return setAsking(true);
    try {
      if (!(await confirmed.run(() => api.post(`/consumers/${part(row.name)}/undo`, typing ? { confirm_name: typed } : undefined)))) return;
      setAsking(false);
      toast(undo.pool ? `${row.name} uses the pool ${undo.pool} again` : `${row.name} has its accounts from before again`);
      void readAgain("keys", "accounts", "pools", "models", "audit");
    } catch (e) {
      toast({ text: say(e), tone: "warn" });
      void readAgain("keys");
    }
  };
  const fresh = now.getTime() - Date.parse(undo.at) < 120_000;
  return (
    <div className="note flex-wrap items-center bg-card" role="status">
      <Icon name="check" size={16} className="shrink-0 text-success" />
      <div className="min-w-0 flex-[1_1_300px]">
        <p className="b">The accounts changed {fresh ? "just now" : times.ago(undo.at, now)}</p>
        <p className="sec">Now: {row.key?.pool ? `the pool ${row.key.pool}` : row.blind ? blindText(row) : listed(row.accounts.map((a) => a.name), 4)}. Open sessions on an account that is gone move at their next request.</p>
      </div>
      <Button small busy={confirmed.busy} onClick={back}>
        Undo
      </Button>
      <Button small variant="ghost" onClick={() => setKept(undo.at)}>
        Keep it
      </Button>
      {asking && (
        <Dialog title={`Take back the change of ${row.name}?`} onClose={() => setAsking(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void back();
            }}
          >
            <DialogBody>
              <p className="sec">This key was made outside of the back office, so type its name.</p>
              <TypeName word={row.name} value={typed} onChange={setTyped} />
            </DialogBody>
            <DialogFoot>
              <Button variant="ghost" onClick={() => setAsking(false)}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" busy={confirmed.busy} disabled={typed !== row.name}>
                Undo
              </Button>
            </DialogFoot>
          </form>
        </Dialog>
      )}
    </div>
  );
}

const most = 10;

function Access({ row, action }: { row: Row; action: ReactNode }) {
  const can = useCan();
  const forecast = useForecast(can("usage") && can("accounts"));
  const [all, setAll] = useState(false);
  const { key } = row;
  const shown = all ? row.accounts : row.accounts.slice(0, most);
  const height = shown.length * 64;
  const from = key?.pool ? (
    <>
      Comes from the pool {key.pool}. A change there reaches every key that uses it. <TextLink to={`/pools/${part(key.pool)}`} className="underline">Open the pool</TextLink>
    </>
  ) : key?.template ? (
    `Its accounts, models and limits come from the template ${key.template} in the config file. A change there reaches every key that uses it.`
  ) : row.kind === "named" ? (
    "You picked these accounts by hand."
  ) : (
    `Nobody chose these accounts, so it reaches all of ${row.group}, also accounts you add later.`
  );
  return (
    <Card title="Accounts it can use" action={action}>
      {row.blind && (shown.length || row.kind !== "named") ? (
        <p className="sec px-card pb-4">
          {blindText(row)}. {blindNote}
        </p>
      ) : shown.length ? (
        <div className="wire">
          <div className="plug">
            <span className="b">{row.name}</span>
            <span className="num text-[12px]">{row.shown}</span>
          </div>
          <svg className="cab hm" viewBox={`0 0 110 ${height}`} preserveAspectRatio="none" aria-hidden="true" fill="none">
            {shown.map((a, i) => {
              const [mid, y, tone] = [height / 2, i * 64 + 32, sockOf(a)];
              return <path key={a.id} d={`M0 ${mid}C55 ${mid} 55 ${y} 110 ${y}`} stroke={tone === "no" ? "var(--destructive)" : tone === "lo" ? "var(--primary)" : "var(--foreground)"} strokeWidth="4" vectorEffect="non-scaling-stroke" strokeDasharray={tone === "no" ? "3 8" : undefined} />;
            })}
          </svg>
          <ul className="min-w-0">
            {shown.map((a) => (
              <Socket key={a.id} account={a} forecast={forecast.data} seen={can("accounts")} />
            ))}
          </ul>
        </div>
      ) : (
        <p className="sec px-card pb-4">No account. Every request of this key is refused.</p>
      )}
      {row.accounts.length > most && !row.blind && (
        <p className="px-card pb-4">
          <TextButton className="underline" onClick={() => setAll(!all)}>
            {all ? "Show fewer" : `Show all ${row.accounts.length} accounts`}
          </TextButton>
        </p>
      )}
      <p className="sm sec border-t border-border px-card py-3">{from}</p>
    </Card>
  );
}

function sockOf(a: Choice): "no" | "lo" | "" {
  const { tone } = howFull(a);
  return !works(a) ? "no" : tone === "low" ? "lo" : "";
}

function Socket({ account: a, forecast, seen }: { account: Choice; forecast?: Forecast[]; seen: boolean }) {
  const now = useNow();
  const times = useTimes();
  const full = howFull(a);
  const tone = sockOf(a);
  const week = a.account?.limits.find((l) => ["7d", "week", "weekly", "seven_day"].includes(l.window));
  const five = a.account?.limits.find((l) => ["5h", "five_hour"].includes(l.window));
  const limit = week ?? five;
  // the window that ends first is the one that matters
  const mine = (forecast ?? []).filter((f) => f.account === a.id || f.account === a.account?.id);
  const out = mine.filter((f) => f.state === "runs_out" && f.runs_out_at).sort((x, y) => x.runs_out_at!.localeCompare(y.runs_out_at!))[0];
  const done = mine.find((f) => f.state === "used_up");
  let then: { text: string; className: string };
  if (tone === "no") then = { text: full.text, className: "bad" };
  else if (done) then = { text: `Limit reached, resets ${times.until(done.resets_at, now)}`, className: "low b" };
  else if (out) then = { text: `Out ${times.until(out.runs_out_at, now)}`, className: "low b" };
  else if (limit?.resets_at) then = { text: `${mine.some((f) => f.state === "lasts") ? "Lasts, resets" : "Resets"} ${times.until(limit.resets_at, now)}`, className: "sec" };
  else then = { text: seen && a.account ? "Works" : "", className: "sec" };
  return (
    <li className="so">
      <span className={cn("sock", tone)} aria-hidden="true" />
      <span className="nam">
        <span className="b block [overflow-wrap:anywhere]">{a.name}</span>
        <span className="sm dim block">
          {a.kind}
          {a.account?.plan && `, ${a.account.plan}`}
        </span>
      </span>
      {seen && (
        <span className="lft">
          {limit ? (
            <Left left={Math.max(0, 100 - limit.used_percent)}>{week ? "of the week left" : "of 5 hours left"}</Left>
          ) : (
            <span className="sm dim">{tone === "no" ? "No numbers" : "No limit known"}</span>
          )}
        </span>
      )}
      <span className={cn("thn sm", then.className)}>{then.text}</span>
    </li>
  );
}

type Span = "24h" | "7d" | "30d";

function Used({ row }: { row: Row }) {
  const now = useNow();
  const times = useTimes();
  const [span, setSpan] = useState<Span>("30d");
  const today = times.dayKey(now);
  const hour = Math.floor(now.getTime() / 3600_000) * 3600_000;
  const when: StatsQuery =
    span === "24h" ? { from: new Date(hour - 23 * 3600_000).toISOString().replace(".000Z", "Z"), to: new Date(hour + 3600_000).toISOString().replace(".000Z", "Z"), bucket: "hour" } : { from: addDays(today || "2026-01-01", span === "7d" ? -6 : -29), to: today, bucket: "day" };
  const query = useStats({ group_by: "account", consumer: row.id, top: 4, ...when }, { enabled: times.ready, every: 60_000 });
  const pick = (
    <Segmented
      label="Time"
      value={span}
      onChange={setSpan}
      items={[
        { value: "24h", label: "24 hours" },
        { value: "7d", label: "7 days" },
        { value: "30d", label: "30 days" },
      ]}
    />
  );
  return (
    <Card title={query.data ? `${tokens(tokensOf(query.data.totals))} tokens` : "Tokens"} label="Usage of this key" action={pick} className="[&>.ch]:flex-wrap">
      <Loaded what="The usage" query={query} loading={<div className="px-card pb-5"><Skeleton height={230} /></div>}>
        {(stats) => <Chart stats={stats} />}
      </Loaded>
    </Card>
  );
}

function Chart({ stats }: { stats: UsageStats }) {
  const times = useTimes();
  const { totals } = stats;
  const groups = stats.groups.filter((g) => tokensOf(g) > 0);
  const series = groups.map((g) => tokenSeries(g.series));
  const names = groups.map((g) => g.account_name || g.account || "No account");
  const sums = groups.map((g) => tokensOf(g));
  if (stats.rest && tokensOf(stats.rest) > 0) {
    // the answer has no series for the rest
    const all = tokenSeries(stats.series);
    series.push(all.map((n, i) => Math.max(0, n - series.reduce((sum, one) => sum + (one[i] ?? 0), 0))));
    names.push(plural(stats.rest.groups, "other account"));
    sums.push(tokensOf(stats.rest));
  }
  const at = stats.buckets ?? [];
  const name = (key: string) => (stats.bucket === "hour" ? times.clock(key) : dayName(key));
  const step = Math.max(1, Math.ceil((at.length - 1) / 4));
  const ticks = at.filter((_, i) => i === at.length - 1 || (i % step === 0 && i < at.length - 1 - step / 2)).map(name);
  return (
    <>
      <div className="px-card pb-4">
        {!totals.requests && !totals.refused ? (
          <p className="sec py-6">No request with this key in this time.</p>
        ) : (
          <>
            <StackedBars
              title=""
              height={150}
              format={tokens}
              ticks={ticks}
              buckets={at.map((key, i) => ({
                key,
                label: `${name(key)}: ${names.map((n, k) => `${n} ${tokens(series[k]?.[i])}`).join(", ") || "nothing"}`,
                values: series.map((one) => one[i] ?? 0),
              }))}
            />
            <div className="sm mt-3 flex flex-wrap gap-x-4 gap-y-1">
              {names.map((n, i) => (
                <LegendItem key={n} color={seriesColors[i % seriesColors.length]!}>
                  <span className="[overflow-wrap:anywhere]">{n}</span> <span className="num">{tokens(sums[i])}</span>
                </LegendItem>
              ))}
            </div>
          </>
        )}
      </div>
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

const kinds: Record<string, string> = { sdk: "SDK", script: "Script", automation: "Automation", coding_agent: "Coding agent", chat_app: "Chat app", chat: "Chat app", editor: "Editor" };

function Seen({ row }: { row: Row }) {
  const now = useNow();
  const times = useTimes();
  const query = usePrograms(row.id, true);
  const columns: Column<Program>[] = [
    {
      id: "app",
      head: "App",
      cell: (p) => (
        <>
          <span className="b [overflow-wrap:anywhere]">{p.app === "(not recorded)" ? "Not recorded" : appWord(p.app)}</span> <span className="num dim text-[12px]">{p.app_version}</span>
          <span className="sm dim block">{Object.hasOwn(kinds, p.app_kind) ? kinds[p.app_kind] : p.app_kind === "unknown" ? "Not recognised" : ""}</span>
          <span className="sm dim mo">Last seen {times.ago(p.last_seen, now)}</span>
        </>
      ),
    },
    { id: "first", head: "First seen", wide: true, cell: (p) => <span className="sec">{times.date(p.first_seen, now)}</span> },
    { id: "last", head: "Last seen", wide: true, cell: (p) => <span className="sec">{times.ago(p.last_seen, now)}</span> },
    { id: "requests", head: "Requests", right: true, wide: true, sort: (p) => p.requests, cell: (p) => count(p.requests) },
    { id: "tokens", head: "Tokens", right: true, sort: (p) => tokensOf(p), cell: (p) => tokens(tokensOf(p)) },
    { id: "cost", head: "List price", right: true, wide: true, cell: (p) => money(p.cost_usd) },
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
