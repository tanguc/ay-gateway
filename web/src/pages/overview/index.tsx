import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { useLocation } from "wouter";
import { type Account, leftOf, limitOf, noLimit, runsOut, useAccounts } from "@/api/accounts";
import { part } from "@/api/client";
import { isCode, say } from "@/api/errors";
import { pauseAllKeys, resumeAllKeys, startRules, useConfigFile, useGateway, useReadAgain, whereBroken } from "@/api/gateway";
import { type KeyList, type UnnamedKey, useKeys } from "@/api/keys";
import { useLive } from "@/api/live";
import { useCan, useMe, useNoOwner } from "@/api/session";
import { useConfirmed } from "@/confirm";
import { tokensOf, type UsageStats, useForecast, useStats } from "@/api/usage";
import { BrokenFile, EveryKeyEverywhere, NobodyGetsIn } from "@/components/drawings";
import { Down } from "@/components/down";
import { Button, ButtonLink, TextButton, TextLink } from "@/components/ui/button";
import { Card, Fact, Facts, Row } from "@/components/ui/card";
import { Meter } from "@/components/ui/charts";
import { copyText } from "@/components/ui/copy";
import { Left, Seen } from "@/components/ui/limit";
import { Skeleton } from "@/components/ui/skeleton";
import { Loaded, useSlow } from "@/components/ui/states";
import { Shape, Status, type Tone } from "@/components/ui/status";
import { type Column, Table } from "@/components/ui/table";
import { cn } from "@/lib/cn";
import { count, longSpan, money, ms, partOf, plural, span, tokens, useNow, useTimes } from "@/lib/format";
import { toast } from "@/lib/toast";
import { app, isNameless, keyCode, provider, shortKeyName } from "@/lib/words";
import { LabelDialog } from "@/pages/keys/label";
import { PutBackDialog, useCheckAgain, useMayPutBack } from "@/shell/broken";
import { Page, useLocked } from "@/shell/page";
import { openAsk } from "@/shell/state";
import { accountPage, needsYou } from "./attention";
import { Today } from "./today";
import "./overview.css";

export default function Overview() {
  const can = useCan();
  const now = useNow();
  const times = useTimes();
  const readAgain = useReadAgain();
  const client = useQueryClient();
  const file = useConfigFile();
  const keys = useKeys(can("keys"));
  const accounts = useAccounts(can("accounts"));
  const today = times.dayKey(now);
  const usage = useStats({ group_by: "consumer", from: today, to: today, bucket: "hour", top: 30 }, { enabled: can("usage") && times.ready, every: 60_000 });

  const asked = [can("keys") && keys, can("accounts") && accounts, can("usage") && times.ready && usage].filter((q) => !!q);
  const down = asked.some((q) => isCode(q.error, "unreachable"));
  const waiting = asked.some((q) => q.isPending);
  const slow = useSlow(waiting);

  const refresh = async () => {
    await readAgain();
    // nothing came back: the page says so itself
    if (client.getQueryCache().getAll().some((q) => isCode(q.state.error, "unreachable"))) return;
    toast(`Updated at ${times.clock(new Date())}`);
  };

  const again = (
    <Button icon="renew" onClick={refresh}>
      Refresh
    </Button>
  );

  if (down) {
    return (
      <Page title="Overview" sub="Not connected" banner={false} actions={again}>
        <Down onRetry={() => void readAgain()} lastAnswer={Math.max(0, ...asked.map((q) => q.dataUpdatedAt))} />
      </Page>
    );
  }
  if (waiting) {
    return (
      <Page title="Overview" sub={slow ? "Getting your numbers" : times.full(now)} banner={false}>
        {slow && <Loading />}
      </Page>
    );
  }

  const limits = keys.data?.limits;
  const stopped = limits === "unlimited" || limits === "closed" || limits === "refused";
  const isNew = accounts.data?.length === 0 && keys.data?.consumers.length === 0;
  if (isNew && !file.broken && limits !== "closed" && limits !== "refused") {
    return (
      <Page title="Overview" sub="Your gateway runs. Nothing uses it yet." banner={false} actions={again}>
        <FirstSteps />
      </Page>
    );
  }

  return (
    <Page
      title="Overview"
      sub={times.full(now)}
      banner={false}
      actions={again}
    >
      {limits === "unlimited" && <RulesStopped />}
      {(limits === "closed" || limits === "refused") && <RulesOff refused={limits === "refused"} />}
      {file.broken && <FileBroken />}
      {!stopped && (
        <>
          <NeedsYou accounts={accounts.data} keys={keys.data} usage={usage.data} />
          {can("usage") && (
            <>
              <RightNow />
              <Today query={usage} day={today} />
            </>
          )}
          <div className="ov2">
            {can("accounts") && (
              <Card title="Accounts, closest to a limit first" action={<TextLink to="/accounts" className="sec">All accounts</TextLink>}>
                <Loaded what="The accounts" query={accounts}>
                  {(all) => <Limits accounts={all} />}
                </Loaded>
              </Card>
            )}
            {can("usage") && (
              <Card title="Busiest keys today" action={can("keys") && <TextLink to="/keys" className="sec">All keys</TextLink>}>
                <Loaded what="Usage" query={usage}>
                  {(stats) => <Busiest stats={stats} keys={keys.data} />}
                </Loaded>
                <Apps day={today} />
              </Card>
            )}
          </div>
        </>
      )}
      <Gateway keys={keys.data} accounts={accounts.data} broken={file.broken} stopped={stopped} />
    </Page>
  );
}

