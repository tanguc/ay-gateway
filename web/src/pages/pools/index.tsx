import { useEffect, useState } from "react";
import { useLocation, useRoute, useSearch } from "wouter";
import { type Account, useAccounts } from "@/api/accounts";
import { part } from "@/api/client";
import { useCan } from "@/api/session";
import { tokensOf, useStats } from "@/api/usage";
import { Button, TextLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SearchInput } from "@/components/ui/field";
import { Note } from "@/components/ui/note";
import { Empty, Loaded, NothingFound, NotAllowed } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { plural, tokens, useNow, useTimes } from "@/lib/format";
import { list } from "@/lib/words";
import { Page } from "@/shell/page";
import { useForecast } from "@/api/usage";
import type { Warm } from "@/routes";
import { type Pool, type PoolList, poolsQuery, usePools } from "./api";
import { PoolForm } from "./form";
import { membersOf, orderOf, statusOf, unnamedIn, unnamedText } from "./logic";
import { MemberRow } from "./member";
import { PoolPage } from "./one";
import "./pools.css";

export const warm: Warm = (client, can) => void (can("keys") && client.prefetchQuery(poolsQuery));

export default function PoolsPage() {
  const [one, at] = useRoute("/pools/:name");
  const can = useCan();
  if (one && can("keys")) return <PoolPage key={at.name} name={at.name} />;
  return <List />;
}

function List() {
  const can = useCan();
  const [making, setMaking] = useState(false);
  // /pools?new opens the form, the search sends people here
  const asked = new URLSearchParams(useSearch()).has("new");
  const [, go] = useLocation();
  useEffect(() => {
    if (asked) setMaking(true);
  }, [asked]);
  const close = () => {
    setMaking(false);
    if (asked) go("/pools", { replace: true });
  };
  const pools = usePools(can("keys"));
  const accounts = useAccounts(can("accounts"));
  // without the accounts nobody can pick any
  const may = can("keys", "change") && can("accounts");
  const add = (
    <Button variant="primary" icon="plus" onClick={() => setMaking(true)}>
      New pool
    </Button>
  );
  return (
    <Page
      title="Pools"
      sub="A pool puts accounts of different providers together under one name. Give a key the pool, and it goes on when one account is full."
      // an empty list has the button in its middle, and a page has one orange button
      main={may && !(pools.data && !pools.data.pools.length) && add}
      locks
    >
      {!can("keys") ? (
        <Card>
          <NotAllowed what="Your role does not show pools" />
        </Card>
      ) : pools.data?.pools.length ? (
        <Loaded what="The pools" query={pools}>
          {(all) => <Cards list={all} accounts={accounts.data} />}
        </Loaded>
      ) : (
        <Card label="Pools">
          <Loaded what="The pools" query={pools}>
            {(all) => (
              <>
                <Lost names={all.keys_without_pool} />
                <Empty icon="pool" title="No pool yet" action={may && add}>
                  Put two or more accounts together, so a key goes on when one of them is full.
                </Empty>
              </>
            )}
          </Loaded>
        </Card>
      )}
      {making && may && <PoolForm accounts={accounts.data ?? []} onClose={close} />}
    </Page>
  );
}

function Lost({ names }: { names: string[] | null }) {
  if (!names?.length) return null;
  return (
    <Note tone="out" onPage title={`${list(names)} ${names.length === 1 ? "names a pool that is" : "name pools that are"} gone`}>
      Every request of {names.length === 1 ? "it" : "them"} is refused. Give {names.length === 1 ? "it" : "them"} another pool or accounts on the Keys page.
    </Note>
  );
}

function Cards({ list: { pools, keys_without_pool }, accounts }: { list: PoolList; accounts?: Account[] }) {
  const can = useCan();
  const now = useNow();
  const times = useTimes();
  const [find, setFind] = useState("");
  const [most, setMost] = useState(24);
  const today = times.dayKey(now);
  const usage = useStats({ group_by: "consumer", from: today, to: today, top: 200 }, { enabled: can("usage") && times.ready, every: 60_000 });
  const used = new Map(usage.data?.groups.map((g) => [g.consumer ?? "", tokensOf(g)]));
  const text = find.trim().toLowerCase();
  const shown = pools.filter((p) => !text || `${p.name} ${p.note}`.toLowerCase().includes(text));
  return (
    <>
      <Lost names={keys_without_pool} />
      {pools.length > 12 && <SearchInput label="Find a pool" placeholder="Find by name" value={find} onChange={setFind} className="flex-none!" />}
      {shown.length ? (
        <div className="pg">
          {shown.slice(0, most).map((p) => (
            // past the first 200 keys the answer has only their sum
            <PoolCard key={p.name} pool={p} accounts={accounts} tokens={usage.data && !(usage.data.rest?.groups && p.used_by.some((k) => !used.has(k))) ? p.used_by.reduce((n, k) => n + (used.get(k) ?? 0), 0) : null} />
          ))}
        </div>
      ) : (
        <Card>
          <NothingFound what={find} onClear={() => setFind("")} />
        </Card>
      )}
      {shown.length > most && (
        <Button className="self-start" onClick={() => setMost(shown.length)}>
          Show all {shown.length}
        </Button>
      )}
    </>
  );
}

function PoolCard({ pool, accounts, tokens: spent }: { pool: Pool; accounts?: Account[]; tokens: number | null }) {
  const can = useCan();
  const now = useNow();
  const forecast = useForecast(can("usage") && !!accounts);
  const members = membersOf(pool.accounts, accounts);
  const unnamed = unnamedIn(pool);
  const state = statusOf(members, forecast.data, now);
  return (
    <section className="card flex flex-col" aria-label={`Pool ${pool.name}`}>
      <div className="ch items-start">
        <div className="min-w-0 grow">
          <h2 className="[overflow-wrap:anywhere]">
            <TextLink to={`/pools/${part(pool.name)}`} className="whitespace-normal">
              {pool.name}
            </TextLink>
          </h2>
          <p className="sec [overflow-wrap:anywhere]">{pool.note || "No note"}</p>
        </div>
        {!unnamed && (
          <Status tone={state.tone} className="max-w-[60%] shrink-0 whitespace-normal [overflow-wrap:anywhere]">
            {state.text}
          </Status>
        )}
      </div>
      <p className="sm dim px-card pb-2">{orderOf(pool.order).label}</p>
      {unnamed ? (
        <p className="sec px-card pb-3">{unnamedText(unnamed)}</p>
      ) : (
        <ol className="px-card pb-2">
          {members.slice(0, 6).map((m, i) => (
            <MemberRow key={m.id} m={m} i={i} order={pool.order} />
          ))}
          {members.length > 6 && <li className="mb sec">And {members.length - 6} more</li>}
        </ol>
      )}
      <p className="sm sec mt-auto border-t border-border px-card py-3">
        {plural(pool.used_by.length, "key")}
        {spent !== null && `, ${tokens(spent)} tokens today`}
      </p>
    </section>
  );
}
