import { type FormEvent, type ReactNode, useState } from "react";
import { api, part } from "@/api/client";
import { say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import type { KeyList, KeyRules } from "@/api/keys";
import { useModels } from "@/api/models";
import { useCan } from "@/api/session";
import { Button } from "@/components/ui/button";
import { DialogBody, DialogFoot, Sheet } from "@/components/ui/dialog";
import { TextField } from "@/components/ui/field";
import { Note } from "@/components/ui/note";
import { useConfirmed } from "@/confirm";
import { plural } from "@/lib/format";
import { toast } from "@/lib/toast";
import { list as listed } from "@/lib/words";
import { ChooseField, namesIn, NextField } from "./choose";
import { type Expiry, ExpiryField, expiryRule, LimitsField, limitRules, limitsText, limitsWrong, ModelsField, Problem, TypeName } from "./fields";
import { badName, type Choice, nameFrom, type Row, rulesDiff } from "./logic";
import { answersLine, bodyOf, canFollow, changes, type Draft, draftLine, draftOf, followersOf, followsNow, missing, nextFor, nextOf, noDraft, noNext, refusals, repairs, sameDraft, saveBody, seenOf } from "./turns";
import { useUndo } from "./undo";

type FormProps = { title: string; sub?: string; foot?: ReactNode; bad?: boolean; problem: string; busy: boolean; onSave: () => void; onClose: () => void; children: ReactNode; button?: string };

function FormSheet({ title, sub = "The key stays the same. Changes work at once.", foot, bad, problem, busy, onSave, onClose, children, button = "Save" }: FormProps) {
  return (
    <Sheet title={title} sub={sub} stay onClose={onClose}>
      <form
        className="contents"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (!busy) onSave();
        }}
      >
        <DialogBody className="grow">{children}</DialogBody>
        {problem && (
          <div className="px-[22px] pb-3">
            <Problem text={problem} />
          </div>
        )}
        <DialogFoot>
          <span className={`sm grow self-center [overflow-wrap:anywhere] ${bad ? "bad" : "sec"}`} role={bad ? "alert" : undefined}>
            <span className="line-clamp-2">{foot}</span>
          </span>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" busy={busy}>
            {button}
          </Button>
        </DialogFoot>
      </form>
    </Sheet>
  );
}

/** Runs the same change for several keys, one after the other. Says which are left */
export async function forEach(names: string[], one: (name: string) => Promise<unknown>, words = refusals) {
  const left: string[] = [];
  let why = "";
  for (const [i, name] of names.entries()) {
    try {
      // left the box for the password: the others would only ask again
      if ((await one(name)) === undefined) return { left: names.slice(i).concat(left), why: why || "Not all of them are changed." };
    } catch (e) {
      left.push(name);
      why ||= `${name}: ${say(e, words)}`;
    }
  }
  return { left, why };
}

type AccessProps = { rows: Row[]; list?: KeyList; choices: Choice[]; /** opens with the choice of another key */ asSame?: boolean; onClose: () => void; onSaved?: (left: string[]) => void };

