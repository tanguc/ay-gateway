import { useMemo, useState } from "react";
import { useSearch } from "wouter";
import { api, part } from "@/api/client";
import { say } from "@/api/errors";
import { useReadAgain } from "@/api/gateway";
import { type KeyList, useKeys } from "@/api/keys";
import { useCan, useNamesAccounts } from "@/api/session";
import { Icon } from "@/components/icon";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SearchInput } from "@/components/ui/field";
import { Note } from "@/components/ui/note";
import { Skeleton } from "@/components/ui/skeleton";
import { Empty, Loaded, NothingFound } from "@/components/ui/states";
import { useConfirmed } from "@/confirm";
import { cn } from "@/lib/cn";
import { count, useNow, useTimes } from "@/lib/format";
import { toast } from "@/lib/toast";
import { useLocked } from "@/shell/page";
import { useReachables } from "./data";
import { badState, type KeyRow, keyRows, nameIn, type Reachable, whyOf } from "./model";

// more than this at once is no longer a table one can read
const mostKeys = 60;
const mostAccounts = 24;

export function Matrix() {
  const keys = useKeys();
  // the gateway names the accounts of a key only to people who see accounts
  if (!useNamesAccounts()) {
    return (
      <Card>
        <Empty icon="acct" title="Which key reaches which account is for people who see accounts" action={<ButtonLink to="/keys">Open Keys</ButtonLink>}>
          The page Keys says how many accounts each key has.
        </Empty>
      </Card>
    );
  }
  return (
    <Loaded what="The keys" query={keys} loading={<Loading />}>
      {(data) => <Table data={data} />}
    </Loaded>
  );
}

function Loading() {
  return (
    <Card title="Which key reaches which account">
      <div className="flex flex-col gap-4 px-card pb-5">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} height={22} />
        ))}
      </div>
    </Card>
  );
}

