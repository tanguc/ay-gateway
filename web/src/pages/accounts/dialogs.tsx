import { useEffect, useRef, useState } from "react";
import { type Account, useAccountGroups } from "@/api/accounts";
import { say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { Button, TextButton } from "@/components/ui/button";
import { Dialog, DialogBody, DialogFoot, Sheet } from "@/components/ui/dialog";
import { Field, NumberInput, TextField } from "@/components/ui/field";
import { Note } from "@/components/ui/note";
import { ConfirmField, useConfirmed } from "@/confirm";
import { ms } from "@/lib/format";
import { toast } from "@/lib/toast";
import { list as wordList } from "@/lib/words";
import { useMe } from "@/api/session";
import {
  addBought,
  type BoughtChange,
  type BoughtKey,
  changeBought,
  changePlan,
  checkBought,
  type CheckAnswer,
  checkScope,
  moveTo,
  type NewBought,
  type PlanChange,
  type ScopeCheck,
  readAccounts,
  removeAccount,
  replaceBought,
  switchAccount,
  testAccount,
  type TestAnswer,
  usePlanModels,
  useSettings,
} from "./api";
import { CheckResult, GroupField, Optional, Problem, RankField, refusals, whoReaches } from "./form";
import { type After, priorities, type Rank, rankOf, scopeWords, whatStops, changeWords, moveLocked, severalWords, wantsKey } from "./logic";

const submit = (go: () => unknown) => (e: { preventDefault: () => void }) => {
  e.preventDefault();
  void go();
};

export function TurnOff({ a, after, onClose }: { a: Account; after: After[]; onClose: () => void }) {
  const readAgain = useReadAgain();
  const confirmed = useConfirmed({ title: `Turn off ${a.name}`, button: "Turn it off" });
  const [problem, setProblem] = useState("");
  const stop = whatStops(after);
  const go = async () => {
    setProblem("");
    try {
      if (!(await confirmed.run(() => switchAccount(a, false)))) return;
      onClose();
      toast(`${a.name} is off`);
      await readAgain("accounts");
    } catch (e) {
      setProblem(say(e));
    }
  };
  return (
    <Dialog title={`Turn off ${a.name}?`} onClose={onClose}>
      <form onSubmit={submit(() => !confirmed.busy && go())}>
        <DialogBody>
          <p>
            {a.kind === "plan"
              ? "The gateway stops spending this account. It stays signed in, and you can turn it on again."
              : "The gateway stops spending money here. The keys you bought stay saved, and you can turn it on again."}
          </p>
          {a.used_by && (
            <Note tone={stop.stops ? "out" : "ok"} title={stop.title}>
              {stop.rest}
            </Note>
          )}
          <Problem>{problem}</Problem>
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" busy={confirmed.busy}>
            Turn it off
          </Button>
        </DialogFoot>
      </form>
    </Dialog>
  );
}

export function Remove({ a, after, onClose, onOff, onDone }: { a: Account; after: After[]; onClose: () => void; onOff?: () => void; onDone: () => void }) {
  const plan = a.kind === "plan";
  const readAgain = useReadAgain();
  const confirmed = useConfirmed({ action: plan ? "POST /accounts/remove" : "POST /providers/remove" });
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState("");
  const stop = whatStops(after);
  const same = typed.trim() === a.name;
  const go = async () => {
    setProblem("");
    try {
      if (!(await confirmed.run(() => removeAccount(a, typed.trim())))) return;
      onDone();
      toast(`${a.name} is removed`);
      await readAgain("accounts", "keys");
    } catch (e) {
      setProblem(say(e));
    }
  };
  return (
    <Dialog title={`Remove ${a.name}?`} onClose={onClose}>
      <form onSubmit={submit(() => same && !confirmed.busy && go())}>
        <DialogBody>
          <Note tone={stop.stops ? "out" : "look"} title={a.used_by ? stop.title : undefined}>
            {plan
              ? "The gateway forgets the sign-in. Its usage stays in Usage. To use it again you sign in from the start."
              : "The gateway forgets the keys you bought. End them at the provider too. Usage stays in Usage."}
          </Note>
          {onOff && (
            <p className="sec">
              Only want to stop it for a while? <TextButton onClick={onOff}>Turn it off instead</TextButton>
            </p>
          )}
          <TextField label={<span className="[overflow-wrap:anywhere]">Type {a.name} to confirm</span>} value={typed} onChange={setTyped} autoFocus spellCheck={false} />
          <ConfirmField c={confirmed} note="Asked every time you remove an account." />
          <Problem>{problem}</Problem>
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={same ? "remove" : "danger"} type="submit" disabled={!same} busy={confirmed.busy}>
            Remove account
          </Button>
        </DialogFoot>
      </form>
    </Dialog>
  );
}

export function Test({ a, onClose }: { a: Account; onClose: () => void }) {
  const id = a.kind === "plan" ? a.id : (a.keys?.find((k) => k.enabled) ?? a.keys?.[0])?.id ?? a.account_ids[0] ?? a.id;
  const own = a.models?.find((m) => m.on);
  const models = usePlanModels({ ...a, id }, !own);
  const model = own ? own.alias || own.name : (models.data?.models[0]?.id ?? "");
  const ready = !!own || !models.isPending;
  const [answer, setAnswer] = useState<TestAnswer | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const sent = useRef(false);
  const go = async () => {
    if (busy) return;
    setBusy(true);
    setProblem("");
    setAnswer(null);
    try {
      setAnswer(await testAccount(id, model));
    } catch (e) {
      setProblem(say(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    // one small request costs a little, so once for each time it opens
    if (!ready || sent.current) return;
    sent.current = true;
    void go();
  });
  const why = a.state === "needs_sign_in" ? "signed out" : a.state === "needs_verification" ? "waiting for a verification" : a.state === "plan_ended" ? "plan ended" : a.enabled ? "" : "turned off";
  return (
    <Dialog title={`Test ${a.name}`} onClose={onClose}>
      <DialogBody>
        {busy || (!answer && !problem) ? (
          <Note role="status">Asking it. This can take a few seconds.</Note>
        ) : answer?.verified ? (
          <Note tone="ok" title="It answers" role="status">
            The whole answer took {ms(answer.ms)}
          </Note>
        ) : (
          <Note tone="out" title={`It does not answer${why && `: ${why}`}`} role="alert">
            <span className="[overflow-wrap:anywhere]">{problem || answer?.error || "The provider gave no reason."}</span>
          </Note>
        )}
        <div className="kv">
          <span className="sec">Asked</span>
          <span>{model ? `One short sentence, to ${model}` : "One short sentence"}</span>
        </div>
      </DialogBody>
      <DialogFoot>
        <Button variant="ghost" busy={busy} onClick={go}>
          Again
        </Button>
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      </DialogFoot>
    </Dialog>
  );
}

/** A new key for an account, in place of an old one or beside it */
export function KeyDialog({ a, old, onClose }: { a: Account; old?: BoughtKey; onClose: () => void }) {
  const readAgain = useReadAgain();
  const checking = useConfirmed();
  const confirmed = useConfirmed({ action: old ? "POST /providers/replace" : "POST /providers" });
  const ranking = useConfirmed({ title: "Use the new key after the first", button: "Save" });
  const [key, setKey] = useState("");
  const [problem, setProblem] = useState("");
  const [checked, setChecked] = useState<CheckAnswer | null>(null);
  const [anyway, setAnyway] = useState(false);
  const busy = checking.busy || confirmed.busy || ranking.busy;
  const body: NewBought = { provider: a.provider, group: a.group ?? 0, group_name: a.name, key: key.trim(), base_url: "", prefix: "", proxy: "", models: [], ...(old && { replaces: { key: old.key, fingerprint: old.fingerprint } }) };

  // a new key starts level with the first
  const putLast = async () => {
    try {
      const keys = (await readAccounts()).find((one) => one.id === a.id)?.keys ?? [];
      const known = new Set(a.keys?.map((k) => k.fingerprint));
      if (!keys.some((k) => known.has(k.fingerprint))) return false;
      const most = Math.max(0, ...keys.filter((k) => known.has(k.fingerprint)).map((k) => k.rank));
      const ranks = keys.map((k) => ({ key: k.key, fingerprint: k.fingerprint, rank: known.has(k.fingerprint) ? k.rank : most + 1 }));
      return !!(await ranking.run(() => changeBought(a, { ranks })));
    } catch {
      // the key is saved, only its place is not
      return false;
    }
  };

  const go = async () => {
    setProblem("");
    if (!key.trim()) return setProblem("Paste the new key.");
    try {
      // a refused key would use up the password
      let seen = checked;
      if (!seen?.ok && !anyway) {
        seen = (await checking.run(() => checkBought(body))) ?? null;
        setChecked(seen);
        if (!seen?.ok) return;
      }
      if (!(await confirmed.run(() => (old ? replaceBought(a, old, key.trim(), anyway) : addBought(body, seen!.reach, anyway))))) return;
    } catch (e) {
      if ((e as { code?: string }).code === "reach_changed") setChecked(null);
      return setProblem(say(e, { ...refusals, key_known: "The account already has this key." }));
    }
    const last = !old && (await putLast());
    onClose();
    toast(old ? anyway ? "The new key is in. The old one is gone from the gateway." : "The new key works. The old one is gone from the gateway." : last ? "The key is saved. It is used when the first is refused or at its limit." : "The key is saved. It is used in turn with the others.");
    await readAgain("accounts");
  };
  return (
    <Dialog title={old ? `Replace a key of ${a.name}` : `Add a key to ${a.name}`} onClose={onClose}>
      <form onSubmit={submit(() => !busy && go())}>
        <DialogBody>
          <p>
            {old ? (
              <>
                The old key is <span className="num">{old.fingerprint}</span>. The gateway uses the new one from the next request on.
              </>
            ) : (
              "The gateway uses it when the first key is refused or at its limit."
            )}
          </p>
          <TextField
            label="New key"
            type="password"
            hint="Checked before it is used."
            value={key}
            onChange={(text) => {
              setKey(text);
              setProblem("");
              setChecked(null);
              setAnyway(false);
            }}
            autoFocus
          />
          {old && <p className="sm sec">Then end the old key at the provider too. The gateway can't do that for you.</p>}
          {checked && !checked.ok && <CheckResult answer={checked} anyway={anyway} onAnyway={setAnyway} />}
          {checked && !old && whoReaches(checked.reach) && <Note tone="look">{whoReaches(checked.reach)}</Note>}
          <ConfirmField c={confirmed} note="Asked every time you replace or add a key you bought." />
          <Problem>{problem}</Problem>
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" busy={busy}>
            Check and save
          </Button>
        </DialogFoot>
      </form>
    </Dialog>
  );
}

type Form = { name: string; note: string; rank: Rank; share: string; address: string; proxy: string };

/** Only what is different, the rest stays as it is */
export function changesOf(was: Form, now: Form, plan: boolean): PlanChange & BoughtChange {
  const out: PlanChange & BoughtChange = {};
  if (now.name.trim() !== was.name) out.new_name = now.name.trim();
  if (now.note.trim() !== was.note) out.note = now.note.trim();
  if (now.rank !== was.rank) out.priority = priorities[now.rank];
  if (now.proxy.trim() !== was.proxy) out.proxy = now.proxy.trim();
  if (plan && now.share.trim() !== was.share) out.weight = Number(now.share);
  if (!plan && now.address.trim() !== was.address) out.base_url = now.address.trim();
  return out;
}

export function Edit({ a, all, onClose }: { a: Account; all: Account[]; onClose: () => void }) {
  const plan = a.kind === "plan";
  const settings = useSettings(a, true);
  if (plan && !settings.data) {
    return (
      <Sheet title={`Edit ${a.name}`} width={520} onClose={onClose}>
        <DialogBody className="grow">{settings.isError ? <Problem>{say(settings.error)}</Problem> : <p className="sec">Reading its settings.</p>}</DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </DialogFoot>
      </Sheet>
    );
  }
  const was: Form = {
    name: a.name,
    note: settings.data?.note ?? a.note,
    rank: rankOf(settings.data?.priority ?? a.priority),
    share: String(settings.data?.weight ?? 1),
    address: a.address ?? "",
    proxy: (plan ? settings.data?.proxy : a.proxy) ?? "",
  };
  return <EditForm a={a} all={all} was={was} onClose={onClose} />;
}

function EditForm({ a, all, was: first, onClose }: { a: Account; all: Account[]; was: Form; onClose: () => void }) {
  const plan = a.kind === "plan";
  const readAgain = useReadAgain();
  // what it was when it opened: a list read again must not undo what is typed
  const [was] = useState(first);
  const [form, setForm] = useState(first);
  const [wrong, setWrong] = useState<{ at: keyof Form | "group" | "key" | "all"; text: string } | null>(null);
  const person = useMe()?.person;
  // a proxy of a plan gets the login, so only owners and the admin key set it
  const proxyLocked = plan && !!person && !person.owner;
  const moveOff = moveLocked(a, !!person && !person.owner);
  const [key, setKey] = useState("");
  const action = plan ? "POST /accounts/settings" : "POST /providers/change";
  const confirmed = useConfirmed({ action, title: `Save ${a.name}`, button: "Save" });
  const set = (field: keyof Form) => (value: string) => {
    setForm((f) => ({ ...f, [field]: value }));
    setWrong(null);
  };
  const error = (at: string) => (wrong?.at === at ? wrong.text : undefined);
  const newWay = form.proxy.trim() !== was.proxy;
  const newAddress = !plan && form.address.trim() !== was.address;
  // the key goes to the new place, so a person shows that they have it. The admin key does not need to
  const keyField = wantsKey(plan, !!person, newAddress || newWay);

  const groups = useAccountGroups().data ?? [];
  const moving = useConfirmed({ action: "POST /accounts/scope", title: `Move ${a.name}`, button: "Move it" });
  const [group, setGroup] = useState(a.scope ?? "");
  const [move, setMove] = useState<ScopeCheck | null>(null);
  const [looking, setLooking] = useState(false);
  const pick = async (next: string) => {
    if (looking) return;
    setGroup(next);
    setMove(null);
    setWrong(null);
    if (next === a.scope) return;
    setLooking(true);
    try {
      setMove(await checkScope(a.id, next));
    } catch (e) {
      setGroup(a.scope ?? "");
      setWrong({ at: "group", text: say(e, scopeWords) });
    } finally {
      setLooking(false);
    }
  };
  const busy = confirmed.busy || moving.busy || looking;

  const save = async () => {
    const change = changesOf(was, form, plan);
    if (!form.name.trim()) return setWrong({ at: "name", text: "Give it a name." });
    if (change.new_name && all.some((b) => b.id !== a.id && b.kind === a.kind && b.name.toLowerCase() === change.new_name!.toLowerCase())) return setWrong({ at: "name", text: "Another account has this name." });
    if (change.weight !== undefined && !/^\d{1,6}$/.test(form.share.trim())) return setWrong({ at: "share", text: "Type a whole number, like 2." });
    const changed = Object.keys(change).length > 0;
    if (!changed && !move) return onClose();
    if (keyField && !key.trim()) return setWrong({ at: "key", text: "Paste a key of this account." });
    setWrong(null);
    try {
      // the group first: another name or address gives a bought key another id
      if (move && !(await moving.run(() => moveTo(a.id, move.to, move.reach)))) return;
      setMove(null);
      if (changed && !(await confirmed.run(() => (plan ? changePlan(a, change) : changeBought(a, keyField ? { ...change, current_key: key.trim() } : change))))) return;
      onClose();
      toast("Saved. It works at once.");
      await readAgain("accounts", "accounts-settings");
    } catch (e) {
      const at = { invalid_name: "name", name_in_use: "name", group_known: "name", invalid_group: "name", invalid_proxy: "proxy", invalid_address: "address", invalid_number: "share", too_long: "note", key_needed: "key", key_mismatch: "key" }[(e as { code?: string }).code ?? ""];
      setWrong({ at: (at as keyof Form | "key") ?? "all", text: say(e, { ...scopeWords, ...changeWords(e, plan), key_twice: "Another account has the same key at this address." }) });
    }
  };
  const keyAsk = (
    <TextField
      label="A key of this account"
      type="password"
      autoComplete="off"
      value={key}
      onChange={(text) => (setKey(text), setWrong(null))}
      error={error("key")}
      hint={`The key goes to the new ${newAddress ? "address" : "way out"}, so the gateway wants to see that you have it.${(a.keys?.length ?? 0) > 1 ? " Any key of this account will do." : ""}`}
      spellCheck={false}
    />
  );
  return (
    <Sheet title={`Edit ${a.name}`} sub="Changes work at once." width={520} stay onClose={onClose}>
      <form className="contents" onSubmit={submit(() => !busy && save())}>
        <DialogBody className="grow">
          <TextField label="Name" value={form.name} onChange={set("name")} error={error("name")} maxLength={plan ? 80 : 64} />
          {!plan && (
            <TextField
              label="Address"
              value={form.address}
              onChange={set("address")}
              error={error("address")}
              hint={moveOff ? severalWords : newAddress ? "Requests then go to the new address, with everything in them." : undefined}
              inputMode="url"
              spellCheck={false}
              disabled={moveOff}
            />
          )}
          {keyField && newAddress && !newWay && keyAsk}
          {newAddress && !newWay && <ConfirmField c={confirmed} note="Asked every time you change the address." />}
          <TextField label={<Optional>Note</Optional>} placeholder="For example, paid by the team" value={form.note} onChange={set("note")} error={error("note")} maxLength={500} />
          <div className="flex flex-col gap-3 empty:hidden">
            <GroupField groups={groups} value={group} onChange={(next) => void pick(next)} />
            {move && (
              <Note tone={move.loses.length ? "out" : "look"} title={move.loses.length ? `${wordList(move.loses)} ${move.loses.length === 1 ? "loses" : "lose"} it.` : "No key loses it."}>
                {move.gains.length ? `${wordList(move.gains)} can use it from then on.` : "No other key gets it."}
              </Note>
            )}
            {move && !newWay && !newAddress && <ConfirmField c={moving} note="Asked every time you move an account to another group." />}
            <Problem>{error("group")}</Problem>
          </div>
          <RankField value={form.rank} onChange={(rank) => setForm((f) => ({ ...f, rank }))}>
            The gateway takes a higher account first. The others wait until it can't answer.
          </RankField>
          {plan && (
            <Field label="Share" error={error("share")} hint="Only counts when Routing is set to By share. Twice the number gets twice the requests.">
              {(tie) => <NumberInput {...tie} className="w-full" min={0} max={999_999} value={form.share} onChange={set("share")} />}
            </Field>
          )}
          <TextField
            label={<Optional>Way out</Optional>}
            placeholder="http://proxy.acme.test:8080"
            value={form.proxy}
            onChange={set("proxy")}
            error={error("proxy")}
            hint={proxyLocked ? "Only an owner can change it: the sign-in of this account goes through it." : moveOff ? "Only an owner can change it, like the address." : newWay && form.proxy.trim() ? "Requests of this account then go through the new address, with everything in them." : "Leave empty to go straight to the internet."}
            inputMode="url"
            spellCheck={false}
            disabled={proxyLocked || moveOff}
          />
          {keyField && newWay && keyAsk}
          {newWay && <ConfirmField c={confirmed} note={`Asked every time you change the way out${newAddress ? " or the address" : ""}.`} />}
          <Problem>{error("all")}</Problem>
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" busy={busy}>
            Save
          </Button>
        </DialogFoot>
      </form>
    </Sheet>
  );
}