const cannotStart: Record<string, string> = {
  plugin_missing: "The plugin account-scope is not installed on the gateway's machine, so the rules can't start from here.",
  config_broken: "The config file is broken. Correct it first.",
  invalid_rules: "The rules in the config file are not valid. Correct them there, the log says what is wrong.",
};

/** Since when the rules are off, and how many requests went through meanwhile */
function Since() {
  const times = useTimes();
  const rules = useGateway().data?.rules;
  if (!rules?.since) return null;
  const went = rules.unchecked_requests;
  return (
    <p className="sec">
      {rules.since_exact === false ? "At least since" : "Since"} {times.moment(rules.since)}.{went != null && ` ${plural(went, "request")} got through without a check.`}
    </p>
  );
}

/** Starts the rules, pauses or resumes all keys. The gateway says which of them a person may do */
function RuleButtons({ start, pause }: { start: string; pause?: boolean }) {
  const can = useCan();
  const locked = useLocked();
  const [, go] = useLocation();
  const readAgain = useReadAgain();
  const gateway = useGateway();
  const starting = useConfirmed({ title: "Start the access rules?", button: "Start them" });
  const pausing = useConfirmed({ title: "Pause all keys? Every request is refused until you let them work again.", button: "Pause all keys" });
  const resuming = useConfirmed({ title: "Let all keys work again?", button: "Let them work" });
  const [problem, setProblem] = useState("");
  const rules = gateway.data?.rules;
  const paused = gateway.data?.paused;
  const again = () => readAgain("gateway", "keys", "accounts", "history");
  const run = async (c: typeof starting, send: () => Promise<unknown>, done: string) => {
    if (c.busy) return;
    setProblem("");
    try {
      if (!(await c.run(send))) return;
      toast(done);
    } catch (e) {
      // the listener has to start again first: Settings has the box for it
      if (isCode(e, "restart_needed")) return go("/settings?restart");
      if (isCode(e, "rules_running", "already_paused", "not_paused")) return;
      setProblem(say(e, { ...cannotStart, not_applied: "The gateway could not start the rules and took the change back. The log says why." }));
    } finally {
      void again();
    }
  };
  const mayStart = can("settings", "change") && !locked;
  const mayPause = can("keys", "change");
  const why = rules && rules.can_start === false ? (cannotStart[rules.cannot_start ?? ""] ?? "The rules can't start from here. The log says why.") : "";
  return (
    <>
      {(why || problem) && (
        <p className="sm bad" role={problem ? "alert" : undefined}>
          {problem || why}
        </p>
      )}
      <div className="mt-1 flex flex-wrap gap-2">
        {mayStart && rules && !why && (
          <Button variant="primary" busy={starting.busy} onClick={() => void run(starting, startRules, "The access rules run again")}>
            {start}
          </Button>
        )}
        {pause &&
          mayPause &&
          rules &&
          (paused ? (
            <Button busy={resuming.busy} onClick={() => void run(resuming, resumeAllKeys, "All keys work again")}>
              Let the keys work again
            </Button>
          ) : (
            <Button busy={pausing.busy} onClick={() => void run(pausing, pauseAllKeys, "All keys are paused")}>
              Pause all keys
            </Button>
          ))}
        <OpenLog plain={mayStart && !!rules && !why} />
      </div>
    </>
  );
}

