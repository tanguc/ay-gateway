import { useState } from "react";
import { type Account, useAccountGroups } from "@/api/accounts";
import { say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { Button, TextButton } from "@/components/ui/button";
import { Checkbox, RadioCards } from "@/components/ui/choice";
import { Dialog, DialogBody, DialogFoot, Sheet } from "@/components/ui/dialog";
import { TextField } from "@/components/ui/field";
import { Note } from "@/components/ui/note";
import { ConfirmField, useConfirmed } from "@/confirm";
import { count } from "@/lib/format";
import { toast } from "@/lib/toast";
import { provider } from "@/lib/words";
import {
  addBought,
  changePlan,
  type CheckAnswer,
  checkBought,
  checkScope,
  moveTo,
  type NewBought,
  type Reach,
  type SignedIn,
  type SignInStart,
  signInNew,
  switchPlan,
} from "./api";
import { SignInSteps } from "./flow";
import { CheckResult, GroupField, Optional, Problem, RankField, refusals, whoReaches } from "./form";
import { KeyLeft, KeyTick, useMakeKey, useNewKey, withKey } from "./key";
import { priorities, type Rank, scopeWords } from "./logic";
import type { Left } from "./newkey";

type What = "claude" | "codex" | "copilot" | "kimi" | "bought";

const choices: { value: What; label: string; note: string }[] = [
  { value: "claude", label: "Claude", note: "A Pro or Max plan" },
  { value: "codex", label: "Codex", note: "A ChatGPT plan with Codex" },
  { value: "copilot", label: "Copilot", note: "A GitHub Copilot plan" },
  { value: "kimi", label: "Kimi", note: "A Kimi plan. When its sign-in ends, you add it again" },
  { value: "bought", label: "A key you bought", note: "You pay by use. Works with every service in the OpenAI, Claude or Gemini format" },
];

type Step = { at: "what" } | { at: "bought" } | { at: "sign"; start: SignInStart } | { at: "name"; account?: SignedIn; reach?: Reach };

export function AddAccount({ accounts, onClose }: { accounts: Account[]; onClose: () => void }) {
  const [what, setWhat] = useState<What>("claude");
  const [step, setStep] = useState<Step>({ at: "what" });
  const readAgain = useReadAgain();
  const back = () => setStep({ at: "what" });

  if (step.at === "bought") return <AddBought onBack={back} onClose={onClose} />;
  if (step.at === "sign") {
    return (
      <Dialog title={`Sign in to ${provider(what)}`} width={500} stay onClose={onClose}>
        <SignInSteps
          start={step.start}
          back="Back"
          next="Next"
          onBack={back}
          onDone={(account, reach) => {
            void readAgain("accounts", "accounts-models", "forecast");
            setStep({ at: "name", account, reach });
          }}
        />
      </Dialog>
    );
  }
  if (step.at === "name") return <NameIt what={what} account={step.account} reach={step.reach} accounts={accounts} onClose={onClose} />;
  return <Pick what={what} onPick={setWhat} onClose={onClose} onNext={setStep} />;
}

function Pick({ what, onPick, onClose, onNext }: { what: What; onPick: (what: What) => void; onClose: () => void; onNext: (step: Step) => void }) {
  const confirmed = useConfirmed({ action: "POST /accounts/sign-in" });
  const [host, setHost] = useState("");
  const [problem, setProblem] = useState("");
  const next = async () => {
    if (what === "bought") return onNext({ at: "bought" });
    setProblem("");
    try {
      const start = await confirmed.run(() => signInNew(what, what === "copilot" ? host.trim() : ""));
      if (start) onNext({ at: "sign", start });
    } catch (e) {
      setProblem(say(e, { invalid_host: "Type only the name of your GitHub, like acme.ghe.com." }));
    }
  };
  return (
    <Dialog title="Add an account" width={500} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void next();
        }}
      >
        <DialogBody>
          <div className="flex flex-col gap-2">
            <p className="sec">What do you want to connect?</p>
            <RadioCards label="What do you want to connect?" value={what} items={choices} onChange={onPick} />
          </div>
          {what === "copilot" && (
            <TextField
              label={<Optional>GitHub of your company</Optional>}
              placeholder="acme.ghe.com"
              hint="Leave empty for github.com."
              value={host}
              onChange={(text) => {
                setHost(text);
                setProblem("");
              }}
              spellCheck={false}
            />
          )}
          {what !== "bought" && <ConfirmField c={confirmed} note="Asked every time you sign in to an account." />}
          <Problem>{problem}</Problem>
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" busy={confirmed.busy}>
            Next
          </Button>
        </DialogFoot>
      </form>
    </Dialog>
  );
}

