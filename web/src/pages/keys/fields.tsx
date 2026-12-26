import { useEffect, useMemo, useState } from "react";
import { noRight } from "@/api/errors";
import { useNamesAccounts } from "@/api/session";
import type { KeyRules } from "@/api/keys";
import { Icon } from "@/components/icon";
import { RadioCards, Segmented } from "@/components/ui/choice";
import { Field, Input, NumberInput, SearchInput, Select, TextField } from "@/components/ui/field";
import { Loaded } from "@/components/ui/states";
import { cn } from "@/lib/cn";
import { count, useTimes } from "@/lib/format";
import { useModels } from "@/api/models";
import { usePools } from "./data";
import { type Choice, howFull, inDays, notWith, poolText, readAmount, writeAmount } from "./logic";

export type Source = { by: "accounts" | "pool"; ids: string[]; pool: string };
export const noSource: Source = { by: "accounts", ids: [], pool: "" };

/** Why the source can't be saved, "" when it can */
export const sourceMissing = (s: Source) => (s.by === "pool" ? (s.pool ? "" : "Pick a pool") : s.ids.length ? "" : "Pick at least one account");
export const sourceBody = (s: Source) => (s.by === "pool" ? { pool: s.pool } : { accounts: s.ids });
export function sourceText(s: Source, choices: Choice[]) {
  if (s.by === "pool" && s.pool) return `Pool ${s.pool}`;
  return sourceMissing(s) || s.ids.map((id) => choices.find((c) => c.id === id)?.name ?? id).join(", ");
}

type SourceProps = { value: Source; onChange: (s: Source) => void; choices: Choice[]; main: string; noPool?: boolean };

/** What a key can use: accounts picked by hand, or a pool */
export function SourceField({ value, onChange, choices, main, noPool }: SourceProps) {
  const pools = usePools(!noPool);
  // without the right to see accounts the gateway refuses a request that names one
  const names = useNamesAccounts();
  const closed = !names && value.by === "accounts";
  useEffect(() => {
    if (closed && !noPool) onChange({ ...value, by: "pool" });
  }, [closed, noPool, onChange, value]);
  if (!names && (noPool || closed)) {
    return (
      <div className="fld" role="group" aria-label="What it can use">
        <span className="lb">What it can use</span>
        <p className="note sec">Picking accounts takes the right to see them. {noRight}</p>
      </div>
    );
  }
  return (
    <div className="fld" role="group" aria-label="What it can use">
      <div className="flex items-center justify-between gap-3">
        <span className="lb">What it can use</span>
        {!noPool && names && (
          <Segmented
            label="Accounts or a pool"
            className="bg-background"
            value={value.by}
            onChange={(by) => onChange({ ...value, by })}
            items={[
              { value: "accounts", label: "Accounts" },
              { value: "pool", label: "A pool" },
            ]}
          />
        )}
      </div>
      {!names && <p className="sm sec">Picking accounts one by one takes the right to see them. {noRight} Pick a pool.</p>}
      {value.by === "accounts" ? (
        <Accounts picked={value.ids} onPick={(ids) => onChange({ ...value, ids })} choices={choices} main={main} />
      ) : (
        <Loaded what="The pools" query={pools}>
          {({ pools }) =>
            pools.length ? (
              <>
                <RadioCards label="Pool" value={value.pool} onChange={(pool) => onChange({ ...value, pool })} items={pools.map((p) => ({ value: p.name, label: p.name, note: poolText(p, choices), disabled: !p.accounts.length }))} />
                <p className="sm sec">Change the pool later, and this key follows.</p>
              </>
            ) : (
              <p className="note sec">{names ? "There is no pool yet. Pick accounts, or make a pool on the page Pools." : `There is no pool yet, and picking accounts takes the right to see them. ${noRight}`}</p>
            )
          }
        </Loaded>
      )}
    </div>
  );
}

