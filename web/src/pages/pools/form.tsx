import { useRef, useState } from "react";
import { useLocation } from "wouter";
import { type Account, leftOf, useAccountGroups } from "@/api/accounts";
import { part } from "@/api/client";
import { say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { Button } from "@/components/ui/button";
import { Checkbox, RadioCards } from "@/components/ui/choice";
import { DialogBody, DialogFoot, Sheet } from "@/components/ui/dialog";
import { NumberInput, SearchInput, Select, TextField } from "@/components/ui/field";
import { useConfirmed } from "@/confirm";
import { cn } from "@/lib/cn";
import { percent } from "@/lib/format";
import { toast } from "@/lib/toast";
import { provider } from "@/lib/words";
import { makePool, type Order, type Pool, type PoolBody, savePool } from "./api";
import { apart, balance, bodyOf, evenShares, type Member, memberOf, orders, poolWords, whyNoWeek } from "./logic";
import { useUndo } from "./undo";

type Props = { accounts: Account[]; onClose: () => void; pool?: Pool; members?: Member[] };

const kindName = (a: Account) => (a.kind === "bought_key" ? "Bought key" : provider(a.provider));

export function PoolForm({ accounts, onClose, pool, members = [] }: Props) {
  const [, go] = useLocation();
  const readAgain = useReadAgain();
  const undo = useUndo();
  const confirmed = useConfirmed({ title: pool ? `Save ${pool.name}` : "Make the pool", button: pool ? "Save" : "Make the pool" });
  const main = useAccountGroups().data?.find((g) => g.default)?.name ?? "main";
  // as it was when this opened: the list is read again behind it
  const [was] = useState(members);
  const [name, setName] = useState(pool?.name ?? "");
  const [note, setNote] = useState(pool?.note ?? "");
  const [order, setOrder] = useState<Order>(pool?.order ?? "fill-first");
  const [picked, setPicked] = useState<Member[]>(members);
  const [shares, setShares] = useState<Record<string, string>>(() => Object.fromEntries(members.map((m) => [m.id, String(m.share ?? "")])));
  // the shares before the arrows of one field moved them, so steps don't add up what was rounded
  const steps = useRef<{ id: string; base: number[] } | null>(null);
  const [find, setFind] = useState("");
  const [only, setOnly] = useState("");
  const [wrong, setWrong] = useState<{ at: "name" | "note" | "all"; text: string } | null>(null);

  // accounts that are gone stay in the list until someone takes them out
  const gone = was.filter((m) => !m.account);
  const rows = [...gone, ...accounts.map((a) => picked.find((m) => m.id === a.id) ?? was.find((m) => m.id === a.id) ?? memberOf(a))];
  const text = find.trim().toLowerCase();
  const shown = rows.filter((m) => (!only || (m.account && kindName(m.account) === only)) && (!text || `${m.name} ${m.kind}`.toLowerCase().includes(text)));
  const kinds = [...new Set(accounts.map(kindName))].sort();

  const flip = (m: Member) => {
    setWrong(null);
    const next = picked.some((x) => x.id === m.id) ? picked.filter((x) => x.id !== m.id) : [...picked, m];
    setPicked(next);
    if (order === "by-share") even(next);
  };
  const even = (list: Member[]) => {
    const parts = evenShares(list.length);
    steps.current = null;
    setShares(Object.fromEntries(list.map((m, i) => [m.id, String(parts[i])])));
  };
  const step = (id: string, to: number) => {
    if (steps.current?.id !== id) steps.current = { id, base: picked.map((m) => Number(shares[m.id]) || 0) };
    const next = balance(steps.current.base, picked.findIndex((m) => m.id === id), to);
    setShares({ ...shares, ...Object.fromEntries(picked.map((m, i) => [m.id, String(next[i])])) });
    setWrong(null);
  };
  const pickOrder = (next: Order) => {
    setOrder(next);
    setWrong(null);
    if (next === "by-share" && picked.reduce((n, m) => n + (Number(shares[m.id]) || 0), 0) !== 100) even(picked);
  };
  const sum = picked.reduce((n, m) => n + (Number(shares[m.id]) || 0), 0);
  const ready = picked.length > 1 && name.trim() !== "";

  const save = async () => {
    if (!ready || confirmed.busy) return;
    setWrong(null);
    if (order === "by-share" && (picked.some((m) => !/^\d{1,3}$/.test(shares[m.id] ?? "")) || sum !== 100)) return setWrong({ at: "all", text: `The shares must be whole numbers that add up to 100. They add up to ${sum}.` });
    const list = bodyOf(
      picked.map((m) => ({ ...m, share: Number(shares[m.id]) || 0 })),
      order,
    );
    const next = name.trim();
    const body: PoolBody = { order, accounts: list };
    if (!pool || next !== pool.name) body.name = next;
    if (note.trim() !== (pool?.note ?? "")) body.note = note.trim();
    try {
      const done = await confirmed.run(() => (pool ? savePool(pool.name, body) : makePool(body)));
      if (!done) return;
      onClose();
      if (pool) {
        if (done.name !== pool.name) go(`/pools/${part(done.name)}`, { replace: true });
        toast({ text: "Saved. It works at once.", undo: () => undo(done.name) });
      } else toast(`The pool ${done.name} is made. Now give it to a key.`);
      await readAgain("pools", "accounts", "keys");
    } catch (e) {
      const at = { invalid_name: "name", name_in_use: "name", too_long: "note" }[(e as { code?: string }).code ?? ""] as "name" | "note" | undefined;
      setWrong({ at: at ?? "all", text: say(e, poolWords) });
    }
  };
  const error = (at: string) => (wrong?.at === at ? wrong.text : undefined);
  return (
    <Sheet title={pool ? `Edit ${pool.name}` : "New pool"} sub={pool ? "Works at once, for every key that uses it." : "Give it to a key on the next step."} stay onClose={onClose}>
      <form
        className="contents"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <DialogBody className="grow">
          <TextField
            label="Name"
            placeholder="For example shop"
            value={name}
            onChange={(v) => {
              setName(v);
              setWrong(null);
            }}
            error={error("name")}
            maxLength={63}
            spellCheck={false}
          />
          <TextField
            label={
              <>
                What is it for? <span className="dim font-normal">optional</span>
              </>
            }
            value={note}
            onChange={setNote}
            error={error("note")}
            maxLength={500}
          />
          <fieldset className="flex min-w-0 flex-col gap-1.5">
            <legend className="lb mb-1.5">Accounts, at least two</legend>
            <div className="flex gap-2">
              <SearchInput label="Find by name" placeholder="Find by name" value={find} onChange={setFind} className="max-w-none" />
              <Select
                label="Provider"
                className="w-[180px]! shrink-0 phone:w-[44%]!"
                value={only}
                onChange={setOnly}
                options={[{ value: "", label: "Every provider" }, ...kinds.map((k) => ({ value: k, label: k }))]}
              />
            </div>
            <div className="note max-h-[340px] flex-col gap-0 overflow-y-auto px-1.5 py-1">
              {shown.map((m) => {
                const on = picked.some((x) => x.id === m.id);
                const why = !on && m.account ? apart(m.account, picked, main) : "";
                const week = whyNoWeek(m);
                const left = m.account ? leftOf(m.account, "week") : null;
                return (
                  <div key={m.id} className="flex min-h-9 shrink-0 items-center gap-2.5 px-2 py-1.5 phone:min-h-11">
                    <div className="min-w-0 grow">
                      <Checkbox checked={on} disabled={!!why} onChange={() => flip(m)}>
                        <span className={cn("min-w-0 [overflow-wrap:anywhere]", why && "dim")}>
                          <span className="b">{m.name}</span> <span className="dim">{m.account ? kindName(m.account) : m.kind}</span>
                          {why && <span className="sm block">{why}</span>}
                        </span>
                      </Checkbox>
                    </div>
                    <span className={cn("sm shrink-0", week ? (week.bad ? "bad" : "sec") : left! < 10 ? "low" : "sec")}>{week ? week.text : `${percent(left)} of the week left`}</span>
                  </div>
                );
              })}
              {!shown.length && <p className="sec p-2">{rows.length ? "Nothing matches." : "There is no account yet."}</p>}
            </div>
          </fieldset>
          <div className="flex flex-col gap-1.5">
            <span className="lb">Who answers</span>
            <RadioCards label="Who answers" value={order} onChange={pickOrder} items={orders} />
          </div>
          {order === "by-share" && picked.length > 0 && (
            <div className="flex flex-col gap-2">
              <span className="lb">Shares, together 100</span>
              <p className="sm sec">Arrow up and down change a share by 1, with Shift by 10, and the others make up the rest. Typing changes only that share.</p>
              {picked.map((m) => (
                <div key={m.id} className="flex items-center gap-3">
                  <span className="min-w-0 grow [overflow-wrap:anywhere]">{m.name}</span>
                  <NumberInput
                    className="text-right w-[84px] shrink-0 phone:w-[140px]"
                    aria-label={`Share of ${m.name}, in percent`}
                    maxLength={3}
                    min={0}
                    max={100}
                    value={shares[m.id] ?? ""}
                    onFocus={() => (steps.current = null)}
                    onStep={(to) => step(m.id, to)}
                    onChange={(text) => {
                      steps.current = null;
                      setShares({ ...shares, [m.id]: text.trim() });
                      setWrong(null);
                    }}
                  />
                  <span className="sec">%</span>
                </div>
              ))}
              <p className={cn("sm", sum === 100 ? "sec" : "low")} role="status">
                Together {sum}%
              </p>
            </div>
          )}
          {error("all") && (
            <p className="sm bad" role="alert">
              {error("all")}
            </p>
          )}
        </DialogBody>
        <DialogFoot className="items-center">
          <span className="sm sec line-clamp-2 grow [overflow-wrap:anywhere]">{picked.length > 1 ? picked.map((m) => m.name).join(", ") : "Pick at least two"}</span>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={!ready} busy={confirmed.busy}>
            {pool ? "Save" : "Make the pool"}
          </Button>
        </DialogFoot>
      </form>
    </Sheet>
  );
}