/** Who answers for one key, or for several at once */
export function AccessSheet({ rows, list, choices, asSame, onClose, onSaved }: AccessProps) {
  const readAgain = useReadAgain();
  const undo = useUndo();
  const confirmed = useConfirmed();
  const one = rows.length === 1 ? rows[0]! : null;
  const [names, setNames] = useState(rows.map((r) => r.name));
  // as it was when this opened: the list is read again behind it
  const [seen, setSeen] = useState(() => new Map(rows.map((r) => [r.name, r.key])));
  const before = one ? seen.get(one.name) : undefined;
  const was = draftOf(before);
  const wasNext = nextOf(before?.answers);
  const [draft, setDraft] = useState<Draft>(asSame && was.same === null ? { ...was, same: "" } : was);
  const [next, setNext] = useState(wasNext);
  const [typed, setTyped] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const then = nextFor(draft, next);
  const models = useModels("", useCan()("accounts") && then.on);
  const nameOf = namesIn(choices);
  const locked = !!one?.key?.protected;
  const followers = [...new Set(rows.flatMap(followersOf))].filter((name) => !rows.some((r) => r.name === name));
  const gap = missing(draft) || (draft.same === null && then.on && !then.models.length ? "Pick the model to go on with" : "");
  const what = one && !gap ? changes(was, draft, { was: wasNext, now: next }, nameOf, (id) => models.data?.find((m) => m.id === id)?.name || id) : [];
  const cut = !!one && draft.same === null && was.ids.some((id) => !draft.ids.includes(id));
  if (one && !gap && !what.length && repairs(before, list)) what.push("The accounts in the config file are put right: what you see here counts again.");
  const still = !!one && !gap && !what.length;
  const without = one || !noNext(draft) ? [] : rows.filter((r) => nextOf(r.key?.answers).on).map((r) => r.name);

  const save = async () => {
    setTried(true);
    if (gap || still || (locked && typed !== one!.name)) return;
    setBusy(true);
    setProblem("");
    // somebody else may have saved while this was open
    try {
      const now = new Map((await api.get<KeyList>("/consumers")).consumers.map((k) => [k.name, k]));
      const moved = names.filter((name) => seenOf(now.get(name)) !== seenOf(seen.get(name)));
      if (moved.length) {
        setSeen(now);
        setBusy(false);
        void readAgain("keys");
        const line = one && now.has(one.name) ? ` Now it is: ${answersLine(now.get(one.name)!.answers, nameOf)}.` : "";
        return setProblem(`Somebody changed who answers for ${listed(moved, 5)} in the meantime. Nothing was saved, and what you picked is still here.${line} Look again, then save to replace it.`);
      }
    } catch (e) {
      setBusy(false);
      return setProblem(say(e));
    }
    const whole = !one || was.same !== null || !sameDraft(was, draft) || repairs(before, list);
    const bodyFor = (name: string) => {
      const had = nextOf(seen.get(name)?.answers);
      return { ...saveBody(draft, { was: had, now: one ? next : had }, whole), ...(locked && { confirm_name: typed }) };
    };
    const { left, why } = await forEach(names, (name) => confirmed.run(() => api.put(`/consumers/${part(name)}/accounts`, bodyFor(name))), draft.same === null ? { ...refusals, ...followsNow } : refusals);
    setBusy(false);
    void readAgain("keys", "accounts", "models", "audit");
    onSaved?.(left);
    if (left.length) {
      setNames(left);
      return setProblem(names.length > 1 ? `${plural(left.length, "key")} not changed. ${why}` : why.replace(`${names[0]}: `, ""));
    }
    if (one) toast({ text: "Saved. It works at once.", undo: () => undo.run(one.name, locked ? typed : undefined) });
    else toast(`${plural(rows.length, "key")} changed`);
    onClose();
  };

  return (
    <FormSheet
      title={one ? `Who answers for ${one.name}` : `Who answers for ${plural(rows.length, "key")}`}
      sub={one ? undefined : "The keys stay the same. Changes work at once."}
      foot={gap || (still ? "Nothing is changed yet" : draftLine(draft, nameOf))}
      bad={tried && !!gap}
      problem={problem}
      busy={busy}
      onSave={save}
      onClose={onClose}
    >
      <ChooseField value={draft} onChange={setDraft} choices={choices} main={list?.default_scope ?? "main"} follow={canFollow(list, rows.map((r) => r.name))} />
      {one && draft.same === null && draft.ids.length > 0 && <NextField value={then} onChange={setNext} closed={noNext(draft)} reach={draft.ids} allowed={one.key?.rules?.models} />}
      {!gap && !still && (
        <Note tone="look" title="What changes">
          {what.map((text) => (
            <p key={text}>{text}</p>
          ))}
          {!one && <p>All {rows.length} keys get this. Each goes on by itself after that{draft.same ? `, as long as it follows ${draft.same}` : ""}.</p>}
          {without.length > 0 && <p>{listed(without, 5)} no longer {without.length === 1 ? "goes" : "go"} on with another model: the order of the gateway has none.</p>}
          {followers.length > 0 && (
            <p>
              {listed(followers, 5)} {followers.length === 1 ? "follows" : "follow"} {one ? "this key" : "one of these keys"} and {followers.length === 1 ? "changes" : "change"} too.
            </p>
          )}
          <p>
            Running sessions follow from their next request. A conversation stays on its account while that works.
            {cut && " One that has to move is read again once, at full price."}
          </p>
        </Note>
      )}
      {locked && <TypeName word={one!.name} value={typed} onChange={setTyped} error={tried && typed !== one!.name ? "This key was made outside of the back office. Type its name to change it." : undefined} />}
    </FormSheet>
  );
}

