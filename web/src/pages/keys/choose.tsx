import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { noRight } from "@/api/errors";
import type { Key, NextModels } from "@/api/keys";
import { useModels } from "@/api/models";
import { useCan, useNamesAccounts } from "@/api/session";
import { Button, TextButton } from "@/components/ui/button";
import { RadioCards, Switch } from "@/components/ui/choice";
import { NumberInput, Select } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { Accounts } from "./fields";
import type { Choice } from "./logic";
import { answersLine, type Draft, move, orders, pick, setOrder, sharesNow, step, sumOf } from "./turns";

/** The name of an account by its id, also of one that is gone */
export const namesIn = (choices: Choice[]) => (id: string) => choices.find((c) => c.id === id)?.name ?? id.replace(/\.json$/, "");

/** Each account as long as its share. The numbers stand next to it */
export function ShareBar({ parts }: { parts: number[] }) {
  return (
    <span className="shr" aria-hidden="true">
      {parts.map((n, i) => n > 0 && <i key={i} style={{ flexGrow: n }} />)}
    </span>
  );
}

type Props = {
  value: Draft;
  onChange: (d: Draft) => void;
  choices: Choice[];
  main: string;
  /** the keys it can follow */
  follow: Key[];
  /** the gateway's own key: accounts, and nothing else */
  plain?: boolean;
};

/** Who answers for a key: its accounts and their order, or the ones of another key */
export function ChooseField({ value, onChange, choices, main, follow, plain }: Props) {
  // without the right to see accounts the gateway refuses a request that names one
  const names = useNamesAccounts();
  const closed = !names && !plain && value.same === null;
  useEffect(() => {
    if (closed) onChange({ ...value, same: "" });
  }, [closed, onChange, value]);
  const nameOf = namesIn(choices);
  if (!names && (plain || closed || !follow.length)) {
    return (
      <div className="fld" role="group" aria-label="Accounts">
        <span className="lb">Accounts</span>
        <p className="note sec">Picking accounts takes the right to see them. {noRight}</p>
      </div>
    );
  }
  if (value.same !== null) {
    const other = follow.find((k) => k.name === value.same);
    return (
      <div className="fld" role="group" aria-label="Accounts">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <span className="lb">Same accounts as</span>
          {names && (
            <TextButton className="sm sec underline" onClick={() => onChange({ ...value, same: null })}>
              Pick accounts instead
            </TextButton>
          )}
        </div>
        <Select label="Same accounts as" value={value.same} onChange={(same) => onChange({ ...value, same })} options={[...(value.same ? [] : [{ value: "", label: "Pick a key" }]), ...follow.map((k) => ({ value: k.name, label: k.name }))]} />
        <p className="sm sec [overflow-wrap:anywhere]">
          {other && `${answersLine(other.answers, nameOf)}. `}
          {names ? "A change of that key changes this one too." : `Picking accounts one by one takes the right to see them. ${noRight}`}
        </p>
      </div>
    );
  }
  return (
    <>
      <div className="fld" role="group" aria-label="Accounts">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <span className="lb">Accounts</span>
          {!plain && follow.length > 0 && (
            <TextButton className="sm sec underline" onClick={() => onChange({ ...value, same: "" })}>
              Use the same accounts as another key
            </TextButton>
          )}
        </div>
        <Accounts picked={value.ids} onPick={(ids) => onChange(pick(value, ids))} choices={choices} main={main} />
      </div>
      {!plain && value.ids.length > 1 && (
        <div className="fld">
          <span className="lb">How they take turns</span>
          <RadioCards label="How they take turns" value={value.order} onChange={(order) => onChange(setOrder(value, order))} items={orders} />
          {value.order === "fill-first" && <OrderList value={value} onChange={onChange} nameOf={nameOf} />}
          {value.order === "by-share" && <ShareList value={value} onChange={onChange} nameOf={nameOf} />}
        </div>
      )}
    </>
  );
}

type ListProps = { value: Draft; onChange: (d: Draft) => void; nameOf: (id: string) => string };