function RulesStopped() {
  const { paused, rules } = useGateway().data ?? {};
  // not_set_up: they are off and the config has no rule that they would enforce
  const never = rules?.state === "not_set_up";
  return (
    <section className="card rl" role="alert">
      <div className="flex min-w-0 flex-[1_1_440px] flex-col gap-2.5">
        <h2 className="big warn">{paused ? (never ? "The access rules are not set up" : "The access rules have stopped") : "Every key reaches every account"}</h2>
        <p className="max-w-[560px] text-[15px]/[22px]">
          {paused
            ? "All keys are paused, so no request gets through right now. Without the pause, nothing would limit a key."
            : never
              ? "The access rules are not set up. Requests work, but nothing limits a key."
              : "The access rules have stopped. Requests still work, but nothing limits a key any more."}
        </p>
        <Since />
        <RuleButtons start="Start the rules" pause />
      </div>
      <EveryKeyEverywhere />
    </section>
  );
}

function RulesOff({ refused }: { refused: boolean }) {
  return (
    <section className="card rl" role="alert">
      <div className="flex min-w-0 flex-[1_1_440px] flex-col gap-2.5">
        <h2 className="big bad">Nobody gets in</h2>
        <p className="max-w-[560px] text-[15px]/[22px]">
          {refused
            ? "The access rules in the config file are not valid, so the gateway turns every request away."
            : "This gateway only answers with access rules, and they are switched off. No request reaches it."}
        </p>
        <Since />
        {refused ? (
          <>
            <p className="sec">
              Undo the last change under <span className="num">plugins.configs.account-scope</span> in the config file.
            </p>
            <div className="mt-1 flex flex-wrap gap-2">
              <OpenLog />
            </div>
          </>
        ) : (
          <RuleButtons start="Switch the rules on" />
        )}
      </div>
      <NobodyGetsIn />
    </section>
  );
}

/** plain: another button of the banner is the main one */
function OpenLog({ plain }: { plain?: boolean }) {
  const can = useCan();
  if (!can("logs")) return null;
  return (
    <ButtonLink to="/logs?tab=gateway" variant={plain ? "ghost" : "primary"}>
      Open the log
    </ButtonLink>
  );
}

function FileBroken() {
  const mayAsk = useCan()("ask", "use");
  const [open, setOpen] = useState(false);
  const file = useConfigFile();
  const check = useCheckAgain();
  const may = useMayPutBack();
  return (
    <section className="card rl" role="alert">
      <div className="flex min-w-0 flex-[1_1_440px] flex-col gap-2.5">
        <h2 className="big">The config file is broken</h2>
        <p className="max-w-[560px] text-[15px]/[22px]">Your keys keep working. The gateway runs on the settings from before this edit.</p>
        <p className="sec">
          <span className="b text-foreground">{whereBroken(file.data?.problem)}</span>
          {file.data?.problem?.reason && (
            <>
              <br />
              {file.data.problem.reason}
            </>
          )}
        </p>
        <div className="mt-1 flex flex-wrap gap-2">
          {may && (
            <Button variant="primary" onClick={() => setOpen(true)}>
              Put back the running settings
            </Button>
          )}
          {mayAsk && (
            <Button icon="spark" onClick={() => openAsk("What is wrong with the config file?")}>
              Ask AI to correct it
            </Button>
          )}
          <Button variant="ghost" onClick={check}>
            I corrected the file, check again
          </Button>
        </div>
      </div>
      <BrokenFile />
      {open && <PutBackDialog onClose={() => setOpen(false)} />}
    </section>
  );
}

function NeedsYou({ accounts, keys, usage }: { accounts?: Account[]; keys?: KeyList; usage?: UsageStats }) {
  const times = useTimes();
  const now = useNow();
  const forecast = useForecast(useCan()("usage") && !!accounts);
  const all = needsYou({ accounts, keys, refused: usage?.groups, forecasts: forecast.data, times, now });
  if (!accounts && !keys) return null;
  if (!all.length) {
    return (
      <Card label="Needs you" pad>
        <Status tone="ok">
          <span className="b">Nothing needs you</span>
        </Status>
      </Card>
    );
  }
  // one orange button on the page
  const main = all.findIndex((one) => one.main);
  return (
    <Card title={plural(all.length, "thing needs you", "things need you")}>
      {all.map((one, i) => (
        <Row key={one.id} className="at">
          <span className="flex w-[18px] justify-center">
            <Shape tone={one.tone} />
          </span>
          <div className="min-w-0 flex-[1_1_260px]">
            <h3>{one.title}</h3>
            <p className="sec">{one.text}</p>
          </div>
          <ButtonLink small to={one.to} variant={i === main ? "primary" : "default"}>
            {one.button}
          </ButtonLink>
        </Row>
      ))}
    </Card>
  );
}