/** Note, models, limits and end date of one key */
export function EditSheet({ row, list, onClose }: { row: Row; list?: KeyList; onClose: () => void }) {
  const can = useCan();
  const readAgain = useReadAgain();
  const confirmed = useConfirmed();
  const key = row.key!;
  const [note, setNote] = useState(key.note ?? "");
  const [models, setModels] = useState<string[] | null>(key.rules?.models?.length ? key.rules.models : null);
  const [limits, setLimits] = useState(limitsText(key.rules));
  const [expiry, setExpiry] = useState<Expiry>(key.rules?.expires_at ? "keep" : "never");
  const [typed, setTyped] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const noModel = models?.length === 0 ? "Pick at least one model, or allow all." : "";

  const save = async () => {
    setTried(true);
    if (noModel || limitsWrong(limits) || (key.protected && typed !== row.name)) return;
    const next = limitRules(limits);
    const kept = limitsText(key.rules);
    // a number that was not touched keeps its exact value
    if (limits.day === kept.day) delete next.tokens_per_day;
    if (limits.month === kept.month) delete next.tokens_per_month;
    const rules = rulesDiff(key.rules, { models, ...next, ...expiryRule(expiry) });
    const text = note.trim();
    setBusy(true);
    setProblem("");
    try {
      if (Object.keys(rules).length) {
        const done = await confirmed.run(() => api.patch(`/consumers/${part(row.name)}/rules`, { ...rules, ...(key.protected && { confirm_name: typed }) }));
        if (!done) return;
      }
      if (text !== (key.note ?? "")) {
        const done = await confirmed.run(() => api.put(`/consumers/${part(row.name)}/note`, { note: text }));
        if (!done) return;
      }
      toast("Saved. It works at once.");
      onClose();
    } catch (e) {
      setProblem(say(e));
    } finally {
      setBusy(false);
      void readAgain("keys", "models", "audit");
    }
  };

  return (
    <FormSheet title={`Edit ${row.name}`} problem={problem} busy={busy} onSave={save} onClose={onClose}>
      <TextField label={<>Note <span className="dim font-normal">optional</span></>} hint="What it is for, and whose it is. For an app the gateway doesn't know, the list shows this as its name." value={note} onChange={setNote} placeholder="Shop bot, Alex" maxLength={200} />
      {key.template ? (
        <p className="sm sec">Its models and limits come from the template {key.template} in the config file, so they change there.</p>
      ) : (
        <>
          <ModelsField value={models} onChange={setModels} reach={key.accounts.map((a) => a.id)} mayList={can("accounts")} error={tried ? noModel : ""} />
          <LimitsField value={limits} onChange={setLimits} noStore={list?.limits_available === false} />
        </>
      )}
      <ExpiryField value={expiry} onChange={setExpiry} now={key.rules?.expires_at} />
      {key.protected && <TypeName word={row.name} value={typed} onChange={setTyped} error={tried && typed !== row.name ? "This key was made outside of the back office. Type its name to change it." : undefined} />}
    </FormSheet>
  );
}