function Accounts({ picked, onPick, choices, main }: { picked: string[]; onPick: (ids: string[]) => void; choices: Choice[]; main: string }) {
  const [text, setText] = useState("");
  const [kind, setKind] = useState("");
  const kinds = [...new Set(choices.map((c) => c.kind))].sort();
  const on = choices.filter((c) => picked.includes(c.id));
  const shown = choices.filter((c) => (!kind || c.kind === kind) && c.name.toLowerCase().includes(text.trim().toLowerCase()));
  // accounts of the key that the gateway doesn't have any more
  const gone = picked.filter((id) => !choices.some((c) => c.id === id));
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <SearchInput label="Find an account by name" placeholder="Find by name" value={text} onChange={setText} className="max-w-none! flex-[1_1_150px]!" />
        <div className="flex-[0_1_180px]">
          <Select label="Provider" value={kind} onChange={setKind} options={[{ value: "", label: "Every provider" }, ...kinds.map((k) => ({ value: k, label: k }))]} />
        </div>
      </div>
      <div className="note max-h-[340px] flex-col gap-0! overflow-y-auto px-1.5! py-1!">
        {gone.map((id) => (
          <Pick key={id} on name={id} text="Gone" tone="bad" onPick={() => onPick(picked.filter((one) => one !== id))} />
        ))}
        {shown.map((c) => {
          const checked = picked.includes(c.id);
          const why = checked ? "" : notWith(c, on, main);
          const full = howFull(c);
          return (
            <Pick
              key={c.id}
              on={checked}
              name={c.name}
              kind={c.kind}
              why={why}
              text={full.text}
              tone={full.tone}
              onPick={() => onPick(checked ? picked.filter((id) => id !== c.id) : [...picked, c.id])}
            />
          );
        })}
        {!shown.length && <p className="sec px-2 py-2.5">{choices.length ? "No account fits. Try another name or provider." : "There is no account yet. Add one on the page Accounts first."}</p>}
      </div>
    </>
  );
}

type PickProps = { on: boolean; name: string; kind?: string; why?: string; text?: string; tone?: string; onPick: () => void };

function Pick({ on, name, kind, why, text, tone, onPick }: PickProps) {
  return (
    <button type="button" role="checkbox" className="pk shrink-0" aria-checked={on} aria-disabled={!!why} onClick={() => !why && onPick()}>
      <span className={cn("cb", on && "bon", why && "bno")} aria-hidden="true">
        {on && <Icon name="check" size={12} width={2.4} />}
      </span>
      <span className="min-w-0 grow text-left [overflow-wrap:anywhere]">
        <span className="b">{name}</span> <span className="dim">{kind}</span>
        {why && <span className="sm warn block">{why}</span>}
      </span>
      {text && <span className={cn("sm shrink-0 whitespace-nowrap", tone)}>{text}</span>}
    </button>
  );
}

type ModelsProps = { value: string[] | null; onChange: (models: string[] | null) => void; reach: string[]; mayList: boolean; error?: string };

/** null is every model. `reach` are the accounts the key gets */
export function ModelsField({ value, onChange, reach, mayList, error }: ModelsProps) {
  const [text, setText] = useState("");
  const models = useModels("", mayList && value !== null);
  const known = useMemo(
    () => (models.data ?? []).filter((m) => m.accounts.some((a) => a.enabled && reach.includes(a.id))).map((m) => ({ id: m.id, also: m.other_names ?? [] })),
    [models.data, reach],
  );
  const typed = text.trim();
  const fits = (id: string) => id.toLowerCase().includes(typed.toLowerCase());
  const own = (value ?? []).filter((id) => !known.some((m) => m.id === id));
  const shown = known.filter((m) => fits(m.id) || m.also.some(fits));
  const flip = (id: string) => value && onChange(value.includes(id) ? value.filter((one) => one !== id) : [...value, id]);
  const add = () => {
    if (typed && !/\s/.test(typed) && value && !value.includes(typed)) onChange([...value, typed]);
    setText("");
  };
  const fresh = typed && !/\s/.test(typed) && !known.some((m) => m.id === typed) && !own.includes(typed);
  return (
    <div className="fld" role="group" aria-label="Models">
      <span className="lb">Models</span>
      <Segmented
        label="Models"
        className="bg-background"
        value={value === null ? "all" : "pick"}
        onChange={(v) => onChange(v === "all" ? null : (value ?? []))}
        items={[
          { value: "all", label: "All" },
          { value: "pick", label: "Pick models" },
        ]}
      />
      {value !== null && (
        <>
          <SearchInput label="Find a model" placeholder="Find a model, or type a name like claude-*" value={text} onChange={setText} className="mt-1 max-w-none! flex-none!" />
          <div className="note max-h-[260px] flex-col gap-0! overflow-y-auto px-1.5! py-1!">
            {fresh && (
              <button type="button" className="pk shrink-0" onClick={add}>
                <Icon name="plus" size={16} className="mt-0.5 shrink-0" />
                <span className="text-left [overflow-wrap:anywhere]">
                  Add <span className="b">{typed}</span>
                </span>
              </button>
            )}
            {own.filter(fits).map((id) => (
              <Pick key={id} on name={id} kind={id.includes("*") ? "every model that fits" : ""} text={!id.includes("*") && models.isSuccess && reach.length ? "On none of these accounts" : ""} tone="warn" onPick={() => flip(id)} />
            ))}
            {shown.slice(0, 200).map((m) => (
              <Pick key={m.id} on={value.includes(m.id)} name={m.id} kind={m.also.length ? `also ${m.also.slice(0, 3).join(", ")}` : ""} onPick={() => flip(m.id)} />
            ))}
            {!shown.length && !own.some(fits) && !fresh && (
              <p className="sec px-2 py-2.5">
                {models.isLoading ? "Getting the models" : models.isError || !mayList ? "The models can't be listed here. Type a name and add it." : !reach.length ? "Pick what it can use first, then its models show here." : typed ? "No model fits." : "These accounts have no model right now. Type a name and add it."}
              </p>
            )}
          </div>
          <p className={cn("sm", error ? "bad" : "sec")} role={error ? "alert" : undefined}>
            {error || `${value.length ? `${count(value.length)} picked. ` : ""}Other models are refused, and the key doesn't see them in its list.`}
          </p>
        </>
      )}
    </div>
  );
}

