import { useState } from "react";
import { useSearchParams } from "wouter";
import { useAccounts } from "@/api/accounts";
import { useKeys } from "@/api/keys";
import { type Model, modelsQuery, useModels } from "@/api/models";
import { useCan } from "@/api/session";
import { tokensOf, useStats } from "@/api/usage";
import { Button, TextButton } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SearchInput, Select } from "@/components/ui/field";
import { Empty, Loaded, NothingFound, State } from "@/components/ui/states";
import { Tag } from "@/components/ui/status";
import { type Column, Table } from "@/components/ui/table";
import { accountLabel, finds, providersOf } from "@/lib/find";
import { count, plural, tokens, useNow, useTimes } from "@/lib/format";
import { keyName, list, provider } from "@/lib/words";
import type { Warm } from "@/routes";
import { Page } from "@/shell/page";
import { leavingOut, offering } from "./logic";
import { ModelSheet } from "./sheet";

export const warm: Warm = (client, can) => void (can("accounts") && client.prefetchQuery(modelsQuery()));

export default function ModelsPage() {
  const can = useCan();
  const times = useTimes();
  const [query, setQuery] = useSearchParams();
  const change = (patch: Record<string, string>) =>
    setQuery((now) => {
      const next = new URLSearchParams(now);
      for (const [name, value] of Object.entries(patch)) value ? next.set(name, value) : next.delete(name);
      return next;
    });
  const keys = useKeys(can("keys"));
  const accounts = useAccounts(can("accounts"));
  const names = [...(keys.data?.consumers ?? []).map((k) => k.name), ...(keys.data?.unnamed_list ?? []).flatMap((k) => k.usage_name ?? [])];
  // without the right to see accounts only the list of a key can be asked for
  const everything = can("accounts");
  const key = query.get("key") || (everything ? "" : (names[0] ?? ""));
  const all = useModels("", everything);
  // the gateway gives the models only with the right to see accounts, also those of one key
  const some = useModels(key, !!key && everything);
  const shown = key ? some : all;
  const today = times.dayKey(useNow());
  const usage = useStats({ group_by: "model", from: today, to: today, top: 200 }, { enabled: can("usage") && times.ready, fresh: 60_000 });
  const used = usage.data && new Map(usage.data.groups.map((g) => [g.model, tokensOf(g)]));

  const picked = query.get("model");
  const open = picked ? (all.data ?? some.data)?.find((m) => m.id === picked) : undefined;
  const one = keys.data?.consumers.find((k) => k.name === key);
  const pick = names.includes(key) || !key ? names : [key, ...names];

  return (
    <Page title="Models" sub="Each key sees only the models of its own accounts." locks>
      <Card label="Models">
        <div className="ch flex-wrap">
          <span className="sec">Show what</span>
          {can("keys") ? (
            <Select
              label="Whose models"
              className="w-auto max-w-full min-w-[200px] phone:w-full"
              value={key}
              options={[...(everything ? [{ value: "", label: "everything offers" }] : []), ...pick.map((name) => ({ value: name, label: `${keyName(name)} sees` }))]}
              onChange={(to) => change({ key: to })}
            />
          ) : (
            <span className="b">everything offers</span>
          )}
          <span className="grow" />
          {shown.dataUpdatedAt > 0 && <span className="sm dim hm">Lists asked at {times.clock(shown.dataUpdatedAt)}</span>}
        </div>
        {key && some.data && <Why rules={one?.rules?.models} accounts={one ? one.accounts.map((a) => accounts.data?.find((b) => b.account_ids.includes(a.id))?.name ?? "") : []} />}
        {!everything && keys.data && !names.length ? (
          <Empty icon="model" title="No key yet">
            Every key has a list of its own here.
          </Empty>
        ) : (
          <Loaded what="The models" query={shown}>
            {(models) =>
              models.length ? (
                <Models models={models} all={all.data} accounts={accounts.data} used={used} withKeys={can("keys")} onOpen={(id) => change({ model: id })} />
              ) : key ? (
                <State icon="model" title={`${keyName(key)} sees no model`} action={everything && <Button onClick={() => change({ key: "" })}>Show everything</Button>}>
                  None of its accounts offers one that it may use.
                </State>
              ) : (
                <Empty icon="model" title="No models yet">
                  They come with the first account.
                </Empty>
              )
            }
          </Loaded>
        )}
      </Card>
      {open && <ModelSheet key={open.id} model={open} models={all.data ?? some.data ?? []} accounts={accounts.data} keys={names} onClose={() => change({ model: "" })} />}
    </Page>
  );
}

/** Why a key sees these and not others */
function Why({ rules, accounts }: { rules?: string[] | null; accounts: string[] }) {
  const from = [...new Set(accounts.filter(Boolean))];
  const text = rules?.length ? `This key may use only ${list(rules, 5)}.` : from.length ? `All models of ${list(from, 5)}.` : "";
  return text && <p className="sec px-card pb-3.5 [overflow-wrap:anywhere]">{text}</p>;
}

