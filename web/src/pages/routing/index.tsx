import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { type Account, useAccounts } from "@/api/accounts";
import { api } from "@/api/client";
import { say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { useCan } from "@/api/session";
import { Button, TextLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { RadioCards, Switch } from "@/components/ui/choice";
import { Input, Select } from "@/components/ui/field";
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
const nothing: Draft = { settings: {}, ranks: {}, shares: {} };

export default function RoutingPage() {
  const can = useCan();
  const locked = useLocked();
  const readAgain = useReadAgain();
  const confirmed = useConfirmed();
  const [draft, setDraft] = useState(nothing);
  const [error, setError] = useState("");
  const settings = useQuery({
    queryKey: ["settings", "routing"],
    queryFn: ({ signal }) => api.get<{ settings: Setting[] }>("/settings", { signal }).then((a) => a.settings.filter((one) => one.path.startsWith("routing."))),
  });
  const accounts = useAccounts(can("accounts") || can("providers"));

  // a value typed back to what it was is no change
  const now = new Map(settings.data?.map((one) => [one.path, one]));
  const changed = Object.entries(draft.settings).filter(([path, value]) => String(now.get(path)?.value) !== String(value));
  const touched = (accounts.data ?? []).filter((a) => draft.ranks[a.id] !== undefined || draft.shares[a.id] !== undefined).flatMap((a) => {
    const rank = draft.ranks[a.id] !== undefined && Number(draft.ranks[a.id]) !== a.priority ? { priority: Number(draft.ranks[a.id]) } : {};
    const share = draft.shares[a.id] !== undefined && draft.shares[a.id]!.trim() !== String(a.weight ?? 1) ? { weight: Number(draft.shares[a.id]) } : {};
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
    setError("");
    if (wrong) return setError("One of the numbers does not fit. Nothing was saved.");
    let done = 0;
    let at = "";
    let sent = false;
    try {
      const gone = await confirmed.run(async () => {
        if (changed.length && !sent) {
          await api.post("/settings", { values: Object.fromEntries(changed.map(([path, value]) => [path, now.get(path)?.kind === "int" ? Number(value) : value])) });
          sent = true;
        }
        // the confirmation repeats this from the start, so the ones that are done are passed over
        for (const { account, body } of touched.slice(done)) {
          at = account.name;
          await api.post("/accounts/settings", { name: account.file ?? account.id, ...body });
          done++;
        }
        return true;
      });
      if (!gone) return;
      toast("Saved. It works from the next request on.");
      // the new values first, or the old ones show for a moment
      await readAgain("settings", "accounts", "routing");
      setDraft(nothing);
    } catch (e) {
      setError(`${at ? `${at}: ` : ""}${say(e)}${sent || done ? " The changes before it are saved." : ""}`);
      void readAgain("settings", "accounts", "routing");
    }
  };

  const strategy = String(draft.settings[paths.strategy] ?? now.get(paths.strategy)?.value ?? "");
  const mayChange = can("routing", "change");
  return (
    <Page
      title="Routing"
      sub="How the gateway picks an account for each request."
      locks
      main={
        dirty && (
          <>
            <Button variant="ghost" onClick={undo} disabled={confirmed.busy}>
              Undo
            </Button>
            <Button variant="primary" onClick={save} busy={confirmed.busy}>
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
          {(can("accounts") || can("providers")) && (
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
                    shares={strategy === "weighted-round-robin"}
                    mayChange={can("accounts", "change") && !locked}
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
            <WhoAnswers accounts={accounts.data} unsaved={dirty} />
          </aside>
        )}
      </div>
    </Page>
  );
}

const wrongShare = (text: string) => wrongNumber(text, 0, 1_000_000);
const most = 50;

type RankProps = { accounts: Account[]; shares: boolean; mayChange: boolean; draft: Draft; onRank: (id: string, value: string) => void; onShare: (id: string, value: string) => void };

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
        const share = draft.shares[a.id] ?? String(a.weight ?? 1);
        const wrong = wrongShare(share);
        // the gateway has no way yet to set these for a key somebody bought
        const plan = a.kind === "plan" && mayChange;
        return (
          <div key={a.id} className={cn("rk", shares && plan && "sh")}>
            <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <span className="b">{a.name}</span>
              <br />
              <span className={cn("sm", tone)}>{text}</span>
              {shares && plan && wrong && (
                <span className="sm bad block" role="alert">
                  {wrong}
                </span>
              )}
            </div>
            {shares && plan && (
              <label className="flex items-center gap-2">
                <span className="sm sec">Share</span>
                <Input className="num w-[58px]! text-right" inputMode="numeric" aria-label={`Share of ${a.name}`} aria-invalid={!!wrong} value={share} onChange={(e) => onShare(a.id, e.target.value)} />
              </label>
            )}
            {plan ? (
              <Select className="w-[112px]!" label={`Rank of ${a.name}`} value={rank} options={rankOptions(a.priority)} onChange={(to) => onRank(a.id, to)} />
            ) : (
              <span className="sec w-[112px] text-right" title={a.kind === "plan" ? undefined : "Set in the config file"}>
                {rankName(a.priority)}
              </span>
            )}
          </div>
        );
      })}
      {mayChange && accounts.some((a) => a.kind !== "plan") && <p className="sm sec border-t border-border px-card py-3">The rank of an account with a key of your own is set in the config file.</p>}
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
          <Input className="num w-[72px]! text-right" inputMode="numeric" aria-label={`${name}, ${unit}`} aria-invalid={!!wrong} readOnly={!mayChange} value={text} onChange={(e) => set(path, e.target.value)} />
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
