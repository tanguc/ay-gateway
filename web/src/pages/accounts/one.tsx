import { type ReactNode, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { type Account, leftOf, limitOf, useAccounts } from "@/api/accounts";
import { part } from "@/api/client";
import { say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { useCan, useNoOwner } from "@/api/session";
import { tokensOf, useStats } from "@/api/usage";
import { Icon } from "@/components/icon";
import { Button, ButtonLink, TextLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/choice";
import { Dialog } from "@/components/ui/dialog";
import { SearchInput } from "@/components/ui/field";
import { LimitBar, Seen, tone } from "@/components/ui/limit";
import { Note } from "@/components/ui/note";
import { Failed, Loaded, NotAllowed, State } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { type Column, Table } from "@/components/ui/table";
import { useConfirmed } from "@/confirm";
import { cn } from "@/lib/cn";
import { ms, percent, plural, span, tokens, useNow, useTimes } from "@/lib/format";
import { toast } from "@/lib/toast";
import { limitNotKnown, list as wordList, provider } from "@/lib/words";
import { Page, useLocked } from "@/shell/page";
import { useAudit } from "@/api/audit";
import { type Forecast, useForecast } from "@/api/usage";
import {
  askModelsAgain,
  type BoughtKey,
  changeBought,
  changePlan,
  type SignInStart,
  signInAgain,
  switchAccount,
  useLimitHistory,
  usePlanModels,
  useSettings,
} from "./api";
import { Edit, KeyDialog, Remove, Test, TurnOff } from "./dialogs";
import { SignInSteps } from "./flow";
import { refusals } from "./form";
import {
  type After,
  billingOf,
  boughtModels,
  goesOn,
  historyOf,
  kindOf,
  type ModelRow,
  modelNote,
  nowOf,
  planEnded,
  planModels,
  rankName,
  rankOf,
  runsOut,
  safeLink,
  speaks,
  startsAgain,
  thenWhat,
  wantsVerification,
  weekBars,
  without,
} from "./logic";

type Open = { at: "off" } | { at: "remove" } | { at: "test" } | { at: "edit" } | { at: "key"; key?: BoughtKey } | { at: "sign"; start: SignInStart } | null;

export function AccountPage() {
  const can = useCan();
  const query = new URLSearchParams(useSearch());
  const id = query.get("id") ?? "";
  const accounts = useAccounts(can("accounts"));
  const a = accounts.data?.find((one) => one.id === id || one.account_ids.includes(id));
  if (a) return <One key={a.id} a={a} all={accounts.data!} stale={accounts.isError} signIn={query.has("signin")} />;
  return (
    <Page title="Account" back={{ to: "/accounts", label: "Accounts" }}>
      <Card>
        {!can("accounts") ? (
          <NotAllowed what="Your role does not show accounts" />
        ) : (
          <Loaded what="The account" query={accounts}>
            {() => (
              <State icon="acct" title="This account is not here" action={<ButtonLink to="/accounts">All accounts</ButtonLink>}>
                Someone may have removed it, or the address is not whole.
              </State>
            )}
          </Loaded>
        )}
      </Card>
    </Page>
  );
}

function One({ a, all, stale, signIn }: { a: Account; all: Account[]; stale: boolean; signIn: boolean }) {
  const can = useCan();
  const now = useNow();
  const times = useTimes();
  const locked = useLocked();
  const [, go] = useLocation();
  const readAgain = useReadAgain();
  const [open, setOpen] = useState<Open>(null);
  const [problem, setProblem] = useState("");
  const forecast = useForecast(can("usage"));
  // what answers for Ask AI reads everybody's questions, so its accounts are for owners
  const ownersOnly = useNoOwner() && !!a.ask_ai;
  const change = can("accounts", "change") && !ownersOnly;
  const mayRemove = can("accounts", "remove") && !ownersOnly;
  // a test changes nothing, so it stays with the role
  const mayTest = can("accounts", "change");
  const signing = useConfirmed({ title: `Sign in ${a.name} again`, button: "Next" });
  const turning = useConfirmed({ title: `Turn on ${a.name}`, button: "Turn it on" });
  const state = nowOf(a, forecast.data, times, now);
  const after = without(a, all);
  const out = a.state === "needs_sign_in" && a.enabled;
  const canSignIn = change && a.kind === "plan" && a.can_sign_in !== false;

  const close = () => setOpen(null);
  const guard = async (what: () => Promise<unknown>, own?: Record<string, string>) => {
    setProblem("");
    try {
      await what();
    } catch (e) {
      setProblem(say(e, own));
    }
  };
  const signInNow = () =>
    guard(
      async () => {
        const start = await signing.run(() => signInAgain(a));
        if (start) setOpen({ at: "sign", start });
      },
      {
        sign_in_elsewhere: `${provider(a.provider)} accounts can't sign in from here. Add the account again.`,
        no_google_client: "The gateway has no Google sign-in set up. Its config file needs one first.",
      },
    );
  const turnOn = () =>
    guard(async () => {
      if (!(await turning.run(() => switchAccount(a, true)))) return;
      toast(`${a.name} is on again`);
      await readAgain("accounts");
    });

  const test = (variant?: "primary") =>
    mayTest && (
      <Button onClick={() => setOpen({ at: "test" })} variant={variant}>
        Test
      </Button>
    );
  const again = canSignIn && (
    <Button variant="primary" icon="renew" busy={signing.busy} onClick={signInNow}>
      Sign in again
    </Button>
  );
  const flip = change && (a.enabled ? <Button onClick={() => setOpen({ at: "off" })}>Turn off</Button> : <Button busy={turning.busy} onClick={turnOn}>Turn on</Button>);
  const remove = (variant: "ghost" | "danger") =>
    mayRemove && (
      <Button variant={variant} onClick={() => setOpen({ at: "remove" })}>
        Remove
      </Button>
    );

  return (
    <Page
      title={a.name}
      sub={kindOf(a)}
      mark={<Status tone={state.tone}>{state.text}</Status>}
      back={{ to: "/accounts", label: "Accounts" }}
      locks
      main={
        (mayTest || mayRemove) && (
          <>
            <span className="contents phone:hidden">
              {remove("ghost")}
              {flip}
              {test()}
              {out && again}
            </span>
            <span className="hidden phone:contents">
              {remove("danger")}
              {flip}
              {(out && again) || test("primary")}
            </span>
          </>
        )
      }
    >
      {a.ask_ai && (
        <Note onPage tone="look" title="Ask AI runs on it" role="status">
          {ownersOnly
            ? "What answers here reads everybody's questions. So only an owner changes this account: its name and note, its keys, where they go, its group, and whether it is on."
            : "The key Ask AI answers with reaches this account. What answers here reads everybody's questions."}
        </Note>
      )}
      {problem && (
        <Note tone="out" role="alert" onPage>
          {problem}
        </Note>
      )}
      {stale && (
        <Note tone="out" role="status" onPage action={<Button small onClick={() => void readAgain("accounts")}>Try now</Button>}>
          The gateway does not answer. These are its last numbers.
        </Note>
      )}
      {signIn && out && again && !open && !locked && (
        <Note
          onPage
          tone="look"
          title="Sign in again to use this account"
          action={
            <Button small variant="primary" busy={signing.busy} onClick={signInNow}>
              Start
            </Button>
          }
        >
          It keeps its name, keys and settings.
        </Note>
      )}
      {!(signIn && out && again) && <Warning a={a} after={after} forecasts={forecast.data} />}
      <div className="kd">
        <div className="stk">
          {a.kind === "bought_key" ? <Keys a={a} onKey={(key) => setOpen({ at: "key", key })} may={change} /> : <Limits a={a} forecasts={forecast.data} />}
          {a.used_by && <UsedBy a={a} after={after} />}
          <Models a={a} may={change} mayAsk={mayTest} />
        </div>
        <div className="stk">
          <About a={a} onEdit={change ? () => setOpen({ at: "edit" }) : undefined} />
          {can("usage") && <Today a={a} />}
          {can("history") && <History a={a} />}
        </div>
      </div>

      {open?.at === "off" && <TurnOff a={a} after={after} onClose={close} />}
      {open?.at === "remove" && (
        <Remove
          a={a}
          after={after}
          onClose={close}
          onOff={a.enabled && change ? () => setOpen({ at: "off" }) : undefined}
          onDone={() => go("/accounts", { replace: true })}
        />
      )}
      {open?.at === "test" && <Test a={a} onClose={close} />}
      {open?.at === "edit" && <Edit a={a} all={all} onClose={close} />}
      {open?.at === "key" && <KeyDialog a={a} old={open.key} onClose={close} />}
      {open?.at === "sign" && (
        <Dialog title={`Sign in ${a.name} again`} width={500} stay onClose={close}>
          <SignInSteps
            start={open.start}
            note="It keeps its name, keys and settings."
            back="Cancel"
            next={open.start.device ? "I have done it" : "Finish"}
            onBack={close}
            onDone={() => {
              close();
              toast(`${a.name} works again`);
              if (signIn) go(`/accounts/one?id=${part(a.id)}`, { replace: true });
              void readAgain("accounts", "accounts-models", "accounts-settings", "forecast");
            }}
          />
        </Dialog>
      )}
    </Page>
  );
}

function Warning({ a, after, forecasts }: { a: Account; after: After[]; forecasts?: Forecast[] }) {
  const now = useNow();
  const times = useTimes();
  const known = !!a.used_by;
  const note = (tone: "paused" | "out" | "full" | "soon", title: string, text?: ReactNode) => (
    <Note tone={tone} title={title} onPage>
      {text}
    </Note>
  );
  if (!a.enabled) return note("paused", "Turned off. The gateway does not spend it.", a.kind === "plan" ? "It stays signed in." : "The keys you bought stay saved.");
  const until = a.until ? times.moment(a.until, now) : "";
  if (a.state === "needs_sign_in") return note("out", "Signed out", known ? `${thenWhat(after, "")} Only you can sign in.` : "Only a person can sign in again.");
  if (a.state === "needs_verification") {
    const link = safeLink(a.verify_url ?? "");
    return note(
      "out",
      "Google wants this account verified",
      <>
        {wantsVerification(a, times, now)}{" "}
        {link && (
          <a className="lnk b" href={link.href} target="_blank" rel="noopener noreferrer">
            Verify at Google
          </a>
        )}
      </>,
    );
  }
  if (a.state === "plan_ended") {
    const bill = billingOf(a);
    return note(
      "out",
      "Plan ended",
      <>
        {planEnded(a, times, now)}{" "}
        {bill && (
          <a className="lnk b" href={bill.href} target="_blank" rel="noopener noreferrer">
            {bill.text}
          </a>
        )}
      </>,
    );
  }
  if (a.state === "error") return note("out", "It does not work", known ? thenWhat(after, "") : "Test it to see what the provider says.");
  if (a.state === "limit_reached") return note("full", until ? `Limit reached until ${until}` : "Limit reached", known ? thenWhat(after, " until then") : undefined);
  if (a.state === "resting") return note("soon", until ? `It rests until ${until}` : "It rests for a moment", "The provider asked for a break. The gateway takes other accounts until then.");
  const end = runsOut(a, forecasts, now);
  if (!end) return null;
  const early = (end.resets - end.at) / 1000;
  const title = `Runs out in ${span((end.at - now.getTime()) / 1000)}${early > 0 ? `, ${span(early)} before ${end.week ? "the week" : "its 5 hours"} ${end.week ? "starts" : "start"} again` : ""}`;
  return (
    <Note onPage>
      <Icon name="clock" className="text-primary" />
      <div>
        <p className="b">{title}</p>
        {known && <p className="sec">{thenWhat(after, " then")}</p>}
      </div>
    </Note>
  );
}

function Limits({ a, forecasts }: { a: Account; forecasts?: Forecast[] }) {
  const can = useCan();
  const now = useNow();
  const times = useTimes();
  const end = runsOut(a, forecasts, now);
  const windows = (["5h", "week"] as const).map((window) => ({ window, left: leftOf(a, window) })).filter((w) => w.left !== null);
  if (!windows.length) {
    return (
      <Card title="Limits" pad>
        <p className="sec">
          {a.state === "plan_ended"
            ? "The plan of this account has ended, so it has no limits now."
            : a.provider === "antigravity"
            ? "The gateway asks Google for the limits. There was no answer yet."
            : a.provider === "claude" || a.provider === "codex" || a.provider === "devin"
            ? `${limitNotKnown} yet. ${provider(a.provider)} says it with an answer.`
            : `${provider(a.provider)} sends no limits, so the gateway can't say what is left.`}
        </p>
      </Card>
    );
  }
  return (
    <Card title="Limits" action={end && <span className="sm low b">Out in {span((end.at - now.getTime()) / 1000)}</span>}>
      <div className={cn("lims", windows.length === 1 && "grid-cols-1!")}>
        {windows.map(({ window, left }) => (
          <div key={window}>
            <p className="sec">{window === "5h" ? "5 hours" : "Week"}</p>
            <p className="big">{percent(left)} left</p>
            <LimitBar left={left!} of={16} className="my-2" />
            <p className="sm sec">{startsAgain(a, window, times, now) || "Starts with the next request"}</p>
            <Seen at={limitOf(a, window)?.seen_at} />
          </div>
        ))}
      </div>
      {can("usage") && times.ready && <Weeks a={a} />}
    </Card>
  );
}

const barColor = { w: "bg-foreground", a: "bg-warning", o: "bg-primary" };

function Weeks({ a }: { a: Account }) {
  const times = useTimes();
  const now = useNow();
  const today = times.dayKey(now);
  // the gateway reads from and to as days in UTC. One more on each side covers every time zone
  const utcDay = (ms: number) => new Date(Math.floor(ms / 86_400_000) * 86_400_000).toISOString().slice(0, 10);
  const from = utcDay(now.getTime() - 35 * 86_400_000);
  const to = utcDay(now.getTime() + 86_400_000);
  const { data } = useLimitHistory(a.id, from, to, true);
  const bars = weekBars(data, a.id, today, times.dayKey);
  if (!bars) return null;
  const seen = bars.filter((b) => b.used !== null);
  const full = seen.filter((b) => b.used! >= 100).length;
  return (
    <div className="border-t border-border px-card pt-3.5 pb-4">
      <div className="mb-2.5 flex gap-3">
        <span className="b grow">The week, last 35 days</span>
        <TextLink to="/usage/limits" className="sm sec">
          All accounts
        </TextLink>
      </div>
      <div className="hb" role="img" aria-label={`How full the week got, last 35 days. ${plural(full, "day")} at 100%.`}>
        {bars.map((b) => (
          <span key={b.day} title={b.used === null ? `${b.name}: not used` : `${b.name}: ${percent(b.used)} used`}>
            {b.used !== null && <span className={barColor[tone(100 - b.used)]} style={{ height: `${Math.max(3, Math.min(100, b.used))}%` }} />}
          </span>
        ))}
      </div>
      <div className="num dim mt-1.5 flex justify-between text-[11px]!">
        <span>{bars[0]!.name}</span>
        <span>{bars[17]!.name}</span>
        <span>{bars[34]!.name}</span>
      </div>
    </div>
  );
}

function Keys({ a, onKey, may }: { a: Account; onKey: (key?: BoughtKey) => void; may: boolean }) {
  const times = useTimes();
  const now = useNow();
  const keys = [...(a.keys ?? [])].sort((x, y) => x.rank - y.rank);
  const first = keys.find((k) => k.enabled)?.rank;
  const many = keys.filter((k) => k.rank === first).length > 1;
  const used = (k: BoughtKey) => (!k.enabled ? "Not used" : k.rank === first ? (many ? "Used first, in turn with the others" : "Used first") : "Only when the first is refused or at its limit");
  const columns: Column<BoughtKey>[] = [
    {
      id: "key",
      head: "Key",
      width: 34,
      sort: (k) => k.fingerprint || "No key",
      cell: (k) => (
        <>
          <span className="num">{k.fingerprint || "No key"}</span>
          <span className="sm sec mo font-normal">{used(k)}</span>
        </>
      ),
    },
    {
      id: "now",
      head: "Now",
      width: 20,
      sort: (k) => nowOf({ ...a, enabled: k.enabled, state: k.state, until: k.until }, [], times, now).text,
      cell: (k) => {
        const one = nowOf({ ...a, enabled: k.enabled, state: k.state, until: k.until }, [], times, now);
        return (
          <Status tone={one.tone} className="whitespace-normal">
            {one.text === "Signed out" ? "Refused" : one.text}
          </Status>
        );
      },
    },
    { id: "used", head: "Used", width: 28, wide: true, className: "sec", sort: used, cell: used },
  ];
  if (may) {
    columns.push({
      id: "do",
      head: <span className="vh">Do</span>,
      right: true,
      cell: (k) =>
        k.key >= 0 && (
          <Button small aria-label={`Replace ${k.fingerprint}`} className="font-sans" onClick={() => onKey(k)}>
            Replace
          </Button>
        ),
    });
  }
  return (
    <Card
      title="Keys you bought"
      action={
        may && (
          <Button small icon="plus" onClick={() => onKey()}>
            Add a key
          </Button>
        )
      }
    >
      <Table label="Keys you bought" rows={keys} rowKey={(k) => `${k.key} ${k.fingerprint}`} columns={columns} />
      <p className="sm sec border-t border-border px-card py-3">You pay by use, so there is no 5-hour or weekly limit here. The gateway shows a short mark of each key, never the key.</p>
    </Card>
  );
}

function UsedBy({ a, after }: { a: Account; after: After[] }) {
  const can = useCan();
  const now = useNow();
  const times = useTimes();
  const today = times.dayKey(now);
  const [more, setMore] = useState(false);
  const usage = useStats({ group_by: "consumer", account: a.account_ids, from: today, to: today, top: 200 }, { enabled: can("usage") && times.ready, every: true });
  const used = new Map(usage.data?.groups.map((g) => [g.consumer ?? "", tokensOf(g)]));
  const rows = [...after].sort((x, y) => (used.get(y.key) ?? 0) - (used.get(x.key) ?? 0) || x.key.localeCompare(y.key));
  const columns: Column<After>[] = [
    { id: "key", head: "Key", width: 32, className: "b", sort: (k) => k.key, cell: (k) => <TextLink to={`/keys/${part(k.key)}`} className="[overflow-wrap:anywhere]">{k.key}</TextLink> },
    ...(usage.data ? [{ id: "tokens", head: "Tokens today", width: 26, right: true, sort: (k: After) => used.get(k.key) ?? 0, cell: (k: After) => tokens(used.get(k.key) ?? 0) }] : []),
    { id: "then", head: "If this account stops", width: 42, wide: true, sort: (k) => goesOn(k.others), cell: (k) => <span className={cn("[overflow-wrap:anywhere]", k.others.length ? "sec" : "bad")}>{goesOn(k.others)}</span> },
  ];
  return (
    <Card title="Keys that use it" action={<TextLink to="/access?tab=keys" className="sm sec">Who reaches what</TextLink>}>
      {rows.length ? <Table label="Keys that use it" rows={rows} most={more ? undefined : 12} rowKey={(k) => k.key} columns={columns} /> : <p className="sec border-t border-border px-card py-4">No key uses it now.</p>}
      {rows.length > 12 && !more && (
        <div className="border-t border-border px-card py-3">
          <Button small onClick={() => setMore(true)}>
            Show all {rows.length}
          </Button>
        </div>
      )}
    </Card>
  );
}

function Models({ a, may, mayAsk }: { a: Account; may: boolean; mayAsk: boolean }) {
  const plan = a.kind === "plan";
  const listed = !plan && !!a.models?.length;
  const readAgain = useReadAgain();
  // a bought key without a list of its own has all models of the provider
  const known = usePlanModels(plan ? a : { ...a, id: a.account_ids[0] ?? a.id }, !listed);
  const settings = useSettings(a, plan);
  const confirmed = useConfirmed({ title: "Change the models" });
  const asking = useConfirmed({ title: "Ask for the models again" });
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const [find, setFind] = useState("");
  const [more, setMore] = useState(false);
  const rows = listed ? boughtModels(a) : planModels(known.data?.models ?? [], settings.data);

  const flip = async (m: ModelRow, on: boolean) => {
    if (busy) return;
    setBusy(m.id);
    setProblem("");
    try {
      const list = settings.data?.excluded_models ?? [];
      const excluded_models = on ? list.filter((x) => x.toLowerCase() !== m.id.toLowerCase()) : [...list, m.id];
      const done = await confirmed.run(() => (plan ? changePlan(a, { excluded_models }) : changeBought(a, { models: [{ name: m.id, on }] })));
      if (!done) return;
      toast(on ? `${m.title} is on` : `${m.title} is left out`);
      await readAgain("accounts", "accounts-settings", "accounts-models");
    } catch (e) {
      setProblem(say(e));
    } finally {
      setBusy("");
    }
  };
  const again = async () => {
    setProblem("");
    try {
      const fresh = await asking.run(() => askModelsAgain(a));
      if (!fresh) return;
      await readAgain("accounts", "accounts-models");
      const more = listed ? fresh.models.filter((m) => !a.models!.some((x) => x.name === m.name)).map((m) => m.name) : [];
      toast(more.length ? `The service also has ${wordList(more)}` : fresh.source === "account" ? "Asked. The list is up to date." : "The gateway read its list of models again");
    } catch (e) {
      setProblem(say(e, refusals));
    }
  };

  const text = find.trim().toLowerCase();
  const found = rows.filter((m) => !text || `${m.title} ${m.id} ${m.names.join(" ")}`.toLowerCase().includes(text));
  const shown = more || text ? found : found.slice(0, 12);
  return (
    <Card
      title="Models"
      action={
        <>
          {mayAsk && (
            <Button small busy={asking.busy} onClick={again}>
              Ask again
            </Button>
          )}
        </>
      }
    >
      {problem && (
        <p className="sm bad px-card pb-3" role="alert">
          {problem}
        </p>
      )}
      {rows.length > 12 && (
        <div className="px-card pb-3">
          <SearchInput label="Find a model" placeholder="Find a model" value={find} onChange={setFind} />
        </div>
      )}
      {shown.map((m) => (
        <div className="set" key={m.id}>
          <div className="[overflow-wrap:anywhere]">
            <span className={cn("b", !m.on && "dim")}>{m.title}</span>
            <br />
            <span className="sm dim">{modelNote(m)}</span>
          </div>
          {may && (!plan || settings.data) && <Switch on={m.on} onChange={(on) => void flip(m, on)} label={m.title} disabled={!!m.rule || (!!busy && busy !== m.id)} />}
        </div>
      ))}
      {!rows.length &&
        (known.isError ? (
          <Failed what="The models" error={known.error} onRetry={() => void known.refetch()} />
        ) : (
          known.data && <p className="sec border-t border-border px-card py-4">{a.state === "needs_sign_in" ? "It has no models while it is signed out." : "It has no models now."}</p>
        ))}
      {rows.length > 0 && !shown.length && <p className="sec border-t border-border px-card py-4">Nothing matches.</p>}
      {found.length > shown.length && (
        <div className="border-t border-border px-card py-3">
          <Button small onClick={() => setMore(true)}>
            Show all {found.length}
          </Button>
        </div>
      )}
    </Card>
  );
}

function Line({ name, num, children }: { name: string; num?: boolean; children: ReactNode }) {
  return (
    <div className="kv">
      <span className="sec">{name}</span>
      <span className={num ? "num" : undefined}>{children}</span>
    </div>
  );
}

function About({ a, onEdit }: { a: Account; onEdit?: () => void }) {
  const can = useCan();
  const times = useTimes();
  const settings = useSettings(a, can("accounts"));
  const proxy = a.kind === "bought_key" ? (a.proxy ?? "") : (settings.data?.proxy ?? null);
  return (
    <Card
      title="About"
      pad
      action={
        onEdit && (
          <Button small onClick={onEdit}>
            Edit
          </Button>
        )
      }
    >
      {a.kind === "plan" ? (
        a.email && <Line name="Signed in as">{a.email}</Line>
      ) : (
        <>
          <Line name="Address">{a.address || "The one of the provider"}</Line>
          <Line name="Speaks">{speaks(a)}</Line>
        </>
      )}
      {a.since && <Line name="Since">{times.date(a.since)}</Line>}
      {a.scope && <Line name="Group">{a.scope}</Line>}
      <Line name="Note">{a.note || "None"}</Line>
      <Line name="Rank">
        {rankName[rankOf(a.priority)]}
        {![-10, 0, 10].includes(a.priority) && <span className="dim"> ({a.priority})</span>}
      </Line>
      {settings.data && <Line name="Share">{settings.data.weight ?? 1}</Line>}
      {proxy !== null && <Line name="Way out">{!proxy || proxy === "direct" ? "Straight to the internet" : proxy.replace(/^https?:\/\//, "")}</Line>}
    </Card>
  );
}

function Today({ a }: { a: Account }) {
  const now = useNow();
  const times = useTimes();
  const today = times.dayKey(now);
  const usage = useStats({ account: a.account_ids, from: today, to: today }, { enabled: times.ready, every: true });
  const all = usage.data?.totals;
  if (usage.isError && !all) {
    return (
      <Card title="Today" pad>
        <p className="sec">{say(usage.error)}</p>
      </Card>
    );
  }
  return (
    <Card title="Today" pad>
      <Line name="Tokens" num>
        {all ? tokens(tokensOf(all)) : "-"}
      </Line>
      <Line name="Cache reads" num>
        {all ? tokens(all.cache_read_tokens) : "-"}
      </Line>
      <Line name="First token" num>
        {all?.avg_ttft_ms ? ms(all.avg_ttft_ms) : "-"}
      </Line>
    </Card>
  );
}

function History({ a }: { a: Account }) {
  const times = useTimes();
  const { data } = useAudit(true);
  const lines = data ? historyOf(data, a).slice(0, 6) : [];
  if (!lines.length) return null;
  return (
    <Card title="History" pad>
      {lines.map((l, i) => (
        <Line key={i} name={times.date(l.time)}>
          {l.text}
        </Line>
      ))}
    </Card>
  );
}