const liveWords: Record<string, { tone: Tone; text: string }> = {
  live: { tone: "ok", text: "Last 5 minutes" },
  connecting: { tone: "soon", text: "Connecting" },
  again: { tone: "soon", text: "Connecting again, these are the last numbers" },
  stopped: { tone: "out", text: "Not available" },
};

function RightNow() {
  const live = useLive();
  const one = liveWords[live.state]!;
  const n = live.usage?.totals.recent;
  const facts: [string, string][] = [
    ["Requests", count(n?.requests ?? 0)],
    ["Failed", count(n?.failed ?? 0)],
    ["Refused", count(n?.refused ?? 0)],
    ["Tokens", tokens(n ? tokensOf(n) : 0)],
    ["Cache reads", tokens(n?.cache_read_tokens ?? 0)],
    ["List price", money(n?.cost_usd ?? 0)],
  ];
  return (
    <Card pad label="Right now">
      <div className="mb-3 flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
        <h2>Right now</h2>
        <Status tone={one.tone} className="sec">
          {one.text}
        </Status>
        <span className="grow" />
        <TextLink to="/usage/live" className="sec">
          Live view
        </TextLink>
      </div>
      <dl className="flex flex-wrap gap-x-5 gap-y-3">
        {facts.map(([name, value]) => (
          <div key={name} className="flex-[1_1_90px]">
            <dt className="sm dim">{name}</dt>
            <dd className="num b text-[17px]/6">{live.usage ? value : "-"}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

const lowest = (a: Account) => Math.min(leftOf(a, "5h") ?? 101, leftOf(a, "week") ?? 101);
// what answers nothing at all comes before what is close to that
const order = (a: Account) => (a.state === "plan_ended" ? -2 : a.state === "limit_reached" ? -1 : lowest(a));

function LeftNow({ a, window }: { a: Account; window: "5h" | "week" }) {
  return (
    <>
      <Left left={leftOf(a, window)} none={noLimit(a)} />
      <Seen at={leftOf(a, window) === null ? undefined : limitOf(a, window)?.seen_at} />
    </>
  );
}

function Limits({ accounts }: { accounts: Account[] }) {
  const times = useTimes();
  const now = useNow();
  const forecasts = useForecast(useCan()("usage")).data;
  const rows = accounts
    .filter((a) => a.enabled && (a.limits.length || order(a) < 0))
    .sort((a, b) => order(a) - order(b))
    .slice(0, 5);
  if (!rows.length) return <p className="sec px-card pb-5">No account has a limit the gateway knows of yet. It learns them from the first answers.</p>;
  const columns: Column<Account>[] = [
    {
      id: "name",
      head: "Account",
      width: 30,
      sort: (a) => a.name,
      cell: (a) => (
        <>
          <TextLink to={accountPage(a.id)} className="[overflow-wrap:anywhere]">
            {a.name}
          </TextLink>
          <br />
          <span className="sm dim">
            {provider(a.provider)}
            {a.plan && `, ${a.plan}`}
          </span>
        </>
      ),
    },
    { id: "five", head: "5 hours left", width: 18, wide: true, sort: (a) => leftOf(a, "5h") ?? -1, cell: (a) => <LeftNow a={a} window="5h" /> },
    { id: "week", head: "Week left", width: 18, sort: (a) => leftOf(a, "week") ?? -1, cell: (a) => <LeftNow a={a} window="week" /> },
    {
      id: "then",
      head: "Then",
      width: 24,
      sort: (a) => order(a) < 0 ? order(a) : runsOut(a, forecasts, now)?.at ?? Infinity,
      className: "sm thn",
      cell: (a) => {
        if (a.state === "plan_ended") return <span className="bad b">Plan ended</span>;
        if (a.state === "limit_reached") {
          const again = times.until(a.until, now);
          return (
            <span className="low b">
              Limit reached
              {again && (
                <>
                  <br />
                  works {again}
                </>
              )}
            </span>
          );
        }
        const window = (leftOf(a, "week") ?? 101) <= (leftOf(a, "5h") ?? 101) ? "week" : "5h";
        const end = runsOut(a, forecasts, now);
        const low = !!end || lowest(a) < 10;
        const resets = times.until(limitOf(a, window)?.resets_at, now);
        return (
          <span className={low ? "low b" : "sec"}>
            {end ? `Out in ${span((end.at - now.getTime()) / 1000)}` : low ? "Running out" : "Lasts"}
            {resets && (
              <>
                <br />
                resets {resets}
              </>
            )}
          </span>
        );
      },
    },
    { id: "keys", head: "Keys", width: 10, right: true, wide: true, sort: (a) => a.used_by?.consumers.length ?? -1, cell: (a) => (a.used_by ? count(a.used_by.consumers.length) : "") },
  ];
  return <Table label="Accounts close to a limit" rows={rows} rowKey={(a) => a.id} columns={columns} />;
}

function Busiest({ stats, keys }: { stats: UsageStats; keys?: KeyList }) {
  const can = useCan();
  const locked = useLocked();
  const noOwner = useNoOwner();
  const [naming, setNaming] = useState<UnnamedKey | null>(null);
  const rows = stats.groups.filter((g) => g.requests > 0 && !g.consumer?.startsWith("(")).slice(0, 6);
  const most = Math.max(0, ...rows.map(tokensOf));
  if (!rows.length) return <p className="sec px-card pb-5">No key was used today.</p>;
  return (
    <>
      {rows.map((g) => {
        const id = g.consumer ?? "";
        const code = keyCode(id);
        // a key that is gone has no page, and nothing to give a name to
        const key = keys?.unnamed_list.find((k) => (k.usage_name || `unnamed:${k.fingerprint}`) === id);
        const page = can("keys") && (key || !/[:#]/.test(id));
        const mayName = !!key && isNameless(id) && can("keys", "change") && !(key.ask_ai && noOwner);
        return (
          <Row key={id} className="bz">
            <span className="flex w-[136px] shrink-0 flex-col phone:w-[112px]">
              <span className="b truncate" title={shortKeyName(id)}>
                {page ? <TextLink to={`/keys/${part(id)}`}>{shortKeyName(id)}</TextLink> : shortKeyName(id)}
                {mayName && <span className="num dim text-[12px] font-normal"> {code}</span>}
              </span>
              {mayName ? (
                <TextButton className="sm self-start underline" aria-label={`Give the key ${code} a name`} onClick={() => !locked && setNaming(key)}>
                  Give it a name
                </TextButton>
              ) : (
                code && <span className="num dim text-[12px]/4">{code}</span>
              )}
            </span>
            <Meter value={tokensOf(g)} of={most} />
            <span className="num w-[52px] shrink-0 text-right">{tokens(tokensOf(g))}</span>
            <span className="sm dim hm w-[92px] shrink-0 text-right">{plural(g.requests, "request")}</span>
          </Row>
        );
      })}
      {naming && <LabelDialog of={naming} onClose={() => setNaming(null)} />}
    </>
  );
}

function Apps({ day }: { day: string }) {
  const { data } = useStats({ group_by: "app", from: day, to: day, top: 4 }, { every: 300_000 });
  if (!data?.groups.length) return null;
  const parts = data.groups
    .map((g) => ({ name: app(g.app ?? ""), value: tokensOf(g) }))
    .filter((one) => one.value > 0)
    .sort((a, b) => b.value - a.value);
  const rest = data.rest ? tokensOf(data.rest) : 0;
  if (rest > 0) parts.push({ name: plural(data.rest!.groups, "other app"), value: rest });
  const all = tokensOf(data.totals);
  if (!all) return null;
  return (
    <div className="border-t border-border px-card pt-3 pb-3.5">
      <div className="mb-1.5 flex gap-3">
        <h3 className="grow">Apps today, by tokens</h3>
        <TextLink to="/usage?by=app" className="sm sec">
          See all
        </TextLink>
      </div>
      <ul>
        {parts.map((one) => (
          <li key={one.name} className="flex items-center gap-3 py-1">
            <span className="w-[124px] shrink-0 truncate phone:w-[104px]" title={one.name}>
              {one.name}
            </span>
            <Meter value={one.value} of={all} />
            <span className="num w-[64px] shrink-0 text-right">{partOf(one.value, all)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

type GatewayProps = { keys?: KeyList; accounts?: Account[]; broken: boolean; stopped: boolean };

function Gateway({ keys, accounts, broken, stopped }: GatewayProps) {
  const me = useMe();
  const now = useNow();
  const { data } = useGateway();
  const [tone, word, note]: [Tone, string, string] = stopped
    ? ["out", "Not running", "see above"]
    : broken
      ? ["look", "File is broken", "the old rules still work"]
      : ["ok", "Running", [keys && plural(keys.consumers.length + keys.unnamed_list.length, "key"), accounts && plural(accounts.length, "account")].filter(Boolean).join(", ")];
  return (
    <Card pad label="Gateway">
      <Facts>
        <Fact name="Gateway" note={data?.started_at && `for ${longSpan((now.getTime() - Date.parse(data.started_at)) / 1000)}`}>
          <Status tone="ok">Running</Status>
        </Fact>
        <Fact name="Address">
          <span className="num [overflow-wrap:anywhere]">{data?.address?.replace(/^https?:\/\//, "") ?? location.host}</span>
        </Fact>
        {keys && (
          <Fact name="Access rules" note={note}>
            <Status tone={tone}>{word}</Status>
          </Fact>
        )}
        {data?.added_ms_p95 != null && (
          <Fact name="Time it adds" note="95 of 100 requests">
            <span className="num">{ms(data.added_ms_p95)}</span>
          </Fact>
        )}
        <Fact name="Version">
          <span className="num">{me?.version}</span>
        </Fact>
      </Facts>
    </Card>
  );
}

function Step({ n, on, title, children, action }: { n: number; on?: boolean; title: string; children: ReactNode; action: ReactNode }) {
  return (
    <li className="rowb flex-wrap items-start py-5">
      <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full border-2 font-extrabold", on ? "border-primary" : "border-border")}>{n}</span>
      <div className="flex-[1_1_260px]">
        <h3 className="text-[16px]">{title}</h3>
        <p className="sec">{children}</p>
      </div>
      {action}
    </li>
  );
}

function FirstSteps() {
  const { data } = useGateway();
  const address = data?.address ?? location.origin;
  return (
    <section className="card">
      <div className="px-card pt-7 pb-5">
        <h2 className="big">Three steps to the first answer</h2>
      </div>
      <ol>
        <Step n={1} on title="Sign in to an account" action={<ButtonLink to="/accounts?add" variant="primary">Add an account</ButtonLink>}>
          Claude, Codex, Copilot, or a provider key you bought.
        </Step>
        <Step n={2} title="Make a key" action={<Button disabled>New key</Button>}>
          One for each app or person. You choose which accounts it may use.
        </Step>
        <Step
          n={3}
          title="Put the address in your app"
          action={
            <Button icon="copy" onClick={() => void copyText(address)}>
              Copy address
            </Button>
          }
        >
          Use <span className="num">{address}</span> with that key. Its numbers show up here.
        </Step>
      </ol>
    </section>
  );
}

const heights = [20, 12, 10, 8, 8, 10, 22, 48, 70, 96, 120, 110, 64, 88, 126, 140, 118, 90, 60, 44, 52, 60, 40, 26];

function Loading() {
  return (
    <>
      <p className="vh" role="status">
        Getting your numbers
      </p>
      <section className="card pad flex flex-col gap-5.5">
        <Skeleton width={180} height={18} />
        {[220, 260, 240].map((width, i) => (
          <div key={width} className="flex items-center gap-4">
            <Skeleton width={18} height={18} />
            <div className="flex grow flex-col gap-2">
              <Skeleton width={width} height={12} className="max-w-full" />
              <Skeleton width={["62%", "70%", "48%"][i]} height={10} />
            </div>
            <Skeleton width={104} height={28} className="phone:hidden" />
          </div>
        ))}
      </section>
      <section className="card pad flex flex-col gap-6.5">
        <div className="grid grid-cols-4 gap-6">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex flex-col gap-2">
              <Skeleton width="60%" height={10} />
              <Skeleton width="80%" height={24} />
            </div>
          ))}
        </div>
        <div className="flex h-[170px] items-end gap-2 phone:gap-1">
          {heights.map((height, i) => (
            <Skeleton key={i} height={height} className="flex-1" />
          ))}
        </div>
      </section>
    </>
  );
}

