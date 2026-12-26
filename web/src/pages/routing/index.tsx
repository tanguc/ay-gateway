import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { type Account, useAccounts } from "@/api/accounts";
import { api } from "@/api/client";
import { say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { useCan, useNoOwner } from "@/api/session";
import type { Warm } from "@/routes";
import { Button, TextLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { RadioCards, Switch } from "@/components/ui/choice";
import { NumberInput, Select } from "@/components/ui/field";
import { Note } from "@/components/ui/note";
import { Loaded } from "@/components/ui/states";
import { useConfirmed } from "@/confirm";
import { cn } from "@/lib/cn";
import { count } from "@/lib/format";
import { toast } from "@/lib/toast";
import { Page, useLocked } from "@/shell/page";
import { lengthOptions, paths, rankName, rankOptions, type Setting, standing, strategies, wrongNumber } from "./logic";
import { WhoAnswers } from "./who";
import "./routing.css";

/** Only what differs from the gateway: settings by path, accounts by id. Numbers stay as they were typed */
type Draft = { settings: Record<string, string | boolean>; ranks: Record<string, string>; shares: Record<string, string> };
const settingsQuery = {
  queryKey: ["settings", "routing"],
  queryFn: ({ signal }: { signal: AbortSignal }) => api.get<{ settings: Setting[] }>("/settings", { signal }).then((a) => a.settings.filter((one) => one.path.startsWith("routing."))),
};

export const warm: Warm = (client) => void client.prefetchQuery(settingsQuery);

const nothing: Draft = { settings: {}, ranks: {}, shares: {} };

export default function RoutingPage() {
  const can = useCan();
  const noOwner = useNoOwner();
  const locked = useLocked();
  const readAgain = useReadAgain();
  const confirmed = useConfirmed();
  const [draft, setDraft] = useState(nothing);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const settings = useQuery(settingsQuery);
  const accounts = useAccounts(can("accounts"));
  const saved = settings.data?.find((one) => one.path === paths.strategy)?.value;
  const strategy = String(draft.settings[paths.strategy] ?? saved ?? "");
  // the share of each account, as the list has it
  const shares = useMemo(() => new Map((accounts.data ?? []).flatMap((a) => (a.weight === undefined ? [] : [[a.id, a.weight] as const]))), [accounts.data]);

  // a value typed back to what it was is no change
  const now = new Map(settings.data?.map((one) => [one.path, one]));
  const changed = Object.entries(draft.settings).filter(([path, value]) => String(now.get(path)?.value) !== String(value));
  const touched = (accounts.data ?? []).filter((a) => draft.ranks[a.id] !== undefined || draft.shares[a.id] !== undefined).flatMap((a) => {
    const rank = draft.ranks[a.id] !== undefined && Number(draft.ranks[a.id]) !== a.priority ? { priority: Number(draft.ranks[a.id]) } : {};
    const share = draft.shares[a.id] !== undefined && draft.shares[a.id]!.trim() !== String(shares.get(a.id)) ? { weight: Number(draft.shares[a.id]) } : {};
    const body = { ...rank, ...share };
    return Object.keys(body).length ? [{ account: a, body }] : [];
  });
  const dirty = changed.length + touched.length > 0;
  const wrong =
    changed.some(([path, value]) => now.get(path)?.kind === "int" && wrongNumber(String(value), now.get(path)!.min, now.get(path)!.max)) || touched.some(({ account }) => draft.shares[account.id] !== undefined && wrongShare(draft.shares[account.id]!));

  const set = (path: string, value: string | boolean) => setDraft({ ...draft, settings: { ...draft.settings, [path]: value } });
  const undo = () => {
    setDraft(nothing);
    setError("");
  };
  const save = async () => {
    if (saving) return;
    setError("");
    if (wrong) return setError("One of the numbers does not fit. Nothing was saved.");
    setSaving(true);
    let done = 0;
    let at = "";
    // one confirmation counts for a few minutes. Where it doesn't, the box comes again
    const send = async (path: string, body: object) => {
      const sent = await confirmed.run(() => api.post(path, body));
      if (sent) done++;
      return !!sent;
    };
    const all = async () => {
      if (changed.length && !(await send("/settings", { values: Object.fromEntries(changed.map(([path, value]) => [path, now.get(path)?.kind === "int" ? Number(value) : value])) }))) return false;
      for (const { account, body } of touched) {
        at = account.name;
        const { provider, group, name } = account;
        const sent = account.kind === "plan" ? send("/accounts/settings", { name: account.file ?? account.id, ...body }) : send("/providers/change", { provider, group, name, ...body });
        if (!(await sent)) return false;
      }
      return true;
    };
    try {
      if (!(await all())) {
        if (done) setError("You left before the end. The changes before it are saved.");
        if (done) void readAgain("settings", "accounts", "routing");
        return;
      }
      toast("Saved. It works from the next request on.");
      // the new values first, or the old ones show for a moment
      await readAgain("settings", "accounts", "routing");
      setDraft(nothing);
    } catch (e) {
      setError(`${at ? `${at}: ` : ""}${say(e)}${done ? " The changes before it are saved." : ""}`);
      void readAgain("settings", "accounts", "routing");
    } finally {
      setSaving(false);
    }
  };

  const mayChange = can("routing", "change");
  return (
    <Page
      title="Routing"
      sub="How the gateway picks an account for each request."
      locks
      main={
        dirty && (
          <>
            <Button variant="ghost" onClick={undo} disabled={saving}>
              Undo
            </Button>
            <Button variant="primary" onClick={save} busy={saving}>
              Save
            </Button>
          </>
        )
      }
    >
      {error && (
        <Note onPage tone="out" role="alert">
          {error}
        </Note>
      )}
      <div className={cn("rt", !can("keys") && "grid-cols-1!")}>
        <div className="stk">
          {!mayChange && <Note onPage>Your role can look at this, but not change it.</Note>}
          <Card label="Which account goes first" className="pad">
            <h2>Which account goes first</h2>
            <p className="sec mt-0.5 mb-3">One rule for the whole gateway. It works among the accounts a key may use that have the same rank.</p>
            <Loaded what="The rules" query={settings}>
              {() => (
                <RadioCards
                  label="Which account goes first"
                  value={strategy}
                  items={strategies.map((one) => ({ ...one, disabled: !mayChange && one.value !== strategy }))}
                  onChange={(to) => mayChange && set(paths.strategy, to)}
                />
              )}
            </Loaded>
          </Card>
          {can("accounts") && (
            <Card title="Rank">
              <p className="sec px-card pb-3">
                A higher rank goes first. The next rank answers only when the one above can't. Who may use an account at all is set in{" "}
                <TextLink to="/access" className="font-normal underline">
                  Access
                </TextLink>
                , not here.
              </p>
              <Loaded what="The accounts" query={accounts}>
                {(all) => (
                  <Ranks
                    accounts={all}
                    shares={strategy === byShare ? shares : undefined}
                    mayChange={(a) => can("accounts", "change") && !locked && !(noOwner && a.ask_ai)}
                    draft={draft}
                    onRank={(id, value) => setDraft({ ...draft, ranks: { ...draft.ranks, [id]: value } })}
                    onShare={(id, value) => setDraft({ ...draft, shares: { ...draft.shares, [id]: value } })}
                  />
                )}
              </Loaded>
            </Card>
          )}
          <Card title="When a request does not work">
            <Loaded what="The rules" query={settings}>
              {() => <Rules now={now} draft={draft.settings} mayChange={mayChange} set={set} />}
            </Loaded>
          </Card>
        </div>
        {can("keys") && (
          <aside className="stk" aria-label="Who answers?">
            <WhoAnswers accounts={accounts.data} shares={shares} unsaved={dirty} />
          </aside>
        )}
      </div>
    </Page>
  );
}

const wrongShare = (text: string) => wrongNumber(text, 0, 1_000_000);
const most = 50;
const byShare = "weighted-round-robin";

type RankProps = { accounts: Account[]; shares?: Map<string, number>; mayChange: (a: Account) => boolean; draft: Draft; onRank: (id: string, value: string) => void; onShare: (id: string, value: string) => void };

function Ranks({ accounts, shares, mayChange, draft, onRank, onShare }: RankProps) {
  const [all, setAll] = useState(false);
  if (!accounts.length) return <p className="sec px-card pb-5">No account yet.</p>;
  // the highest first, and at their place until the change is saved
  const sorted = [...accounts].sort((a, b) => b.priority - a.priority);
  return (
    <>
      {(all ? sorted : sorted.slice(0, most)).map((a) => {
        const { text, tone } = standing(a);
        const rank = draft.ranks[a.id] ?? String(a.priority);
        const own = shares?.get(a.id);
        const share = draft.shares[a.id] ?? String(own ?? "");
        const may = mayChange(a);
        // a bought account whose keys have different shares has none to set here
        const shared = own !== undefined && may;
        const wrong = shared && wrongShare(share);
        return (
          <div key={a.id} className={cn("rk", shared && "sh")}>
            <div className={cn("min-w-0 flex-1 [overflow-wrap:anywhere]", shared && "phone:basis-full")}>
              <span className="b">{a.name}</span>
              <br />
              <span className={cn("sm", tone)}>{text}</span>
              {a.ask_ai && <span className="sm sec block">Ask AI runs on it{may ? "" : ", so only an owner changes it"}</span>}
              {wrong && (
                <span className="sm bad block" role="alert">
                  {wrong}
                </span>
              )}
            </div>
            {shared && (
              <label className="flex items-center gap-2">
                <span className="sm sec">Share</span>
                <NumberInput className="text-right w-[84px] phone:w-[140px]" aria-label={`Share of ${a.name}`} min={0} max={1_000_000} aria-invalid={!!wrong} value={share} onChange={(text) => onShare(a.id, text)} />
              </label>
            )}
            {may ? (
              <Select className="w-[112px]!" label={`Rank of ${a.name}`} value={rank} options={rankOptions(a.priority)} onChange={(to) => onRank(a.id, to)} />
            ) : (
              <span className="sec w-[112px] text-right">{rankName(a.priority)}</span>
            )}
          </div>
        );
      })}
      {accounts.length > most && !all && (
        <div className="border-t border-border px-card py-3">
          <Button small onClick={() => setAll(true)}>
            Show all {count(accounts.length)}
          </Button>
        </div>
      )}
    </>
  );
}

type RulesProps = { now: Map<string, Setting>; draft: Draft["settings"]; mayChange: boolean; set: (path: string, value: string | boolean) => void };

function Rules({ now, draft, mayChange, set }: RulesProps) {
  const value = (path: string) => draft[path] ?? now.get(path)?.value;
  const number = (path: string, name: string, note: string, unit: string, zero = "") => {
    const one = now.get(path);
    if (!one) return null;
    const text = String(value(path));
    const wrong = wrongNumber(text, one.min, one.max);
    return (
      <div className="set">
        <div>
          <span className="b">{name}</span>
          <br />
          <span className={cn("sm", wrong ? "bad" : "sec")} role={wrong ? "alert" : undefined}>
            {wrong || (zero && Number(text) === 0 ? zero : note)}
          </span>
        </div>
        <span className="flex items-center gap-2">
          <NumberInput className="text-right w-[84px] phone:w-[140px]" aria-label={`${name}, ${unit}`} min={one.min} max={one.max} aria-invalid={!!wrong} readOnly={!mayChange} value={text} onChange={(next) => set(path, next)} />
          <span className="sec w-[58px]">{unit}</span>
        </span>
      </div>
    );
  };
  const stay = value(paths.stay) === true;
  const long = String(value(paths.long) ?? "1h");
  const options = lengthOptions(String(now.get(paths.long)?.value ?? "1h"));
  return (
    <>
      {number(paths.again, "Try again", "Then the app gets the error", "times", "The app gets the error at once")}
      {number(paths.accounts, "Try at most", "For one request", "accounts", "0 means all that the key may use")}
      {number(paths.wait, "Wait at most", "When an account asks to slow down", "seconds", "It does not wait")}
      {now.has(paths.stay) && (
        <div className="set">
          <div>
            <span className="b">Stay on one account</span>
            <br />
            <span className="sm sec">A conversation keeps its account, so the cache is used. If the account fails, the conversation moves</span>
          </div>
          <Switch on={stay} label="Stay on one account" disabled={!mayChange} onChange={(on) => set(paths.stay, on)} />
        </div>
      )}
      {now.has(paths.long) && stay && (
        <div className="set wr">
          <div>
            <span className="b">For how long</span>
            <br />
            <span className="sm sec">Counted from its last request</span>
          </div>
          {mayChange ? <Select className="w-[130px]! phone:w-full!" label="For how long" value={long} options={options} onChange={(to) => set(paths.long, to)} /> : <span>{options.find((one) => one.value === long)?.label}</span>}
        </div>
      )}
    </>
  );
}
