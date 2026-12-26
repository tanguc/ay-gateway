import { useState } from "react";
import { useLocation } from "wouter";
import { useAccounts } from "@/api/accounts";
import { part } from "@/api/client";
import { say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { askPool, useKeys } from "@/api/keys";
import { useModels } from "@/api/models";
import { useCan, useNoOwner } from "@/api/session";
import { tokensOf, useForecast, useStats } from "@/api/usage";
import { Icon } from "@/components/icon";
import { Button, ButtonLink, TextLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Segmented, Switch } from "@/components/ui/choice";
import { Dialog, DialogBody, DialogFoot } from "@/components/ui/dialog";
import { SearchInput, Select } from "@/components/ui/field";
import { Note } from "@/components/ui/note";
import { Loaded, State } from "@/components/ui/states";
import { Status, Tag } from "@/components/ui/status";
import { Table } from "@/components/ui/table";
import { ConfirmField, useConfirmed } from "@/confirm";
import { cn } from "@/lib/cn";
import { tokens, useNow, useTimes } from "@/lib/format";
import { toast } from "@/lib/toast";
import { app, list } from "@/lib/words";
import { Page } from "@/shell/page";
import { type NextModels, type Order, type Pool, type PoolBody, removePool, savePool, usePools } from "./api";
import { PoolForm } from "./form";
import { bodyOf, type Member, membersOf, modelsOf, move, orderOf, orders, poolWords, statusOf, unnamedIn, unnamedText, whatNext } from "./logic";
import { MemberRow } from "./member";
import { useUndo } from "./undo";

export function PoolPage({ name }: { name: string }) {
  const pools = usePools(true);
  const pool = pools.data?.pools.find((p) => p.name === name);
  if (pool) return <One pool={pool} stale={pools.isError} />;
  return (
    <Page title={name} back={{ to: "/pools", label: "Pools" }}>
      <Card>
        <Loaded what="The pool" query={pools}>
          {() => (
            <State icon="pool" title="This pool is not here" action={<ButtonLink to="/pools">All pools</ButtonLink>}>
              Someone may have removed it or given it another name.
            </State>
          )}
        </Loaded>
      </Card>
    </Page>
  );
}

function One({ pool, stale }: { pool: Pool; stale: boolean }) {
  const can = useCan();
  const now = useNow();
  const readAgain = useReadAgain();
  const undo = useUndo();
  const accounts = useAccounts(can("accounts"));
  const forecast = useForecast(can("usage") && can("accounts"));
  const models = useModels("", can("accounts"));
  const saving = useConfirmed({ title: `Change ${pool.name}`, button: "Save" });
  const [open, setOpen] = useState<"edit" | "remove" | null>(null);
  const [problem, setProblem] = useState("");
  const members = membersOf(pool.accounts, accounts.data);
  // the order is saved with the accounts, which have no name here
  const unnamed = unnamedIn(pool);
  const state = statusOf(members, forecast.data, now);
  // the pool of the key Ask AI answers with is for owners
  const keys = useKeys();
  const askAi = !!pool.name && askPool(keys.data) === pool.name;
  const ownersOnly = useNoOwner() && askAi;
  const may = can("keys", "change") && !pool.shared && !ownersOnly;
  const mayEdit = may && !!accounts.data;

  const save = async (body: PoolBody) => {
    if (saving.busy) return false;
    setProblem("");
    try {
      if (!(await saving.run(() => savePool(pool.name, body)))) return false;
      toast({ text: "Saved. It works at once.", undo: () => undo(pool.name) });
      await readAgain("pools", "accounts", "keys");
      return true;
    } catch (e) {
      setProblem(say(e, poolWords));
      return false;
    }
  };
  const setOrder = (order: Order) => order !== pool.order && void save({ order, accounts: bodyOf(members, order) });
  const shift = (i: number, by: number) => {
    const next = move(members, i, by);
    if (next !== members) void save({ accounts: bodyOf(next, pool.order) });
  };

  const edit = (variant?: "primary") =>
    mayEdit && (
      <Button variant={variant} onClick={() => setOpen("edit")}>
        Edit
      </Button>
    );
  const remove = can("keys", "remove") && !pool.shared && !ownersOnly && (
    <Button variant="danger" onClick={() => setOpen("remove")}>
      Remove
    </Button>
  );
  return (
    <Page
      title={pool.name}
      sub={pool.note || undefined}
      mark={!unnamed && <Status tone={state.tone}>{state.text}</Status>}
      back={{ to: "/pools", label: "Pools" }}
      locks
      main={
        <>
          <span className="contents phone:hidden">
            {edit()}
            {remove}
          </span>
          <span className="hidden phone:contents">
            {remove}
            {edit("primary")}
          </span>
        </>
      }
    >
      {askAi && (
        <Note tone="look" role="status" onPage title="Ask AI runs on it">
          {ownersOnly ? "The key Ask AI answers with uses this pool, so only an owner changes or removes it." : "The key Ask AI answers with uses this pool. A change here changes what Ask AI can reach."}
        </Note>
      )}
      {problem && (
        <Note tone="out" role="alert" onPage>
          {problem}
        </Note>
      )}
      {stale && (
        <Note tone="out" role="status" onPage action={<Button small onClick={() => void readAgain("pools")}>Try now</Button>}>
          The gateway does not answer. This is what it said last.
        </Note>
      )}
      {pool.shared && (
        <Note tone="look" onPage title="You can look here, but not change anything">
          Keys you can't see use this pool too.
        </Note>
      )}
      {pool.differ?.length > 0 && (
        <Note tone="look" onPage title={`${list(pool.differ)} ${pool.differ.length === 1 ? "has" : "have"} other accounts than the pool`}>
          Someone changed them by hand in the config file. The next change of the pool here puts them right.
        </Note>
      )}
      <div className="kd">
        <div className="stk">
          <Card
            title="Accounts in this pool"
            action={
              mayEdit && (
                <Button small icon="plus" onClick={() => setOpen("edit")}>
                  Add an account
                </Button>
              )
            }
          >
            <div className="px-card pb-3.5">
              {may && !unnamed ? <Segmented label="Who answers" value={pool.order} onChange={setOrder} items={orders.map(({ value, label }) => ({ value, label }))} /> : <p className="b">{orderOf(pool.order).label}</p>}
              <p className="sec mt-2">{orderOf(pool.order).note}</p>
            </div>
            {unnamed ? (
              <p className="sec border-t border-border px-card py-4">{unnamedText(unnamed)}</p>
            ) : members.length ? (
              <ol className="border-t border-border px-card pb-2.5" aria-busy={saving.busy}>
                {members.map((m, i) => (
                  <MemberRow key={m.id} m={m} i={i} order={pool.order} link>
                    {may && pool.order === "fill-first" && (
                      <span className="mv">
                        <Button small variant="ghost" icon="send" aria-label={`Move ${m.name} up`} disabled={i === 0} busy={saving.busy} onClick={() => shift(i, -1)} />
                        <Button small variant="ghost" icon="send" className="[&_svg]:rotate-180" aria-label={`Move ${m.name} down`} disabled={i === members.length - 1} busy={saving.busy} onClick={() => shift(i, 1)} />
                      </span>
                    )}
                  </MemberRow>
                ))}
              </ol>
            ) : (
              <p className="sec border-t border-border px-card py-4">It has no account, so every request of its keys is refused.</p>
            )}
          </Card>
          <Models pool={pool} members={members} may={may} busy={saving.busy} onSave={(next_models) => save({ next_models })} />
        </div>
        <div className="stk">
          <Keys pool={pool} />
          {!unnamed && (
            <Card title="What happens next">
              <ol className="stp px-card pb-4">
                {whatNext(pool, members, forecast.data, now, (id) => models.data?.find((m) => m.id === id)?.name || id).map((s) => (
                  <li key={s.title}>
                    <span className={cn("dot1", s.dot)} />
                    <div className="[overflow-wrap:anywhere]">
                      <p className="b">{s.title}</p>
                      <p className="sm sec">{s.text}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </Card>
          )}
        </div>
      </div>
      {open === "edit" && <PoolForm pool={pool} members={members} accounts={accounts.data ?? []} onClose={() => setOpen(null)} />}
      {open === "remove" && <Remove pool={pool} onClose={() => setOpen(null)} />}
    </Page>
  );
}

function Keys({ pool }: { pool: Pool }) {
  const can = useCan();
  const now = useNow();
  const times = useTimes();
  const [more, setMore] = useState(false);
  const today = times.dayKey(now);
  // the gateway takes 50 names in one question
  const asked = { consumer: pool.used_by.slice(0, 50), from: today, to: today, top: 200 };
  const on = { enabled: can("usage") && times.ready && pool.used_by.length > 0, every: 60_000 };
  const usage = useStats({ ...asked, group_by: "consumer" }, on);
  const apps = useStats({ ...asked, group_by: "consumer,app" }, on);
  const used = new Map(usage.data?.groups.map((g) => [g.consumer ?? "", tokensOf(g)]));
  const names = more ? pool.used_by : pool.used_by.slice(0, 12);
  return (
    <Card title="Keys that use it">
      {names.map((name) => {
        const program = apps.data?.groups.find((g) => g.consumer === name)?.app;
        return (
          <div className="rowb" key={name}>
            <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <TextLink to={`/keys/${part(name)}`} className="b whitespace-normal">
                {name}
              </TextLink>
              {can("usage") && (
                <>
                  <br />
                  <span className="sm dim">{program ? app(program) : usage.data ? "Not used today" : ""}</span>
                </>
              )}
            </div>
            {usage.data && pool.used_by.indexOf(name) < 50 && <span className="num">{tokens(used.get(name) ?? 0)}</span>}
          </div>
        );
      })}
      {names.length < pool.used_by.length && (
        <div className="rowb">
          <Button small onClick={() => setMore(true)}>
            Show all {pool.used_by.length}
          </Button>
        </div>
      )}
      <p className="sm dim border-t border-border px-card pt-2.5 pb-3.5">
        {pool.used_by.length ? `${usage.data ? "Tokens today. " : ""}A change here works at once for all of them.` : "No key uses it yet. Give it to a key on the Keys page."}
      </p>
    </Card>
  );
}

type ModelsProps = { pool: Pool; members: Member[]; may: boolean; busy: boolean; onSave: (next: NextModels) => Promise<boolean> };

const places = ["First", "Then", "After that"];

function Models({ pool, members, may, busy, onSave }: ModelsProps) {
  const can = useCan();
  const models = useModels("", can("accounts"));
  const [more, setMore] = useState(false);
  const [find, setFind] = useState("");
  // switched on, but no model is picked yet
  const [asking, setAsking] = useState(false);
  const next = pool.next_models;
  const rows = models.data ? modelsOf(models.data, members) : [];
  const text = find.trim().toLowerCase();
  const found = rows.filter((m) => !text || `${m.name} ${m.id}`.toLowerCase().includes(text));
  const shown = more || text ? found : found.slice(0, 10);
  const on = next.on || asking;
  const nameOf = (id: string) => rows.find((m) => m.id === id)?.name ?? id;

  const flip = (to: boolean) => {
    if (busy) return;
    if (to && !next.models.length) return setAsking(true);
    if (asking) setAsking(false);
    if (to !== next.on) void onSave({ on: to, models: next.models });
  };
  const pick = async (at: number, id: string) => {
    const list = [...next.models];
    if (id) list[at] = id;
    else list.splice(at, 1);
    const done = await onSave({ on: list.length > 0, models: [...new Set(list)] });
    if (done) setAsking(false);
  };
  const slots = on ? [...next.models, ...(may && next.models.length < 10 ? [""] : [])] : [];
  return (
    <Card title="Models">
      {can("accounts") && (
        <Loaded what="The models" query={models}>
          {() => (
            <>
              {rows.length > 10 && (
                <div className="px-card pb-3">
                  <SearchInput label="Find a model" placeholder="Find a model" value={find} onChange={setFind} />
                </div>
              )}
              {shown.length ? (
                <Table
                  label="Models"
                  rows={shown}
                  rowKey={(m) => m.id}
                  columns={[
                    { id: "name", head: "Model", width: 34, className: "[overflow-wrap:anywhere]", cell: (m) => <span className="b">{m.name}</span> },
                    {
                      id: "who",
                      head: "Who can answer",
                      cell: (m) => (
                        <span className="flex flex-wrap gap-1.5 py-1.5">
                          {m.who.slice(0, 6).map((who) => (
                            <Tag key={who} className="h-auto min-h-[22px] whitespace-normal [overflow-wrap:anywhere]">
                              {who}
                            </Tag>
                          ))}
                          {m.who.length > 6 && <Tag>{m.who.length - 6} more</Tag>}
                        </span>
                      ),
                    },
                  ]}
                />
              ) : (
                <p className="sec border-t border-border px-card py-4">{text ? "Nothing matches." : "Its accounts have no models now."}</p>
              )}
              {found.length > shown.length && (
                <div className="border-t border-border px-card py-3">
                  <Button small onClick={() => setMore(true)}>
                    Show all {found.length}
                  </Button>
                </div>
              )}
            </>
          )}
        </Loaded>
      )}
      <div className="flex flex-col gap-3 border-t border-border px-card pt-3.5 pb-4">
        <div className="flex items-center gap-3.5">
          <div className="min-w-0 flex-1">
            <span className="b">Go on with another model</span>
            <br />
            <span className="sm sec">When no account with the asked model is free. The answer says which model it was.</span>
          </div>
          {may ? <Switch on={on} onChange={flip} label="Go on with another model" disabled={busy} /> : <span className="sec">{on ? "On" : "Off"}</span>}
        </div>
        {slots.map((id, i) => (
          <div className="swp" key={`${i} ${id}`}>
            <span className="b">{places[Math.min(i, 2)]}</span>
            <Icon name="right" size={14} className="dim" />
            {may ? (
              <Select
                label={`${places[Math.min(i, 2)]}, go on with`}
                value={id}
                onChange={(to) => !busy && void pick(i, to)}
                options={[
                  { value: "", label: i === 0 && !id ? "Pick a model" : "None, wait" },
                  ...(id && !rows.some((m) => m.id === id) ? [{ value: id, label: id }] : []),
                  ...rows.filter((m) => m.id === id || !next.models.includes(m.id)).map((m) => ({ value: m.id, label: m.name })),
                ]}
              />
            ) : (
              <span className="[overflow-wrap:anywhere]">{nameOf(id)}</span>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}

function Remove({ pool, onClose }: { pool: Pool; onClose: () => void }) {
  const [, go] = useLocation();
  const readAgain = useReadAgain();
  const confirmed = useConfirmed({ action: `POST /pools/${pool.name}/remove` });
  const [problem, setProblem] = useState("");
  const used = pool.used_by;
  const remove = async () => {
    if (confirmed.busy) return;
    setProblem("");
    try {
      if (!(await confirmed.run(() => removePool(pool.name)))) return;
      go("/pools", { replace: true });
      toast(`The pool ${pool.name} is removed`);
      await readAgain("pools", "accounts");
    } catch (e) {
      setProblem(say(e));
      void readAgain("pools");
    }
  };
  if (used.length) {
    return (
      <Dialog title={`Remove the pool ${pool.name}?`} onClose={onClose}>
        <DialogBody>
          <Note tone="out" title={`${list(used)} ${used.length === 1 ? "uses" : "use"} it, so it can't go yet.`}>
            The accounts stay. To keep the keys working, give them another pool or accounts first.
          </Note>
          <ul className="flex max-h-[240px] flex-col gap-1 overflow-y-auto">
            {used.map((name) => (
              <li key={name}>
                <TextLink to={`/keys/${part(name)}`} className="[overflow-wrap:anywhere]">
                  {name}
                </TextLink>
              </li>
            ))}
          </ul>
        </DialogBody>
        <DialogFoot>
          <Button variant="primary" onClick={onClose}>
            Close
          </Button>
        </DialogFoot>
      </Dialog>
    );
  }
  return (
    <Dialog title={`Remove the pool ${pool.name}?`} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void remove();
        }}
      >
        <DialogBody>
          <Note tone="ok" title="No key stops working.">
            No key uses this pool. The accounts stay.
          </Note>
          <ConfirmField c={confirmed} note="Asked every time you remove a pool." autoFocus />
          {problem && (
            <p className="sm bad" role="alert">
              {problem}
            </p>
          )}
        </DialogBody>
        <DialogFoot>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="remove" type="submit" busy={confirmed.busy}>
            Remove the pool
          </Button>
        </DialogFoot>
      </form>
    </Dialog>
  );
}
