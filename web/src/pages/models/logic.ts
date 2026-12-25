import type { Account } from "@/api/accounts";
import type { AccountSettings, Model } from "@/api/models";

/** The lines of a bought key that are this model. It can be there under more than one name */
export const linesOf = (account: Account | undefined, id: string) => account?.models?.filter((m) => m.name === id || m.alias === id) ?? [];

/** Switches them. The gateway knows a line by its alias when it has one */
export const switches = (account: Account, id: string, on: boolean) => linesOf(account, id).map((m) => ({ name: m.alias || m.name, on }));

type Alias = AccountSettings["aliases"][number];
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The same rule as in the gateway: a star stands for anything */
export function matches(pattern: string, id: string) {
  const text = pattern.trim().toLowerCase().split("*").map((one) => one.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`^${text.join(".*")}$`, "s").test(id.toLowerCase());
}

/** Why an account leaves a model out: its own line, or a pattern that covers more than this model */
export function leftOut(excluded: string[], id: string): "" | "line" | { pattern: string } {
  const pattern = excluded.find((one) => one.includes("*") && matches(one, id));
  if (pattern) return { pattern };
  return excluded.some((one) => same(one, id)) ? "line" : "";
}

export const switched = (excluded: string[], id: string, on: boolean) => (on ? excluded.filter((one) => !same(one, id)) : [...excluded, id]);

export const aliasesOf = (settings: AccountSettings, id: string) => settings.aliases.filter((one) => same(one.name, id)).map((one) => one.alias);

/** New names go to this model, away from whatever they meant on this account */
export function renamed(now: Alias[], id: string, { add, remove, here }: { add: string[]; remove: string[]; here: boolean }): Alias[] {
  const kept = now.filter((one) => !add.some((name) => same(name, one.alias)) && !(same(one.name, id) && remove.some((name) => same(name, one.alias))));
  // fork: the model keeps its own name too
  return here ? [...kept, ...add.map((alias) => ({ name: id, alias, fork: true }))] : kept;
}

/** Which other model a name stands for now, or is itself */
export function meaning(name: string, id: string, models: Model[]): { model: Model; own: boolean } | null {
  for (const model of models) {
    if (same(model.id, name)) return { model, own: true };
    if (!same(model.id, id) && model.other_names.some((one) => same(one, name))) return { model, own: false };
  }
  return null;
}

export function badName(name: string) {
  if (/\s/.test(name)) return "A name has no spaces.";
  if (name.length > 100) return "This name is too long.";
  return /[*(),"']/.test(name) ? "Use letters, digits, dots, dashes and slashes." : "";
}

/** The account of the list that an id of /models belongs to. A bought key has an id of its own in it */
export const accountFor = (accounts: Account[] | undefined, id: string) => accounts?.find((a) => a.id === id || a.account_ids.includes(id));

type Offer = { id: string; name: string; provider: string; enabled: boolean; account?: Account };

/** Two keys of one bought account are one line */
export function offering(model: Model, accounts: Account[] | undefined) {
  const out = new Map<string, Offer>();
  for (const one of model.accounts) {
    const account = accountFor(accounts, one.id);
    const id = account?.id ?? one.id;
    const before = out.get(id);
    out.set(id, { id, name: account?.name || one.name || one.id, provider: one.provider, enabled: one.enabled || !!before?.enabled, account });
  }
  return [...out.values()];
}

/** The accounts that leave the model out, as the gateway names them. One that still has it on another key is not among them */
export function leavingOut(model: Model, accounts: Account[] | undefined) {
  const has = new Set(offering(model, accounts).map((a) => a.id));
  const out = new Map<string, Offer>();
  for (const one of model.left_out ?? []) {
    const account = accountFor(accounts, one.id);
    const id = account?.id ?? one.id;
    if (!has.has(id)) out.set(id, { id, name: account?.name || one.name || one.id, provider: one.provider, enabled: account?.enabled ?? true, account });
  }
  return [...out.values()];
}