type ListProps = {
  models: Model[];
  /** the list of everything, which knows all keys of a model */
  all?: Model[];
  accounts: ReturnType<typeof useAccounts>["data"];
  used?: Map<string | undefined, number>;
  withKeys: boolean;
  onOpen: (id: string) => void;
};

const mostTags = 6;
const most = 100;
const sourcesOf = (m: Model) => providersOf([...m.accounts, ...(m.left_out ?? [])].map((a) => a.provider));

function Models({ models, all, accounts, used, withKeys, onOpen }: ListProps) {
  const [whole, setWhole] = useState(false);
  const [find, setFind] = useState("");
  const [from, setFrom] = useState("");
  const everywhere = new Map(all?.map((m) => [m.id, m.keys]));
  const sources = new Map(models.map((m) => [m.id, sourcesOf(m)]));
  const providers = [...new Set([...sources.values()].flat())].sort((a, b) => a.localeCompare(b));
  const rows = models.filter((m) => {
    const names = sources.get(m.id) ?? [];
    return (!from || names.includes(from)) && finds(find, m.name, m.id, ...m.other_names, ...names, ...[...m.accounts, ...(m.left_out ?? [])].map((a) => a.name));
  });
  const columns: Column<Model>[] = [
    {
      id: "model",
      head: "Model",
      width: 20,
      sort: (m) => m.name || m.id,
      cell: (m) => (
        <>
          <TextButton className="text-left [overflow-wrap:anywhere]" onClick={() => onOpen(m.id)}>
            {m.name || m.id}
          </TextButton>
          <br />
          <span className="sm dim [overflow-wrap:anywhere]">{m.off ? "Off on every account" : m.other_names.length ? `Also called ${list(m.other_names)}` : "No other name"}</span>
        </>
      ),
    },
    { id: "id", head: "Name in requests", width: 18, wide: true, sort: (m) => m.id, className: "num sec [overflow-wrap:anywhere]", cell: (m) => m.id },
    { id: "provider", head: "Provider", width: 15, sort: (m) => sources.get(m.id)?.join(", ") ?? "", cell: (m) => sources.get(m.id)?.join(", ") || "-" },
    {
      id: "accounts",
      head: "Accounts that offer it",
      sort: (m) => offering(m, accounts).length,
      wide: true,
      cell: (m) => {
        const has = offering(m, accounts);
        const from = [...has, ...leavingOut(m, accounts).map((a) => ({ ...a, left: true }))];
        const shown = from.length > mostTags ? from.slice(0, mostTags - 1) : from;
        return (
          <span className="flex flex-wrap gap-1 py-2">
            {shown.map((a) => {
              const left = "left" in a;
              const out = left ? "" : a.account?.state === "needs_sign_in" ? ", signed out" : a.account?.state === "needs_verification" ? ", to be verified" : a.account?.state === "plan_ended" ? ", plan ended" : "";
              return (
                <Tag key={a.id} className={out ? "text-destructive" : left ? "dim" : undefined}>
                  <span className="max-w-[220px] truncate">
                    {accountLabel(a.name, provider(a.provider))}
                    {left ? ", left out" : out || (!a.enabled ? ", off" : "")}
                  </span>
                </Tag>
              );
            })}
            {from.length > shown.length && <Tag>{count(from.length - shown.length)} more</Tag>}
          </span>
        );
      },
    },
    {
      id: "keys",
      head: withKeys ? "Keys" : <span className="mo">Accounts</span>,
      width: 8,
      right: true,
      sort: (m) => withKeys ? (everywhere.get(m.id) ?? m.keys)?.length ?? -1 : offering(m, accounts).length,
      cell: (m) => {
        const keys = everywhere.get(m.id) ?? m.keys;
        return (
          <>
            {withKeys && <span className="b font-sans text-[14px]">{keys ? count(keys.length) : "-"}</span>}
            <span className="mo sm dim font-sans whitespace-nowrap">{plural(offering(m, accounts).length, "account")}</span>
          </>
        );
      },
    },
    ...(used ? [{ id: "tokens", head: "Tokens today", width: 11, right: true, wide: true, sort: (m: Model) => used.get(m.id) ?? 0, cell: (m: Model) => tokens(used.get(m.id) ?? 0) }] : []),
  ];
  return (
    <>
      <div className="ch flex-wrap">
        <SearchInput label="Find a model" placeholder="Find by model, alias, or provider" value={find} onChange={setFind} />
        <Select label="Provider" className="w-auto max-w-full" value={from} onChange={setFrom} options={[{ value: "", label: "Every provider" }, ...providers.map((value) => ({ value, label: value }))]} />
      </div>
      {rows.length ? <Table label="Models" tall rows={rows} most={whole ? undefined : most} rowKey={(m) => m.id} columns={columns} /> : (
        <NothingFound what={find.trim() || from} onClear={() => { setFind(""); setFrom(""); }} />
      )}
      {rows.length > most && !whole && (
        <div className="border-t border-border px-card py-3">
          <Button small onClick={() => setWhole(true)}>
            Show all {count(rows.length)}
          </Button>
        </div>
      )}
    </>
  );
}