export type Limits = { day: string; month: string; minute: string };
export const limitsText = (r?: KeyRules | null): Limits => ({ day: writeAmount(r?.tokens_per_day), month: writeAmount(r?.tokens_per_month), minute: r?.requests_per_minute ? String(r.requests_per_minute) : "" });
export const limitRules = (l: Limits): KeyRules => ({ tokens_per_day: readAmount(l.day), tokens_per_month: readAmount(l.month), requests_per_minute: readAmount(l.minute) });
export const limitsWrong = (l: Limits) => Object.values(l).some((text) => Number.isNaN(readAmount(text)));

export function LimitsField({ value, onChange, noStore, keep }: { value: Limits; onChange: (l: Limits) => void; noStore?: boolean; keep?: boolean }) {
  const one = (name: keyof Limits, label: string, off = false) => {
    const n = readAmount(value[name]);
    return (
      <Field label={<span className="sm sec font-normal">{label}</span>} error={Number.isNaN(n) ? "Write a number, like 20M" : undefined} hint={n && n >= 1000 ? count(n) : undefined}>
        {(tie) => name === "minute" ? (
          <NumberInput {...tie} className="w-full" min={1} max={100_000} value={value.minute} placeholder={keep ? "As it is" : "No limit"} onChange={(minute) => onChange({ ...value, minute })} />
        ) : (
          <Input {...tie} className="num" value={value[name]} placeholder={off ? "Not possible" : keep ? "As it is" : "No limit"} disabled={off} onChange={(e) => onChange({ ...value, [name]: e.target.value })} />
        )}
      </Field>
    );
  };
  return (
    <div className="fld" role="group" aria-label="Limits">
      <span className="lb">
        Limits <span className="dim font-normal">optional</span>
      </span>
      <div className="grid grid-cols-3 gap-2.5 phone:grid-cols-1">
        {one("day", "Tokens a day", noStore)}
        {one("month", "Tokens a month", noStore)}
        {one("minute", "Requests a minute")}
      </div>
      <p className="sm sec">
        {noStore ? "Token limits need the gateway's store on its disk, which is off." : "Counts text sent, text written and text saved to the cache. Reading from the cache does not count."}
      </p>
    </div>
  );
}

const spans = { never: 0, "30": 30, "90": 90, "365": 365 };
export type Expiry = keyof typeof spans | "keep";
/** undefined: leave it as it is */
export const expiryRule = (e: Expiry): KeyRules => (e === "keep" ? {} : { expires_at: spans[e] ? inDays(spans[e]) : null });

export function ExpiryField({ value, onChange, label = "Expires", now }: { value: Expiry; onChange: (e: Expiry) => void; label?: string; now?: string | null }) {
  const times = useTimes();
  return (
    <div className="fld">
      <span className="lb">{label}</span>
      <Segmented
        label={label}
        className="bg-background"
        value={value}
        onChange={onChange}
        items={[
          ...(now ? [{ value: "keep" as const, label: times.date(now) }] : []),
          { value: "never", label: "Never" },
          { value: "30", label: "30 days" },
          { value: "90", label: "90 days" },
          { value: "365", label: "1 year" },
        ]}
      />
    </div>
  );
}

/** For a key that was made elsewhere, and for a removal */
export function TypeName({ word, value, onChange, error }: { word: string; value: string; onChange: (text: string) => void; error?: string }) {
  return <TextField label={<>Type {word} to confirm</>} value={value} onChange={onChange} error={error} spellCheck={false} autoCapitalize="none" />;
}

export function Problem({ text }: { text: string }) {
  if (!text) return null;
  return (
    <p className="sm bad" role="alert">
      {text}
    </p>
  );
}
