import { type FormEvent, type ReactNode, useState } from "react";
import { api, part } from "@/api/client";
import { say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import type { KeyList, KeyRules } from "@/api/keys";
import { useCan } from "@/api/session";
import { Button } from "@/components/ui/button";
import { DialogBody, DialogFoot, Sheet } from "@/components/ui/dialog";
import { TextField } from "@/components/ui/field";
import { Note } from "@/components/ui/note";
import { useConfirmed } from "@/confirm";
import { plural } from "@/lib/format";
import { toast } from "@/lib/toast";
import { type Expiry, ExpiryField, expiryRule, LimitsField, limitRules, limitsText, limitsWrong, ModelsField, noSource, Problem, SourceField, sourceBody, sourceMissing, sourceText, TypeName } from "./fields";
import { badName, type Choice, nameFrom, type Row, rulesDiff } from "./logic";
import { useReach } from "./new";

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
export async function forEach(names: string[], one: (name: string) => Promise<unknown>) {
  const left: string[] = [];
  let why = "";
  for (const [i, name] of names.entries()) {
    try {
      // left the box for the password: the others would only ask again
      if ((await one(name)) === undefined) return { left: names.slice(i).concat(left), why: why || "Not all of them are changed." };
    } catch (e) {
      left.push(name);
      why ||= `${name}: ${say(e)}`;
    }
  }
  return { left, why };
}

type AccessProps = { rows: Row[]; list?: KeyList; choices: Choice[]; onClose: () => void; onSaved?: (left: string[]) => void };

/** Other accounts for one key, or for several at once */
export function AccessSheet({ rows, list, choices, onClose, onSaved }: AccessProps) {
  const readAgain = useReadAgain();
  const confirmed = useConfirmed();
  const one = rows.length === 1 ? rows[0]! : null;
  const [names, setNames] = useState(rows.map((r) => r.name));
  const [source, setSource] = useState(one?.key ? { by: one.key.pool ? ("pool" as const) : ("accounts" as const), ids: one.key.accounts.map((a) => a.id), pool: one.key.pool ?? "" } : noSource);
  const [typed, setTyped] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const reach = useReach(source);
  const missing = sourceMissing(source);
  const locked = !!one?.key?.protected;
  // a pool whose accounts have no name here: what stops is not known
  const cut = one && !reach.includes("") ? one.accounts.filter((a) => !reach.includes(a.id)).map((a) => a.name) : [];
  const was = one?.key?.pool;

  const save = async () => {
    setTried(true);
    if (missing || (locked && typed !== one.name)) return;
    setBusy(true);
    setProblem("");
    const body = { ...sourceBody(source), ...(locked && { confirm_name: typed }) };
    const { left, why } = await forEach(names, (name) => confirmed.run(() => api.put(`/consumers/${part(name)}/${source.by === "pool" ? "pool" : "accounts"}`, body)));
    setBusy(false);
    void readAgain("keys", "accounts", "pools", "models", "audit");
    onSaved?.(left);
    if (left.length) {
      setNames(left);
      return setProblem(names.length > 1 ? `${plural(left.length, "key")} not changed. ${why}` : why.replace(`${names[0]}: `, ""));
    }
    toast(one ? "The accounts are changed. It works at once." : `${plural(rows.length, "key")} changed`);
    onClose();
  };

  return (
    <FormSheet title={one ? `Accounts of ${one.name}` : `Accounts of ${plural(rows.length, "key")}`} sub={one ? undefined : "The keys stay the same. Changes work at once."} foot={sourceText(source, choices)} bad={tried && !!missing} problem={problem} busy={busy} onSave={save} onClose={onClose}>
      <SourceField value={source} onChange={setSource} choices={choices} main={list?.default_scope ?? "main"} />
      {!missing &&
        (cut.length > 0 ? (
          <Note tone="look" title={`${cut.length > 3 ? plural(cut.length, "account") : cut.join(" and ")} ${cut.length === 1 ? "stops" : "stop"} at once for this key`}>
            Its open sessions go on with {reach.length === 1 ? (choices.find((c) => c.id === reach[0])?.name ?? "the other account") : "one of the other accounts"} at their next request. Each conversation is then read again once, at full price.
          </Note>
        ) : (
          <Note tone="soon" title="Requests follow this at once">
            No restart{one ? ", and you can undo it" : ""}.
          </Note>
        ))}
      {one && was && (source.by !== "pool" || source.pool !== was) && (
        <p className="sm sec">
          After saving, {one.name} no longer uses the pool {was}.
        </p>
      )}
      {locked && <TypeName word={one.name} value={typed} onChange={setTyped} error={tried && typed !== one.name ? "This key was made outside of the back office. Type its name to change it." : undefined} />}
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
  const [source, setSource] = useState(noSource);
  const [typed, setTyped] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const missing = sourceMissing(source);
  const wrong = list?.consumers.some((k) => k.name === name) ? "This name is taken. Pick another one." : badName(name) ? "Use lower-case letters, digits, dashes and underscores. Start with a letter or a digit." : "";
  const save = async () => {
    setTried(true);
    if (missing || wrong || (row.own && typed !== row.code)) return;
    setBusy(true);
    setProblem("");
    try {
      const done = await confirmed.run(() => api.post(`/keys/${part(row.code)}/name`, { index: row.index, name, ...sourceBody(source), ...(row.own && { confirm_name: typed }) }));
      if (!done) return;
      toast(`The key is called ${name} now`);
      await readAgain("keys", "accounts", "pools", "models", "usage");
      onNamed(name);
    } catch (e) {
      setProblem(say(e));
      void readAgain("keys");
    } finally {
      setBusy(false);
    }
  };
  return (
    <FormSheet title="Choose its accounts" sub="The key stays the same, and its programs go on working. It also gets a name that does not change." foot={sourceText(source, choices)} bad={tried && !!missing} problem={problem} busy={busy} onSave={save} onClose={onClose}>
      <TextField label="Name" value={name} onChange={(text) => setName(text.toLowerCase().replace(/\s+/g, "-"))} placeholder="shop-bot" error={tried ? wrong || undefined : undefined} autoFocus spellCheck={false} autoCapitalize="none" maxLength={63} />
      <SourceField value={source} onChange={setSource} choices={choices} main={list?.default_scope ?? "main"} noPool={row.own} />
      <Note tone="look" title="From then on it reaches only these accounts">
        Now it reaches everything in {row.group}, also accounts you add later.
      </Note>
      {row.own && <TypeName word={row.code} value={typed} onChange={setTyped} error={tried && typed !== row.code ? "This is the gateway's own key. Type its code to name it." : undefined} />}
    </FormSheet>
  );
}