/** Limits for several keys. A field left empty changes nothing */
export function LimitsSheet({ rows, list, onClose, onSaved }: { rows: Row[]; list?: KeyList; onClose: () => void; onSaved: (left: string[]) => void }) {
  const readAgain = useReadAgain();
  const confirmed = useConfirmed();
  const [names, setNames] = useState(rows.map((r) => r.name));
  const [limits, setLimits] = useState(limitsText());
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const rules: KeyRules = Object.fromEntries(Object.entries(limitRules(limits)).filter(([, v]) => v !== null));
  const none = !Object.keys(rules).length;

  const save = async () => {
    setTried(true);
    if (none || limitsWrong(limits)) return;
    setBusy(true);
    setProblem("");
    const { left, why } = await forEach(names, (name) => confirmed.run(() => api.patch(`/consumers/${part(name)}/rules`, rules)));
    setBusy(false);
    void readAgain("keys", "audit");
    onSaved(left);
    if (left.length) {
      setNames(left);
      return setProblem(`${plural(left.length, "key")} not changed. ${why}`);
    }
    toast(`${plural(rows.length, "key")} changed`);
    onClose();
  };
  return (
    <FormSheet title={`Limits of ${plural(rows.length, "key")}`} sub="Each key gets these limits for itself. They work at once." foot={tried && none ? "Write at least one limit" : rows.map((r) => r.name).join(", ")} bad={tried && none} problem={problem} busy={busy} onSave={save} onClose={onClose}>
      <LimitsField value={limits} onChange={setLimits} noStore={list?.limits_available === false} keep />
      <p className="sm sec">A field you leave empty stays as it is on each key.</p>
    </FormSheet>
  );
}

/** A key without a name gets one, and only the accounts it needs */
export function NameSheet({ row, list, choices, onClose, onNamed }: { row: Row; list?: KeyList; choices: Choice[]; onClose: () => void; onNamed: (name: string) => void }) {
  const readAgain = useReadAgain();
  const confirmed = useConfirmed();
  // what people call it already, in the form a name has
  const [name, setName] = useState(() => (row.nameless ? "" : nameFrom(row.name)));
  const [draft, setDraft] = useState(noDraft);
  const [typed, setTyped] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const gap = missing(draft);
  const reaches = draftLine(draft, namesIn(choices));
  const wrong = list?.consumers.some((k) => k.name === name) ? "This name is taken. Pick another one." : badName(name) ? "Use lower-case letters, digits, dashes and underscores. Start with a letter or a digit." : "";
  const save = async () => {
    setTried(true);
    if (gap || wrong || (row.own && typed !== row.code)) return;
    setBusy(true);
    setProblem("");
    try {
      const done = await confirmed.run(() => api.post(`/keys/${part(row.code)}/name`, { index: row.index, name, ...bodyOf(draft, row.own), ...(row.own && { confirm_name: typed }) }));
      if (!done) return;
      toast(`The key is called ${name} now`);
      await readAgain("keys", "accounts", "models", "usage");
      onNamed(name);
    } catch (e) {
      setProblem(say(e, refusals));
      void readAgain("keys");
    } finally {
      setBusy(false);
    }
  };
  return (
    <FormSheet title="Choose its accounts" sub="The key stays the same, and its programs go on working. It also gets a name that does not change." foot={gap || reaches} bad={tried && !!gap} problem={problem} busy={busy} onSave={save} onClose={onClose}>
      <TextField label="Name" value={name} onChange={(text) => setName(text.toLowerCase().replace(/\s+/g, "-"))} placeholder="shop-bot" error={tried ? wrong || undefined : undefined} autoFocus spellCheck={false} autoCapitalize="none" maxLength={63} />
      <ChooseField value={draft} onChange={setDraft} choices={choices} main={list?.default_scope ?? "main"} follow={canFollow(list)} plain={row.own} />
      <Note tone="look" title="From then on it reaches only these accounts">
        Now it reaches everything in {row.group}, also accounts you add later.
      </Note>
      {row.own && <TypeName word={row.code} value={typed} onChange={setTyped} error={tried && typed !== row.code ? "This is the gateway's own key. Type its code to name it." : undefined} />}
    </FormSheet>
  );
}
