import { useMemo } from "react";
import { useSearchParams } from "wouter";
import { useAccounts } from "@/api/accounts";
import { useKeys } from "@/api/keys";
import { useCan, useReadsNames } from "@/api/session";
import { useStats } from "@/api/usage";
import { Button, TextButton, TextLink } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice";
import { Select } from "@/components/ui/field";
import { Empty, Loaded } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { count, ms, useNow, useTimes } from "@/lib/format";
import { useReading } from "@/lib/reading";
import { keyName } from "@/lib/words";
import { type Entry, type Filter, idOf, isLimit, type Names, namesOf, useOneRequest, useRequests, why } from "./data";
import { OneRequest } from "./one";

type What = Filter["what"];
const whats = [
  { value: "all" as const, label: "All" },
  { value: "failed" as const, label: "Failed" },
  { value: "refused" as const, label: "Refused" },
];

export function Requests() {
  const can = useCan();
  const times = useTimes();
  const now = useNow();
  const [query, setQuery] = useSearchParams();
  const keys = useKeys(can("keys"));
  const accounts = useAccounts(can("accounts"));
  const name = useMemo(() => namesOf(accounts.data), [accounts.data]);

  const what = (["failed", "refused"].includes(query.get("what") ?? "") ? query.get("what") : "all") as What;
  // a filter by account takes the names of accounts
  const named = useReadsNames();
  const [key, account, open] = [query.get("key") ?? "", named ? (query.get("account") ?? "") : "", query.get("request")];
  // the sheet goes into the history of the browser, a filter does not
  const set = (next: Record<string, string>, replace = true) => {
    setQuery(
      (old) => {
        const all = new URLSearchParams(old);
        for (const [k, v] of Object.entries(next)) v ? all.set(k, v) : all.delete(k);
        return all;
      },
      { replace },
    );
  };
  const clear = () => set({ what: "", key: "", account: "" });

  const today = times.dayKey(now);
  const stats = useStats({ from: today, to: today, consumer: key || undefined, top: 1 }, { enabled: can("usage") && times.ready, every: true });
  const heading = headingOf(what, !account && stats.data ? stats.data.totals : undefined);

  const list = useRequests({ what, key, account });
  const newest = useMemo(() => list.data?.rows ?? [], [list.data]);
  const rows = useReading(newest, idOf, `${what} ${key} ${account}`);
  const at = open ? rows.findIndex((one) => idOf(one) === open) : -1;
  // from a link, or gone from the list while it is open
  const alone = useOneRequest(open ?? "", !!open && !!list.data && at < 0);
  const keyNames = useMemo(() => [...new Set([...(keys.data?.consumers.map((k) => k.name) ?? []), ...rows.map((r) => r.consumer), key])].filter(Boolean).sort(), [keys.data, rows, key]);
  const accountIds = useMemo(() => {
    const ids = new Set(rows.flatMap((r) => r.tries.map((t) => t.account)));
    for (const one of accounts.data ?? []) if (!one.account_ids.some((id) => ids.has(id)) && one.account_ids[0]) ids.add(one.account_ids[0]);
    if (account) ids.add(account);
    return [...ids].sort((a, b) => name(a).localeCompare(name(b)));
  }, [accounts.data, rows, name, account]);

  const filtered = what !== "all" || !!key || !!account;
  const one = rows[at] ?? alone.data ?? undefined;

  return (
    <>
      <div className="flt">
        <Segmented label="What went wrong" value={what} items={whats} onChange={(to) => set({ what: to === "all" ? "" : to })} />
        <span className="hm grow" />
        <label className="min-w-0">
          <Select label="Key" value={key} options={[{ value: "", label: "Every key" }, ...keyNames.map((one) => ({ value: one, label: keyName(one) }))]} onChange={(to) => set({ key: to })} />
        </label>
        {named && (
          <label className="min-w-0">
            <Select label="Account" value={account} options={[{ value: "", label: "Every account" }, ...accountIds.map((id) => ({ value: id, label: name(id) }))]} onChange={(to) => set({ account: to })} />
          </label>
        )}
      </div>
      <section className="card" aria-label={heading}>
        <div className="ch flex-wrap">
          <h2>{heading}</h2>
          <span className="sec sm">
            Answered requests are only counted{can("usage") && <>, in <TextLink to="/usage" className="font-normal underline">Usage</TextLink></>}.
          </span>
        </div>
        <Loaded what="The failed requests" query={list}>
          {({ kept }) => {
            if (!rows.length && !filtered) {
              return (
                <Empty icon="check" title="Nothing failed" className="border-t border-border">
                  When a request fails or the gateway refuses one, it is here with the reason.
                </Empty>
              );
            }
            return (
              <>
                {rows.length > 0 && <Head />}
                {rows.map((one) => (
                  <Line key={idOf(one)} one={one} name={name} onOpen={() => set({ request: idOf(one) }, false)} />
                ))}
                {!rows.length && (
                  <p className="sec border-t border-border px-card py-[26px]">
                    Nothing matches.{" "}
                    <TextButton className="underline" onClick={clear}>
                      Clear the filters
                    </TextButton>
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2.5 border-t border-border px-card py-3">
                  <span className="sm dim flex-[1_1_200px]">Equal refusals are one row. Keeps the newest {count(kept)}, for 30 days.</span>
                  {list.hasNextPage && (
                    <Button small busy={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
                      Show older
                    </Button>
                  )}
                </div>
              </>
            );
          }}
        </Loaded>
      </section>
      {open && (one || alone.isFetched) && (
        <OneRequest
          key={open}
          one={one}
          keeps={list.data?.keeps_text}
          name={name}
          mine={keys.data?.consumers.find((k) => k.name === one?.consumer)}
          accounts={accounts.data}
          onOlder={at >= 0 && rows[at + 1] ? () => set({ request: idOf(rows[at + 1]!) }) : undefined}
          onNewer={at > 0 ? () => set({ request: idOf(rows[at - 1]!) }) : undefined}
          onClose={() => set({ request: "" })}
        />
      )}
    </>
  );
}

/** Both numbers are those of the gateway, for the day it has now */
export function headingOf(what: What, totals?: { failed: number; refused: number }) {
  if (!totals) return { all: "Failed and refused requests", failed: "Failed requests", refused: "Refused requests" }[what];
  const { failed, refused } = totals;
  if (what === "failed") return failed ? `${count(failed)} failed today` : "Nothing failed today";
  if (what === "refused") return refused ? `${count(refused)} refused today` : "Nothing refused today";
  return failed || refused ? `${count(failed + refused)} failed or refused today` : "Nothing failed or refused today";
}

function Head() {
  return (
    <div className="lgr lgh hm" aria-hidden="true">
      <span>Last time</span>
      <span>Key</span>
      <span>Model</span>
      <span>Account</span>
      <span className="text-right">How often</span>
      <span className="text-right">Took</span>
      <span>What went wrong</span>
    </div>
  );
}

function Line({ one, name, onOpen }: { one: Entry; name: Names; onOpen: () => void }) {
  const times = useTimes();
  const refused = one.result === "refused";
  const last = one.tries.at(-1);
  const often = one.count ?? 1;
  const at = times.exact(one.time);
  const reason = why(one);
  return (
    <button type="button" className="lgr" onClick={onOpen}>
      <span className="num hm">{at}</span>
      <span className="b">{keyName(one.consumer)}</span>
      <span className="hm sec">{one.model || "Not kept"}</span>
      <span className="hm sec">{refused || !last ? "None" : name(last.account)}</span>
      <span className="hm num text-right">{often > 1 ? `${count(often)} times` : "1"}</span>
      <span className="hm num text-right">{took(one)}</span>
      <span className="rs">
        <Status tone={refused && isLimit(one) ? "full" : "out"}>{refused ? "Refused by the gateway" : "Failed"}</Status>
        <br className="hm" />
        <span className="sm sec hm pl-[21px]">{reason}</span>
      </span>
      <span className="mo sm dim">
        {often > 1 && `${count(often)} times, last `}
        {at}
      </span>
      <span className="mo sm dim text-right">{reason}</span>
    </button>
  );
}

export const took = (one: Entry) => (one.duration_ms < 100 ? "at once" : ms(one.duration_ms));
