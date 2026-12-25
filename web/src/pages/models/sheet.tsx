import { useQueries } from "@tanstack/react-query";
import { type FormEvent, useMemo, useState } from "react";
import { type Account, leftOf } from "@/api/accounts";
import { api } from "@/api/client";
import { say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { type AccountSettings, type Model, readSettings } from "@/api/models";
import { useCan } from "@/api/session";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/choice";
import { DialogBody, DialogFoot, Sheet } from "@/components/ui/dialog";
import { Input } from "@/components/ui/field";
import { Note } from "@/components/ui/note";
import { Status, Tag, type Tone } from "@/components/ui/status";
import { useConfirmed } from "@/confirm";
import { count, percent, plural } from "@/lib/format";
import { toast } from "@/lib/toast";
import { keyName } from "@/lib/words";
import { useLocked } from "@/shell/page";
import { accountFor, aliasesOf, badName, leftOut, linesOf, meaning, offering, renamed, switched, switches } from "./logic";

/** Each account is one more question to the gateway */
const mostAccounts = 30;
const mostKeys = 40;

type Line = { id: string; name: string; account?: Account; on: boolean; can: boolean; why: string; status: { tone: Tone; text: string } };
type Props = { model: Model; models: Model[]; accounts?: Account[]; keys: string[]; onClose: () => void };

const fileOf = (a: Account) => a.file ?? a.id;

/** One model: which accounts offer it, who may use it, and what else it is called */
export function ModelSheet({ model, models, accounts, keys, onClose }: Props) {
  const can = useCan();
  const locked = useLocked();
  const readAgain = useReadAgain();
  const confirmed = useConfirmed();
  const [flips, setFlips] = useState<Record<string, boolean>>({});
  const [add, setAdd] = useState<string[]>([]);
  const [remove, setRemove] = useState<string[]>([]);
  const [typed, setTyped] = useState("");
  const [wrong, setWrong] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  // the ones that offer it, and those of the same provider that may leave it out
  const { shown, more } = useMemo(() => {
    const from = offering(model, accounts);
    const kinds = new Set(from.map((a) => a.provider));
    const others = (accounts ?? []).filter((a) => a.kind === "plan" && kinds.has(a.provider) && !from.some((one) => one.id === a.id));
    const all = [...from, ...others.map((a) => ({ id: a.id, name: a.name, provider: a.provider, enabled: a.enabled, account: a }))];
    return { shown: all.slice(0, mostAccounts), more: from.length > mostAccounts ? from.length - mostAccounts : 0 };
  }, [model, accounts]);
  const plans = shown.flatMap((one) => (one.account?.kind === "plan" ? [one.account] : []));
  const settings = useQueries({
    queries: plans.map((a) => ({
      queryKey: ["accounts", "settings", fileOf(a)],
      queryFn: ({ signal }: { signal: AbortSignal }) => readSettings(fileOf(a), signal),
      enabled: can("accounts"),
    })),
  });
  const known = new Map(plans.map((a, i) => [a.id, settings[i]?.data]));
  const changeable = can("accounts", "change") && !locked;
  const offers = new Set(offering(model, accounts).map((a) => a.id));

  const lines: Line[] = shown.flatMap((one): Line[] => {
    const own = known.get(one.id);
    const out = own ? leftOut(own.excluded_models, model.id) : "";
    // an account of the same provider that just doesn't have this model
    if (!offers.has(one.id) && !out) return [];
    const bought = one.account?.kind === "bought_key";
    const before = offers.has(one.id) && !isOff(one.account, model.id);
    const on = flips[one.id] ?? before;
    const mayFlip = bought ? can("providers", "change") && !locked && linesOf(one.account, model.id).length > 0 : changeable && !!own && typeof out !== "object";
    return [
      {
        id: one.id,
        name: one.name,
        account: one.account,
        on,
        can: mayFlip,
        why: typeof out === "object" ? `Left out with ${out.pattern}. Change that on the account.` : "",
        status: on ? standing(one.account, one.enabled) : { tone: "paused", text: "Left out" },
      },
    ];
  });

  const mine = [...new Set([...known.values()].flatMap((own) => (own ? aliasesOf(own, model.id) : [])))];
  const names = [...new Set([...model.other_names, ...mine])].filter((name) => !remove.includes(name) && !add.includes(name));
  const mayName = changeable && lines.some((one) => one.account?.kind === "plan");
  const moves = add.flatMap((name) => {
    const now = meaning(name, model.id, models);
    return now ? [{ name, model: now.model }] : [];
  });
  const flipped = lines.filter((one) => one.id in flips && flips[one.id] !== (offers.has(one.id) && !isOff(one.account, model.id)));
  const dirty = flipped.length > 0 || add.length > 0 || remove.length > 0;

  const addName = (e?: FormEvent) => {
    e?.preventDefault();
    const name = typed.trim();
    if (!name) return;
    const now = meaning(name, model.id, models);
    if (badName(name)) return setWrong(badName(name));
    if (now?.own) return setWrong(`${name} is a model itself.`);
    // on a bought key the name is part of the provider's settings
    if (now && now.model.accounts.every((a) => accountFor(accounts, a.id)?.kind !== "plan")) return setWrong(`${name} already means ${now.model.name}, and can't be moved from here.`);
    if ([...names, ...add].some((one) => one.toLowerCase() === name.toLowerCase())) return setWrong("It has this name already.");
    if (remove.includes(name)) setRemove(remove.filter((one) => one !== name));
    else setAdd([...add, name]);
    setTyped("");
    setWrong("");
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError("");
    const done: string[] = [];
    let at = "";
    // one confirmation counts for a few minutes. Where it doesn't, the box comes again
    const send = async (path: string, body: object) => {
      if (!(await confirmed.run(() => api.post(path, body)))) throw new Left();
    };
    try {
      for (const one of flipped) {
        if (one.account?.kind !== "bought_key") continue;
        at = one.name;
        const { provider, group, name, } = one.account;
        await send("/providers/change", { provider, group, name, models: switches(one.account, model.id, one.on) });
        done.push(one.id);
      }
      // a name moves away from every account that has it
      const from = moves.flatMap((one) => offering(one.model, accounts).flatMap((a) => a.account ?? []));
      const touched = new Map<string, Account>();
      for (const one of flipped) if (one.account?.kind === "plan") touched.set(one.id, one.account);
      if (add.length || remove.length) for (const a of [...lines.flatMap((one) => one.account ?? []), ...from]) if (a.kind === "plan") touched.set(a.id, a);
      for (const a of touched.values()) {
        at = a.name;
        // as it is now, someone else may have changed it meanwhile
        const now = await readSettings(fileOf(a));
        const body = patch(now, model.id, { add, remove, here: lines.some((one) => one.id === a.id && one.on), on: flipped.find((one) => one.id === a.id)?.on });
        if (body) await send("/accounts/settings", { name: fileOf(a), ...body });
        done.push(a.id);
      }
      toast("Saved. It works at once.");
      onClose();
    } catch (e) {
      const saved = done.length ? ` ${plural(done.length, "account is", "accounts are")} saved already.` : "";
      if (!(e instanceof Left)) setError(`${at ? `${at}: ` : ""}${say(e)}${saved}`);
      else if (saved) setError(`You left before the end.${saved}`);
    } finally {
      setSaving(false);
      void readAgain("models", "accounts");
    }
  };

  const without = keys.filter((name) => !model.keys?.includes(name)).map(keyName);
  return (
    <Sheet title={<span className="[overflow-wrap:anywhere]">{model.name || model.id}</span>} sub={<span className="[overflow-wrap:anywhere]">Asked for as {model.id}</span>} width={520} onClose={onClose}>
      <DialogBody className="grow">
        <div className="fld" role="group" aria-label="Accounts that offer it">
          <span className="lb">Accounts that offer it</span>
          {lines.length > 0 && (
            <div className="note flex-col">
              {lines.map((one) => (
                <div key={one.id} className="flex flex-wrap items-center gap-x-3">
                  <span className="b min-w-0 flex-1 [overflow-wrap:anywhere]">{one.name}</span>
                  <Status tone={one.status.tone}>{one.status.text}</Status>
                  {(one.can || changeable) && <Switch on={one.on} label={one.name} disabled={!one.can || saving} onChange={(on) => setFlips({ ...flips, [one.id]: on })} />}
                  {one.why && <span className="sm sec basis-full [overflow-wrap:anywhere]">{one.why}</span>}
                </div>
              ))}
            </div>
          )}
          {more > 0 && <span className="sm sec">And {count(more)} more.</span>}
          {settings.some((q) => q.isError) && <span className="sm warn">Some accounts could not be read, so they can't be changed here right now.</span>}
          <span className="sm sec">{lines.some((one) => one.can) ? "Switch it off to leave this model out on one account." : changeable ? "None of these can be changed here." : "Your role can look at this, but not change it."}</span>
        </div>
        {model.keys && (
          <div className="fld" role="group" aria-label="Keys that may use it">
            <span className="lb">Keys that may use it</span>
            <span className="flex flex-wrap gap-[5px]">
              {model.keys.slice(0, mostKeys).map((name) => (
                <Tag key={name}>
                  <span className="max-w-[320px] truncate">{keyName(name)}</span>
                </Tag>
              ))}
              {model.keys.length > mostKeys && <Tag>{count(model.keys.length - mostKeys)} more</Tag>}
              {!model.keys.length && <span className="sec">No key yet</span>}
            </span>
            <span className="sm sec [overflow-wrap:anywhere]">Not: {without.length ? (without.length > 8 ? `${without.slice(0, 7).join(", ")} and ${count(without.length - 7)} more` : without.join(", ")) : "nobody"}</span>
          </div>
        )}
        <div className="fld" role="group" aria-label="Other names">
          <span className="lb">Other names</span>
          <span className="sm sec">Apps can ask for these names too. Change the model behind a name, and no app has to change.</span>
          {names.length + add.length > 0 && (
            <span className="flex flex-wrap gap-[5px]">
              {[...names, ...add].map((name) => {
                const fresh = add.includes(name);
                return (
                  <Tag key={name} className="h-auto min-h-[22px]">
                    <span className="[overflow-wrap:anywhere]">{name}</span>
                    {mayName && (fresh || mine.includes(name)) && (
                      <button type="button" className="lnk flex items-center" aria-label={`Remove ${name}`} onClick={() => (fresh ? setAdd(add.filter((one) => one !== name)) : setRemove([...remove, name]))}>
                        <Icon name="x" size={12} />
                      </button>
                    )}
                  </Tag>
                );
              })}
            </span>
          )}
          {!mayName && !names.length && <span className="sec">None</span>}
          {mayName && (
            <form className="flex gap-2" onSubmit={addName}>
              <Input
                className="num flex-1 placeholder:font-sans"
                aria-label="New name"
                placeholder="For example cheap"
                value={typed}
                aria-invalid={!!wrong}
                aria-describedby={wrong ? "name-wrong" : undefined}
                onChange={(e) => {
                  setTyped(e.target.value);
                  setWrong("");
                }}
              />
              <Button type="submit">Add</Button>
            </form>
          )}
          {wrong && (
            <p className="sm bad" role="alert" id="name-wrong">
              {wrong}
            </p>
          )}
          {moves.map((one) => (
            <p key={one.name} className="sm warn" role="status">
              {one.name} already means {one.model.name}. Adding it here moves it.
            </p>
          ))}
        </div>
        {error && (
          <Note tone="out" role="alert">
            {error}
          </Note>
        )}
      </DialogBody>
      <DialogFoot>
        <Button variant="ghost" onClick={onClose}>
          {mayName || lines.some((one) => one.can) ? "Cancel" : "Close"}
        </Button>
        {(mayName || lines.some((one) => one.can)) && (
          <Button variant="primary" disabled={!dirty} busy={saving} onClick={save}>
            Save
          </Button>
        )}
      </DialogFoot>
    </Sheet>
  );
}

/** The person closed the box */
class Left extends Error {}

const isOff = (a: Account | undefined, id: string) => linesOf(a, id).length > 0 && linesOf(a, id).every((m) => !m.on);

/** What to send for one account, null when nothing changes on it */
function patch(now: AccountSettings, id: string, want: { add: string[]; remove: string[]; here: boolean; on?: boolean }) {
  const aliases = renamed(now.aliases, id, want);
  const excluded = want.on === undefined ? now.excluded_models : switched(now.excluded_models, id, want.on);
  const body = {
    ...(JSON.stringify(aliases) !== JSON.stringify(now.aliases) && { aliases }),
    ...(JSON.stringify(excluded) !== JSON.stringify(now.excluded_models) && { excluded_models: excluded }),
  };
  return Object.keys(body).length ? body : null;
}

function standing(a: Account | undefined, enabled: boolean): Line["status"] {
  if (!enabled || a?.enabled === false) return { tone: "paused", text: "Off" };
  if (a?.state === "needs_sign_in") return { tone: "out", text: "Signed out" };
  if (a?.state === "error") return { tone: "out", text: "Does not work" };
  if (a?.state === "limit_reached") return { tone: "full", text: "Limit reached" };
  if (a?.state === "resting") return { tone: "soon", text: "Rests" };
  const left = a ? Math.min(leftOf(a, "5h") ?? 101, leftOf(a, "week") ?? 101) : 101;
  return left < 10 ? { tone: "full", text: `${percent(left)} left` } : { tone: "ok", text: "Works" };
}
