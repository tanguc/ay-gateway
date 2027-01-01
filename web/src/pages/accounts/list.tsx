import { useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { Note } from "@/components/ui/note";
import { type Account, leftOf, useAccounts, useAccountsPartly } from "@/api/accounts";
import { part } from "@/api/client";
import { useReadAgain } from "@/api/gateway";
import { useCan } from "@/api/session";
import { tokensOf, useStats } from "@/api/usage";
import { Button, TextLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Segmented } from "@/components/ui/choice";
import { SearchInput, Select } from "@/components/ui/field";
import { LimitBar } from "@/components/ui/limit";
import { Empty, Loaded, NothingFound, NotAllowed } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { type Column, Table } from "@/components/ui/table";
import { finds, providersOf } from "@/lib/find";
import { count, percent, tokens, useNow, useTimes } from "@/lib/format";
import { provider } from "@/lib/words";
import { Page, useLocked } from "@/shell/page";
import { AddAccount } from "./add";
import { useForecast } from "@/api/usage";
import { inOrder, kindOf, noLimit, nowOf } from "./logic";

type Show = "all" | "plan" | "bought_key" | "look";

export const pageOf = (id: string) => `/accounts/one?id=${part(id)}`;

export function AccountList() {
  const can = useCan();
  const locked = useLocked();
  const [, go] = useLocation();
  const adding = new URLSearchParams(useSearch()).has("add");
  const accounts = useAccounts(can("accounts"));
  const partly = useAccountsPartly(can("accounts"));
  const may = can("accounts", "change");
  const add = (
    <Button variant="primary" icon="plus" onClick={() => go("/accounts?add")}>
      Add account
    </Button>
  );
  return (
    <Page
      title="Accounts"
      sub="Everything that can answer a request: plans you sign in to, like Claude Max, and keys you bought and pay by use."
      // an empty list has the button in its middle, and a page has one orange button
      main={may && !(accounts.data && !accounts.data.length) && add}
      locks
    >
      {partly && (
        <Note tone="look" role="status" onPage title="The keys you bought are not in this list">
          The config file can't be read, and they are kept in it. The plans you sign in to are all here.
        </Note>
      )}
      {can("accounts") ? (
        <Card label="Accounts">
          <Loaded what="The accounts" query={accounts}>
            {(all) =>
              all.length ? (
                <Accounts all={all} />
              ) : (
                <Empty icon="acct" title="No account yet" action={may && add}>
                  Sign in to a plan, or add a key you bought. Then a request has somebody to answer it.
                </Empty>
              )
            }
          </Loaded>
        </Card>
      ) : (
        <Card>
          <NotAllowed what="Your role does not show accounts" />
        </Card>
      )}
      {adding && may && !locked && <AddAccount accounts={accounts.data ?? []} onClose={() => go("/accounts", { replace: true })} />}
    </Page>
  );
}

function Accounts({ all }: { all: Account[] }) {
  const can = useCan();
  const now = useNow();
  const times = useTimes();
  const readAgain = useReadAgain();
  const [show, setShow] = useState<Show>("all");
  const [find, setFind] = useState("");
  const [from, setFrom] = useState("");
  const [most, setMost] = useState(100);
  const forecast = useForecast(can("usage"));
  const today = times.dayKey(now);
  const usage = useStats({ group_by: "account", from: today, to: today, top: 200 }, { enabled: can("usage") && times.ready, every: 60_000 });

  const state = (a: Account) => nowOf(a, forecast.data, times, now);
  const look = all.filter((a) => state(a).look);
  const is: Record<Show, (a: Account) => boolean> = {
    all: () => true,
    plan: (a) => a.kind === "plan",
    bought_key: (a) => a.kind === "bought_key",
    look: (a) => look.includes(a),
  };
  const providers = providersOf(all.map((a) => a.provider));
  const rows = inOrder(all.filter((a) => is[show](a) && (!from || provider(a.provider) === from)
    && finds(find, a.name, a.email, provider(a.provider), kindOf(a), a.note, a.scope)), state);

  const used = useMemo(() => new Map(usage.data?.groups.map((g) => [g.account ?? "", tokensOf(g)])), [usage.data]);
  const tokensToday = (a: Account) => {
    const known = a.account_ids.filter((id) => used.has(id));
    if (!known.length && usage.data?.rest?.groups) return null;
    return known.reduce((n, id) => n + used.get(id)!, 0);
  };

  const columns: Column<Account>[] = [
    {
      id: "name",
      head: "Account",
      width: 23,
      sort: (a) => a.name,
      className: "py-2!",
      cell: (a) => (
        <>
          <TextLink to={pageOf(a.id)} className="[overflow-wrap:anywhere]">
            {a.name}
          </TextLink>
          <br />
          <span className="sm dim">{kindOf(a)}</span>
          {a.ask_ai && <span className="sm sec block">Ask AI runs on it</span>}
        </>
      ),
    },
    { id: "provider", head: "Provider", width: 14, sort: sourceOf, cell: sourceOf },
    {
      id: "now",
      head: "Now",
      width: 12,
      sort: (a) => state(a).text,
      wide: true,
      cell: (a) => {
        const one = state(a);
        return (
          <Status tone={one.tone} className="whitespace-normal">
            {one.text}
          </Status>
        );
      },
    },
    { id: "five", head: "5 hours left", width: 12, wide: true, sort: (a) => quotaLeft(a, "5h") ?? -1, cell: (a) => <LeftOrWhy a={a} window="5h" /> },
    { id: "week", head: "Week left", width: 14, sort: (a) => quotaLeft(a, "week") ?? -1, cell: (a) => <LeftOrWhy a={a} window="week" /> },
  ];
  if (usage.data) columns.push({ id: "tokens", head: "Tokens today", width: 11, right: true, wide: true, sort: (a) => tokensToday(a) ?? -1, cell: (a) => { const n = tokensToday(a); return n === null ? "-" : tokens(n); } });
  if (all.some((a) => a.used_by)) columns.push({ id: "keys", head: "Keys", width: 6, right: true, wide: true, sort: (a) => a.used_by?.consumers.length ?? -1, cell: (a) => (a.used_by ? count(a.used_by.consumers.length) : "") });
  if (all.some((a) => a.scope)) columns.push({ id: "group", head: "Group", wide: true, sort: (a) => a.scope ?? "", className: "sec [overflow-wrap:anywhere]", cell: (a) => a.scope ?? "" });

  const seen = Math.max(0, ...(forecast.data ?? []).map((f) => Date.parse(f.seen_at ?? "") || 0));
  return (
    <>
      <div className="ch flex-wrap">
        <Segmented
          label="Show"
          className="phone:[&>button]:px-1.5!"
          value={show}
          onChange={setShow}
          items={[
            { value: "all", label: `All ${count(all.length)}` },
            { value: "plan", label: `Plans ${count(all.filter(is.plan).length)}` },
            { value: "bought_key", label: `Bought keys ${count(all.filter(is.bought_key).length)}` },
            { value: "look", label: `Needs a look ${count(look.length)}` },
          ]}
        />
        <SearchInput label="Find an account" placeholder="Find by name or provider" value={find} onChange={setFind} />
        <Select label="Provider" className="w-auto max-w-full" value={from} onChange={setFrom} options={[{ value: "", label: "Every provider" }, ...providers.map((value) => ({ value, label: value }))]} />
        <span className="grow" />
        {seen > 0 && (
          <button type="button" className="lnk sm dim hm font-normal" title="Read them again" onClick={() => void readAgain("accounts", "forecast")}>
            Limits seen at {times.moment(seen, now)}
          </button>
        )}
      </div>
      {rows.length ? (
        <>
          <Table label="Accounts" tall rows={rows} most={most} rowKey={(a) => a.id} columns={columns} />
          {rows.length > most && (
            <div className="border-t border-border px-card py-3">
              <Button small onClick={() => setMost(rows.length)}>
                Show all {count(rows.length)}
              </Button>
            </div>
          )}
        </>
      ) : show === "look" && !find.trim() && !from ? (
        <p className="sec px-card pb-5">No account needs a look.</p>
      ) : (
        <NothingFound
          what={find.trim() || from || undefined}
          onClear={() => {
            setFind("");
            setFrom("");
            setShow("all");
          }}
        />
      )}
    </>
  );
}

const sourceOf = (a: Account) => provider(a.provider);
const quotaLeft = (a: Account, window: "5h" | "week") => a.state === "needs_sign_in" || a.state === "plan_ended" ? null : leftOf(a, window);

function LeftOrWhy({ a, window }: { a: Account; window: "5h" | "week" }) {
  const left = quotaLeft(a, window);
  if (left === null) return <span className="sm dim">{noLimit(a)}</span>;
  return (
    <>
      <span className="b">{percent(left)}</span>
      <LimitBar left={left} />
    </>
  );
}