function Table({ data }: { data: KeyList }) {
  const asked = new URLSearchParams(useSearch());
  const known = useReachables();
  const rows = useMemo(() => keyRows(data), [data]);
  // the accounts keys can use, and those a key names that are gone
  const accounts = useMemo(() => {
    const all = new Map(known.all.map((one) => [one.id, one]));
    const listed = data.accounts?.map((one) => one.id) ?? known.all.map((one) => one.id);
    const ids = new Set([...listed, ...data.consumers.flatMap((key) => key.accounts.map((one) => one.id))]);
    return [...ids].map((id): Reachable => {
      const one = data.accounts?.find((some) => some.id === id);
      return all.get(id) ?? { id, name: nameIn(known.all, id), about: "", week: null, state: one ? (one.disabled ? "off" : "active") : "gone" };
    });
  }, [known.all, data]);

  const first = rows.find((one) => one.id === asked.get("key")) ?? rows.find((one) => one.accounts.size) ?? rows[0];
  const [picked, setPicked] = useState(() => ({ key: first?.id ?? "", account: asked.get("account") ?? [...(first?.accounts ?? [])][0] ?? accounts[0]?.id ?? "" }));
  const [over, setOver] = useState<{ key: string; account: string } | null>(null);
  const [find, setFind] = useState({ key: "", account: "" });

  if (!accounts.length) {
    return (
      <Card>
        <Empty icon="acct" title="No account is connected yet" action={<ButtonLink to="/accounts">Open Accounts</ButtonLink>}>
          Connect one first, then you see here which key reaches it.
        </Empty>
      </Card>
    );
  }
  if (!rows.length) {
    return (
      <Card>
        <Empty icon="key" title="There is no key yet" action={<ButtonLink to="/keys?new">Make a key</ButtonLink>}>
          Make one, then you see here what it reaches.
        </Empty>
      </Card>
    );
  }

  const has = (text: string, part: string) => text.toLowerCase().includes(part.trim().toLowerCase());
  const allKeys = rows.filter((one) => has(`${one.name} ${one.code}`, find.key));
  const allAccounts = accounts.filter((one) => has(`${one.name} ${one.about}`, find.account));
  const shownKeys = allKeys.slice(0, mostKeys);
  const shownAccounts = allAccounts.slice(0, mostAccounts);
  const many = rows.length > 25 || accounts.length > mostAccounts;
  const hot = over ?? picked;
  const row = rows.find((one) => one.id === picked.key);
  const account = accounts.find((one) => one.id === picked.account);

  return (
    <>
      {data.limits !== "limited" && (
        <Note tone="out" onPage title={data.limits === "unlimited" ? "The access rules are off, so every key reaches every account" : "The access rules do not run, so no request gets through"} action={<ButtonLink small to="/">Open Overview</ButtonLink>}>
          This table shows what the keys get once the rules run again.
        </Note>
      )}
      {many && (
        <div className="flt">
          <SearchInput label="Find a key" placeholder="Find a key" value={find.key} onChange={(key) => setFind({ ...find, key })} />
          <SearchInput label="Find an account" placeholder="Find an account" value={find.account} onChange={(account) => setFind({ ...find, account })} />
        </div>
      )}
      <div className="mxw">
        <section className="card overflow-hidden" aria-label="Keys and accounts">
          <div className="ch flex-wrap">
            <h2 className="flex-[1_1_200px]">Which key reaches which account</h2>
            <span className="sm sec flex flex-wrap gap-x-3.5">
              <span className="st">
                <i className="sw y" />
                Reaches
              </span>
              <span className="st">
                <i className="sw y x">
                  <Icon name="x" size={9} width={2.4} />
                </i>
                Given, but signed out
              </span>
              <span className="st">
                <i className="sw" />
                No
              </span>
            </span>
          </div>
          {shownKeys.length && shownAccounts.length ? (
            <div className="overflow-x-auto" onMouseLeave={() => setOver(null)}>
              <table className="mx" aria-label="Which key reaches which account">
                <thead>
                  <tr>
                    <th scope="col">
                      <span className="vh">Key</span>
                    </th>
                    {shownAccounts.map((one) => (
                      <th key={one.id} scope="col" className={cn(hot.account === one.id && "hi")} title={one.name}>
                        <span className="rot">{one.name.length > 17 ? `${one.name.slice(0, 16)}…` : one.name}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shownKeys.map((key) => (
                    <tr key={key.id}>
                      <th scope="row" className={cn(hot.key === key.id && "hi")} title={key.name}>
                        <span className="b inline-block max-w-[110px] truncate align-bottom sm:max-w-[190px]">{key.name}</span> {key.code && <span className="num dim text-[12px]">{key.code}</span>}
                      </th>
                      {shownAccounts.map((one) => (
                        <Cell
                          key={one.id}
                          row={key}
                          account={one}
                          hot={hot.key === key.id}
                          on={picked.key === key.id && picked.account === one.id}
                          onOver={() => setOver({ key: key.id, account: one.id })}
                          onPick={() => setPicked({ key: key.id, account: one.id })}
                        />
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <NothingFound onClear={() => setFind({ key: "", account: "" })} />
          )}
          {(allKeys.length > shownKeys.length || allAccounts.length > shownAccounts.length) && (
            <p className="sm sec border-t border-border px-card py-3">
              Shown are {count(shownKeys.length)} of {count(allKeys.length)} keys and {count(shownAccounts.length)} of {count(allAccounts.length)} accounts. Type a name above to see others.
            </p>
          )}
        </section>
        {row && account && <WhyCard row={row} account={account} accounts={accounts} data={data} />}
      </div>
    </>
  );
}

type CellProps = { row: KeyRow; account: Reachable; hot: boolean; on: boolean; onOver: () => void; onPick: () => void };

function Cell({ row, account, hot, on, onOver, onPick }: CellProps) {
  const yes = row.accounts.has(account.id);
  const bad = yes ? badState(account) : "";
  return (
    <td className={cn(hot && "hi")}>
      <button
        type="button"
        className={cn("ce", yes && "y", bad && "x", on && "s")}
        aria-label={`${row.code ? `${row.name} ${row.code}` : row.name} and ${account.name}: ${bad ? `given, but ${bad}` : yes ? "reaches it" : "no"}`}
        aria-pressed={on}
        onMouseEnter={onOver}
        onClick={onPick}
      >
        {bad && <Icon name="x" size={12} width={2.2} />}
      </button>
    </td>
  );
}

function WhyCard({ row, account, accounts, data }: { row: KeyRow; account: Reachable; accounts: Reachable[]; data: KeyList }) {
  const can = useCan();
  const times = useTimes();
  const now = useNow();
  const locked = useLocked();
  const readAgain = useReadAgain();
  const confirmed = useConfirmed();
  const used = row.lastUsed ? `Last used ${times.ago(row.lastUsed, now)}` : "Never used";
  const why = whyOf(row, account, accounts, new Map(data.accounts?.map((one) => [one.id, one.scope])), data.default_scope, used);
  // a key made elsewhere wants its name typed, which its own page does
  const elsewhere = !!row.key?.protected && !!why.may;
  const may = can("keys", "change") && !locked && !elsewhere && why.may;

  const flip = async () => {
    if (confirmed.busy || !row.key) return;
    const give = why.may === "give";
    const ids = give ? [...row.accounts, account.id] : [...row.accounts].filter((id) => id !== account.id);
    const route = `/consumers/${part(row.name)}`;
    try {
      if (!(await confirmed.run(() => api.put(`${route}/accounts`, { accounts: ids })))) return;
      toast({
        text: give ? `${row.name} now reaches ${account.name}` : `${row.name} lost ${account.name}`,
        undo: async () => {
          if (await confirmed.run(() => api.post(`${route}/undo`))) toast(`${row.name} is as before`);
          await readAgain("keys", "accounts", "history");
        },
      });
    } catch (e) {
      toast({ text: say(e), tone: "warn" });
    } finally {
      void readAgain("keys", "accounts", "history");
    }
  };

  return (
    <aside className="card px-card pt-[18px] pb-5" aria-label="Why" aria-live="polite">
      <p className="sm dim">Why can this key reach this account?</p>
      <h2 className={cn("mt-1 mb-4 text-[22px] leading-[27px] font-extrabold tracking-[-.02em] [overflow-wrap:anywhere]", why.bad && "bad")}>{why.title}</h2>
      <ol className="ch2">
        {why.steps.map((one, i) => (
          <li key={i} className={one.look}>
            <span className="nd" aria-hidden="true" />
            <span className="b">{one.title}</span>
            <span className="sm sec">{one.text}</span>
          </li>
        ))}
      </ol>
      {why.sum && <p className="sec mt-1 mb-3.5">{why.sum}</p>}
      <div className="flex flex-wrap gap-2">
        {may === "give" && (
          <Button variant="primary" busy={confirmed.busy} onClick={flip}>
            Give access
          </Button>
        )}
        {may === "take" && (
          <Button busy={confirmed.busy} onClick={flip}>
            Take access away
          </Button>
        )}
        {elsewhere && can("keys", "change") && <ButtonLink to={`/keys/${part(row.name)}`}>Change it in Keys</ButtonLink>}
        {why.same && <ButtonLink to={`/keys/${part(why.same)}`}>Open {why.same}</ButtonLink>}
        {row.key && !why.may && !why.same && row.key.answers?.order === "by-share" && <ButtonLink to={`/keys/${part(row.name)}`}>Open the key</ButtonLink>}
      </div>
    </aside>
  );
}