function OrderList({ value, onChange, nameOf }: ListProps) {
  const { ids } = value;
  const list = useRef<HTMLOListElement>(null);
  // the row that moved keeps the focus: its place in the page is a new one
  const moved = useRef<{ id: string; by: number } | null>(null);
  const [said, setSaid] = useState("");
  const go = (i: number, by: number) => {
    const next = move(ids, i, by);
    if (next === ids) return;
    moved.current = { id: ids[i]!, by };
    setSaid(`${nameOf(ids[i]!)} is number ${i + by + 1} of ${ids.length}`);
    onChange({ ...value, ids: next });
  };
  useLayoutEffect(() => {
    if (!moved.current) return;
    const { id, by } = moved.current;
    moved.current = null;
    list.current?.children[ids.indexOf(id)]?.querySelector<HTMLElement>(`[data-by="${by}"]`)?.focus();
  }, [ids]);
  const onKey = (e: KeyboardEvent, i: number) => {
    const by = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
    if (!by || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    go(i, by);
  };
  return (
    <>
      <ol className="mt-1 flex flex-col" ref={list} aria-label="Order">
        {ids.map((id, i) => (
          <li key={id} className="flex min-h-11 items-center gap-3 border-t border-border first:border-0" onKeyDown={(e) => onKey(e, i)}>
            <span className={cn("ord num", !i && "go")} aria-hidden="true">
              {i + 1}
            </span>
            <span className="min-w-0 grow [overflow-wrap:anywhere]">{nameOf(id)}</span>
            <span className="flex">
              {([-1, 1] as const).map((by) => (
                <Button
                  key={by}
                  small
                  variant="ghost"
                  icon="send"
                  data-by={by}
                  className={by > 0 ? "[&_svg]:rotate-180" : undefined}
                  aria-label={`Move ${nameOf(id)} ${by > 0 ? "down" : "up"}`}
                  disabled={by < 0 ? !i : i === ids.length - 1}
                  onClick={() => go(i, by)}
                />
              ))}
            </span>
          </li>
        ))}
      </ol>
      <p className="sm sec">The first one answers. The arrow keys move it too.</p>
      <span className="vh" role="status">
        {said}
      </span>
    </>
  );
}

function ShareList({ value, onChange, nameOf }: ListProps) {
  // the shares before the arrows of one field moved them, so steps don't add up what was rounded
  const steps = useRef<{ id: string; base: number[] } | null>(null);
  const sum = sumOf(value);
  const now = sharesNow(value);
  return (
    <div className="mt-1 flex flex-col gap-2">
      <ShareBar parts={now} />
      {value.ids.map((id) => (
        <div key={id} className="flex items-center gap-3">
          <span className="min-w-0 grow [overflow-wrap:anywhere]">{nameOf(id)}</span>
          <NumberInput
            className="w-[84px] shrink-0 text-right phone:w-[140px]"
            aria-label={`Share of ${nameOf(id)}, in percent`}
            maxLength={3}
            min={0}
            max={100}
            value={value.shares[id] ?? ""}
            onFocus={() => (steps.current = null)}
            onStep={(to) => {
              if (steps.current?.id !== id) steps.current = { id, base: now };
              onChange(step(value, steps.current.base, id, to));
            }}
            onChange={(text) => {
              steps.current = null;
              onChange({ ...value, shares: { ...value.shares, [id]: text.trim() } });
            }}
          />
          <span className="sec">%</span>
        </div>
      ))}
      <p className={cn("sm", sum === 100 ? "sec" : "low")} role="status">
        Together {sum}%{sum !== 100 && ", and it has to be 100%"}
      </p>
      <p className="sm sec">Arrow up and down change a share by 1, with Shift by 10, and the others make up the rest. Typing changes only that share.</p>
    </div>
  );
}

const places = ["First", "Then", "After that"];

type NextProps = { value: NextModels; onChange: (next: NextModels) => void; reach: string[]; /** the accounts have the order of the gateway, which has no other models */ closed?: boolean; /** what the key may use, null for all */ allowed?: string[] | null };

/** The models that answer when no account can serve the one a request asks for */
export function NextField({ value, onChange, reach, closed, allowed }: NextProps) {
  const can = useCan();
  const models = useModels("", can("accounts"));
  const may = (id: string) => !allowed?.length || allowed.some((one) => (one.includes("*") ? new RegExp(`^${one.split("*").map((s) => s.replace(/[^\w]/g, "\\$&")).join(".*")}$`).test(id) : one === id));
  const known = (models.data ?? []).filter((m) => m.accounts.some((a) => a.enabled && reach.includes(a.id)) && may(m.id));
  const slots = value.on ? [...value.models, ...(value.models.length < 10 ? [""] : [])] : [];
  const set = (at: number, id: string) => {
    const list = [...value.models];
    if (id) list[at] = id;
    else list.splice(at, 1);
    onChange({ ...value, models: [...new Set(list)] });
  };
  return (
    <div className="fld" role="group" aria-label="Another model">
      <div className="flex items-center gap-3.5">
        <div className="min-w-0 flex-1">
          <span className="lb">Go on with another model</span>
          <p className="sm sec">When none of these accounts can serve the model a request asks for. The answer says which model it was.</p>
          {closed && <p className="sm">Pick how they take turns first: the order of the gateway has no other models.</p>}
        </div>
        <Switch on={value.on} disabled={closed} onChange={(on) => onChange({ ...value, on })} label="Go on with another model" />
      </div>
      {slots.map((id, i) => (
        <div className="grid grid-cols-[84px_minmax(0,1fr)] items-center gap-2.5" key={`${i} ${id}`}>
          <span className="sec">{places[Math.min(i, 2)]}</span>
          <Select
            label={`${places[Math.min(i, 2)]}, go on with`}
            value={id}
            onChange={(to) => set(i, to)}
            options={[
              { value: "", label: i === 0 && !id ? "Pick a model" : "None" },
              ...(id && !known.some((m) => m.id === id) ? [{ value: id, label: id }] : []),
              ...known.filter((m) => m.id === id || !value.models.includes(m.id)).map((m) => ({ value: m.id, label: m.name || m.id })),
            ]}
          />
        </div>
      ))}
    </div>
  );
}