type NameProps = { what: What; account?: SignedIn; reach?: Reach; accounts: Account[]; onClose: () => void };

/** A new account is off until this step is done, so nobody uses it before it is in its group */
function NameIt({ what, account, reach: first, accounts, onClose }: NameProps) {
  const readAgain = useReadAgain();
  const saving = useConfirmed({ title: "Add the account", button: "Add it" });
  const moving = useConfirmed({ title: "Put it into this group", button: "Add it" });
  const groups = useAccountGroups().data ?? [];
  const [name, setName] = useState("");
  const [group, setGroup] = useState(account?.scope ?? "");
  const [reach, setReach] = useState(first);
  const [problem, setProblem] = useState("");
  // what is saved already, for another try after a refusal
  const [saved, setSaved] = useState({ name: account?.name ?? "", group: account?.scope ?? "" });
  const [busy, setBusy] = useState(false);
  const key = useNewKey(what, name.trim() || account?.name || "");
  const { make } = useMakeKey();
  const [left, setLeft] = useState<Left | null>(null);
  const now = name.trim() || account?.name || provider(what);
  const who = [account?.email ?? account?.name, account?.plan].filter(Boolean).join(", ");
  const old = account && !account.new;

  const pick = async (next: string) => {
    if (!account || busy) return;
    setGroup(next);
    setProblem("");
    if (next === saved.group) return setReach(first);
    setBusy(true);
    try {
      setReach((await checkScope(account.id, next)).reach);
    } catch (e) {
      setGroup(saved.group);
      setProblem(say(e, scopeWords));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (busy) return;
    if (!account || old) {
      onClose();
      // without an account the gateway did not say which one signed in
      toast(old ? `${now} works again` : "Signed in. The account is in the list.");
      return;
    }
    const next = name.trim();
    if (next && accounts.some((a) => a.id !== account.id && a.name === next)) return setProblem("Another account has this name.");
    if (!key.ready()) return;
    setProblem("");
    setBusy(true);
    try {
      if (next && next !== saved.name) {
        if (!(await saving.run(() => changePlan(account, { new_name: next })))) return;
        setSaved((s) => ({ ...s, name: next }));
      }
      if (group && group !== saved.group && reach) {
        if (!(await moving.run(() => moveTo(account.id, group, reach)))) return;
        setSaved((s) => ({ ...s, group }));
      }
      if (!(await saving.run(() => switchPlan(account.file, true)))) return;
      // the account answers from here on, whatever becomes of its key
      if (key.on) {
        const rest = await make({ name: key.name, account: account.id }, ["me"]);
        if (rest) return setLeft(rest);
      }
      onClose();
      if (key.on) withKey(now, key.name);
      else toast(`${now} is connected. Now give it to a key.`);
      await readAgain("accounts");
    } catch (e) {
      setProblem(`${say(e, scopeWords)} The account is signed in, but still turned off.`);
      await readAgain("accounts");
    } finally {
      setBusy(false);
    }
  };
  const leave = () => {
    onClose();
    if (account?.new) toast({ text: `${now} is signed in, but turned off. Turn it on when it should answer.`, tone: "warn" });
  };
  const uses = whoReaches(reach);
  if (left) return <KeyLeft account={now} left={left} onClose={onClose} />;
  return (
    <Dialog title={old ? "This account was here already" : "Name the account"} width={500} stay onClose={leave}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <DialogBody>
          <Note tone="ok">
            <span className="[overflow-wrap:anywhere]">{who ? `Signed in as ${who}` : "Signed in"}</span>
          </Note>
          {old && <p>Its sign-in is new. It keeps its name, keys and settings{account.enabled ? "." : ", and it is still turned off."}</p>}
          {account?.new && (
            <>
              <TextField
                label="Name"
                hint="You see this name everywhere. Apps never see it."
                placeholder={`For example ${what}-dana`}
                value={name}
                onChange={(text) => {
                  setName(text);
                  setProblem("");
                }}
                maxLength={80}
                autoFocus
              />
              <GroupField groups={groups} value={group} onChange={(next) => void pick(next)} />
              {uses && <Note tone="look">{uses}</Note>}
              <KeyTick of={key} />
              {!uses && !key.on && <p className="sm sec">No key uses it yet. Give it to a key on the next page.</p>}
            </>
          )}
          <Problem>{problem}</Problem>
        </DialogBody>
        <DialogFoot>
          <Button variant="primary" type="submit" busy={busy}>
            {account?.new ? "Add it" : "Done"}
          </Button>
        </DialogFoot>
      </form>
    </Dialog>
  );
}

export const formats = [
  { value: "openai-compatibility", label: "OpenAI format", note: "Most services, and models you run yourself" },
  { value: "claude", label: "Claude format", note: "Anthropic and services that copy it" },
  { value: "gemini", label: "Gemini format", note: "Google and services that copy it" },
];

const examples: Record<string, string> = {
  "openai-compatibility": "https://api.example.com/v1",
  claude: "https://api.anthropic.com",
  gemini: "https://generativelanguage.googleapis.com",
};

/** Names of models, one per line or with commas between */
export const typedModels = (text: string) => [...new Set(text.split(/[\n,]/).map((m) => m.trim()).filter(Boolean))];

function AddBought({ onBack, onClose }: { onBack: () => void; onClose: () => void }) {
  const readAgain = useReadAgain();
  const checking = useConfirmed();
  const adding = useConfirmed({ action: "POST /providers" });
  const [speaks, setSpeaks] = useState(formats[0]!.value);
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [key, setKey] = useState("");
  const [rank, setRank] = useState<Rank>("low");
  const [found, setFound] = useState<CheckAnswer | null>(null);
  const [anyway, setAnyway] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [typed, setTyped] = useState("");
  const [filter, setFilter] = useState("");
  const own = useNewKey(speaks, name);
  const { make, busy: making } = useMakeKey();
  const [left, setLeft] = useState<Left | null>(null);
  const [wrong, setWrong] = useState<{ at: "name" | "address" | "key" | "all"; text: string } | null>(null);

  // another address or key needs another check
  const edit = (set: (text: string) => void) => (text: string) => {
    set(text);
    setFound(null);
    setAnyway(false);
    setWrong(null);
  };
  const models = found?.models?.map((m) => m.name) ?? [];
  const chosen = models.length ? models.filter((m) => picked.has(m)) : typedModels(typed);
  const body = (names: string[]): NewBought => ({
    provider: speaks,
    group: -1,
    group_name: name.trim(),
    key: key.trim(),
    base_url: address.trim(),
    prefix: "",
    proxy: "",
    priority: priorities[rank],
    models: names.map((n) => ({ name: n, alias: "" })),
  });
  const refused = (e: unknown) => {
    const code = (e as { code?: string }).code ?? "";
    const at = { invalid_group: "name", group_known: "name", invalid_address: "address", address_not_allowed: "address", invalid_key: "key", key_known: "key", key_refused: "key" }[code] as "name" | "address" | "key" | undefined;
    setWrong({ at: at ?? "all", text: say(e, { ...refusals, group_known: "This name is taken. Pick another one.", no_models: "Tick or type at least one model." }) });
  };

  const check = async () => {
    setWrong(null);
    if (!name.trim()) return setWrong({ at: "name", text: "Give it a name." });
    if (!address.trim() && speaks === "openai-compatibility") return setWrong({ at: "address", text: "Type the address of the service." });
    if (!key.trim()) return setWrong({ at: "key", text: "Paste the key." });
    try {
      const answer = await checking.run(() => checkBought(body([])));
      if (!answer) return;
      setFound(answer);
      setPicked(new Set(answer.models && answer.models.length <= 20 ? answer.models.map((m) => m.name) : []));
    } catch (e) {
      refused(e);
    }
  };
  const add = async () => {
    setWrong(null);
    if (!chosen.length && speaks === "openai-compatibility") return setWrong({ at: "all", text: models.length ? "Tick at least one model." : "Type at least one model." });
    if (!own.ready()) return;
    try {
      if (!(await adding.run(() => addBought(body(chosen), found!.reach, anyway)))) return;
      if (own.on) {
        const rest = await make({ name: own.name, account: found!.id }, ["me"]);
        if (rest) return setLeft(rest);
      }
      onClose();
      if (own.on) withKey(name.trim(), own.name);
      else toast(`${name.trim()} is connected. Now give it to a key.`);
      await readAgain("accounts");
    } catch (e) {
      refused(e);
      if ((e as { code?: string }).code === "reach_changed") setFound(null);
    }
  };

  const shown = models.filter((m) => m.toLowerCase().includes(filter.trim().toLowerCase()));
  const error = (at: string) => (wrong?.at === at ? wrong.text : undefined);
  const reach = whoReaches(found?.reach);
  const saves = !!found && (found.ok || anyway);
  if (left) return <KeyLeft account={name.trim()} left={left} onClose={onClose} />;
  return (
    <Sheet title="Add a key you bought" sub="You pay by use, at the service itself." width={520} stay onClose={onClose}>
      <form
        className="contents"
        onSubmit={(e) => {
          e.preventDefault();
          if (!checking.busy && !adding.busy && !making) void (saves ? add() : check());
        }}
      >
        <DialogBody className="grow">
          <div className="flex flex-col gap-1.5">
            <span className="lb">What it speaks</span>
            <RadioCards label="What it speaks" value={speaks} items={formats} onChange={edit(setSpeaks)} />
          </div>
          <TextField label="Name" placeholder="For example acme-ai" value={name} onChange={edit(setName)} error={error("name")} />
          <TextField
            label="Address"
            placeholder={examples[speaks]}
            hint={speaks === "openai-compatibility" ? undefined : `Leave empty for ${new URL(examples[speaks]!).host}.`}
            value={address}
            onChange={edit(setAddress)}
            error={error("address")}
            inputMode="url"
            spellCheck={false}
          />
          <TextField label="Key" type="password" autoComplete="off" hint="Kept on the gateway. Nobody can read it back here." value={key} onChange={edit(setKey)} error={error("key")} />
          <RankField value={rank} onChange={setRank}>
            Low means the gateway takes your plans first, and pays only when they can't answer.
          </RankField>
          {!found ? (
            <Note className="flex-wrap items-center">
              <p className="sec flex-[1_1_240px]">{checking.busy ? "Asking the service." : "Check it first. The gateway asks for the list of models, which costs nothing."}</p>
              <Button type="submit" busy={checking.busy}>
                Check it
              </Button>
            </Note>
          ) : (
            <>
              <CheckResult answer={found} anyway={anyway} onAnyway={setAnyway} />
              {(found.ok || anyway) && (
                <>
              {models.length ? (
                <fieldset className="flex min-w-0 flex-col gap-1.5">
                  <legend className="lb mb-1.5">Models</legend>
                  {models.length > 12 && (
                    <div className="flex flex-wrap items-center gap-3">
                      <input className="inp flex-1" type="search" aria-label="Find a model" placeholder="Find a model" value={filter} onChange={(e) => setFilter(e.target.value)} />
                      <TextButton className="sm" onClick={() => setPicked(new Set(shown.every((m) => picked.has(m)) ? [...picked].filter((m) => !shown.includes(m)) : [...picked, ...shown]))}>
                        {shown.every((m) => picked.has(m)) ? "Untick these" : "Tick these"}
                      </TextButton>
                    </div>
                  )}
                  <div className="note max-h-[300px] flex-col gap-0 overflow-y-auto px-1.5 py-1">
                    {shown.map((m) => (
                      <div key={m} className="flex min-h-9 shrink-0 items-center px-2">
                        <Checkbox
                          checked={picked.has(m)}
                          onChange={(on) => {
                            const next = new Set(picked);
                            if (on) next.add(m);
                            else next.delete(m);
                            setPicked(next);
                          }}
                        >
                          <span className="num [overflow-wrap:anywhere]">{m}</span>
                        </Checkbox>
                      </div>
                    ))}
                    {!shown.length && <p className="sec p-2">Nothing matches.</p>}
                  </div>
                  <p className="sm sec">Found there. Tick what your keys may use. {count(chosen.length)} ticked.</p>
                </fieldset>
              ) : (
                <label className="fld">
                  <span className="lb">Models</span>
                  <textarea className="inp num h-24 py-2" value={typed} onChange={(e) => setTyped(e.target.value)} spellCheck={false} placeholder={"acme-chat\nacme-embed"} />
                  <span className="sm sec">
                    One per line, as the service calls them.{speaks !== "openai-compatibility" && " Leave it empty for all it has."}
                  </span>
                </label>
              )}
              {reach && <Note tone="look">{reach}</Note>}
              <p className="sm sec">Requests with these models then go to this address, with everything in them.</p>
              <KeyTick of={own} />
              <ConfirmField c={adding} note="Asked every time you add an address." />
                </>
              )}
              {!found.ok && (
                <Button className="self-start" busy={checking.busy} onClick={() => void check()}>
                  Check again
                </Button>
              )}
            </>
          )}
          <Problem>{error("all")}</Problem>
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={onBack}>
            Back
          </Button>
          <Button variant="primary" type="submit" disabled={!saves} busy={adding.busy || making}>
            Add it
          </Button>
        </DialogFoot>
      </form>
    </Sheet>
  );
}
