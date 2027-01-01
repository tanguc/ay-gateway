import type { Account } from "@/api/accounts";
import { tokensOf, type UsageGroup } from "@/api/usage";
import type { SearchOption } from "@/components/ui/search-select";
import { distinctLabels } from "@/lib/find";
import { tokens } from "@/lib/format";
import { provider } from "@/lib/words";
import type { View } from "./logic";

// One filter for the accounts and their providers: each provider with its accounts below it

const ofProvider = "provider:";
const between = "|";

/** The ids in the address. A login can have more than one */
export const idsIn = (value: string) => value.split(between);

/** A ChatGPT login gets a file for each plan it had, so the plan at the end of the name is left out */
const loginOf = (id: string) => /^(codex-[0-9a-f]{8}-.+)-[a-z]+\.json$/.exec(id)?.[1] ?? id;

type Entry = { ids: string[]; name: string; provider?: string; plan?: string | null; email?: string | null; off: boolean; tokens: number };

const byUse = (a: { tokens: number; name: string }, b: { tokens: number; name: string }) => b.tokens - a.tokens || a.name.localeCompare(b.name, "en", { numeric: true });

function entriesOf(used: UsageGroup[], accounts: Account[]) {
  const entries = new Map<string, Entry>();
  const add = (key: string, id: string, more: Omit<Entry, "ids" | "tokens">) => {
    const there = entries.get(key);
    if (!there) return void entries.set(key, { ...more, ids: [id], tokens: 0 });
    if (!there.ids.includes(id)) there.ids.push(id);
    // the file that is on says which plan it is now
    if (there.off && !more.off) Object.assign(there, more);
  };
  const keys = new Map<string, string>();
  for (const a of accounts)
    for (const id of a.account_ids) {
      const key = loginOf(a.id);
      keys.set(id, key);
      add(key, id, { name: a.name, provider: a.provider, plan: a.plan, email: a.email, off: !a.enabled || a.state === "off" });
    }
  for (const g of used) {
    const id = g.account ?? "";
    if (!id || id === "(other)") continue;
    const key = keys.get(id) ?? loginOf(id);
    const name = id === "(none)" ? "No account" : id === "(unknown)" ? "Account not known" : g.account_name || id;
    add(key, id, { name, provider: id[0] === "(" ? undefined : g.provider, off: true });
    entries.get(key)!.tokens += tokensOf(g);
  }
  return [...entries.values()].filter((one) => one.tokens || !one.off);
}

export type AccountFilter = { value: string; options: SearchOption[]; pick: (value: string) => Record<string, string> };

/** used are the accounts of the period, or its providers for a person who may not see accounts */
export function accountFilter(used: UsageGroup[], accounts: Account[], filters: View["filters"], named: boolean): AccountFilter {
  const entries = named ? entriesOf(used, accounts) : [];
  const groups = new Map<string, { name: string; tokens: number; entries: Entry[] }>();
  const group = (id: string) => groups.get(id) ?? groups.set(id, { name: provider(id), tokens: 0, entries: [] }).get(id)!;
  for (const one of entries) {
    if (!one.provider) continue;
    const into = group(one.provider);
    into.entries.push(one);
    into.tokens += one.tokens;
  }
  if (!named) for (const g of used) if (g.provider && g.provider[0] !== "(") group(g.provider).tokens += tokensOf(g);
  if (filters.provider) group(filters.provider);

  const picked = filters.account ?? "";
  const ids = picked ? idsIn(picked) : [];
  if (picked && !entries.some((one) => one.ids.some((id) => ids.includes(id)))) entries.push({ ids, name: picked.replace(/\.json$/, ""), off: true, tokens: 0 });

  const text = (one: Entry) => [one.provider && provider(one.provider), one.plan].filter(Boolean).join(" · ");
  const labels = distinctLabels(new Map(entries.map((one) => [one.ids.join(between), `${one.name}, ${text(one)}`])));
  const option = (one: Entry): SearchOption => {
    const value = one.ids.join(between);
    return {
      value,
      label: one.name + labels.get(value)!.slice(`${one.name}, ${text(one)}`.length),
      detail: [text(one), one.off && one.provider && "turned off"].filter(Boolean).join(" · "),
      note: one.tokens ? tokens(one.tokens) : undefined,
      search: one.email ?? undefined,
      inset: !!one.provider,
    };
  };
  const options: SearchOption[] = [{ value: "", label: named ? "Every account" : "Every provider" }];
  for (const [id, one] of [...groups].sort(([, a], [, b]) => byUse(a, b))) {
    options.push({ value: ofProvider + id, label: named ? `All ${one.name}` : one.name, note: one.tokens ? tokens(one.tokens) : undefined, head: named });
    options.push(...one.entries.sort(byUse).map(option));
  }
  options.push(...entries.filter((one) => !one.provider).sort(byUse).map(option));

  const at = ids.length ? entries.find((one) => one.ids.some((id) => ids.includes(id))) : undefined;
  // a line of the table can be one file of a login that has more
  if (at && at.ids.length !== ids.length) options.push({ ...option(at), value: picked, detail: `${text(at)} · one of its files`, note: undefined });
  return {
    value: at ? picked : filters.provider ? ofProvider + filters.provider : "",
    options,
    pick: (value) => (value.startsWith(ofProvider) ? { provider: value.slice(ofProvider.length), account: "" } : { account: value, provider: "" }),
  };
}
