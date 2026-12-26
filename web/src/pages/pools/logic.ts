import { type Account, leftOf } from "@/api/accounts";
import type { Tone } from "@/components/ui/status";
import { percent, plural, span } from "@/lib/format";
import { list, provider } from "@/lib/words";
import type { Forecast } from "@/api/usage";
import { kindOf, runsOut } from "../accounts/logic";
import type { Order, Pool, PoolAccount } from "./api";

export const orders: { value: Order; label: string; note: string }[] = [
  { value: "fill-first", label: "Fill the first", note: "The first account answers until it is full, then the next." },
  { value: "in-turn", label: "In turn", note: "Every account answers in turn, so all of them last." },
  { value: "by-share", label: "By share", note: "You choose how much each one gets." },
];
export const orderOf = (order: Order) => orders.find((o) => o.value === order) ?? orders[0]!;

/** An account in a pool. A bought one has an id for each of its keys, and is one line all the same */
export type Member = { id: string; ids: string[]; name: string; kind: string; share: number | null; account?: Account; gone: boolean };

const shortName = (id: string) => id.replace(/\.json$/, "").replace(/:[0-9a-f]{12}$/, "");

/** How many accounts of a pool came without a name */
export const unnamedIn = (pool: Pick<Pool, "accounts">) => pool.accounts.filter((a) => !a.id).length;
export const unnamedText = (n: number) => `${plural(n, "account")}. Their names are for people who see accounts.`;

export function membersOf(accounts: PoolAccount[], all: Account[] | undefined): Member[] {
  const owner = new Map((all ?? []).flatMap((a) => [a.id, ...a.account_ids].map((id) => [id, a] as const)));
  const out = new Map<string, Member>();
  for (const one of accounts) {
    if (!one.id) continue;
    const account = owner.get(one.id);
    const id = account?.id ?? one.id;
    const have = out.get(id);
    if (have) {
      have.ids.push(one.id);
      if (one.share !== null) have.share = (have.share ?? 0) + one.share;
      continue;
    }
    out.set(id, {
      id,
      ids: [one.id],
      name: account?.name ?? shortName(one.id),
      kind: account ? kindOf(account) : one.kind === "bought_key" ? "Bought key" : provider(one.provider ?? ""),
      share: one.share,
      account,
      gone: one.present === false,
    });
  }
  return [...out.values()];
}

export const memberOf = (a: Account): Member => ({ id: a.id, ids: a.account_ids, name: a.name, kind: kindOf(a), share: null, account: a, gone: false });

/** Whole percents that add up to 100 */
export function evenShares(n: number) {
  return Array.from({ length: n }, (_, i) => Math.floor(100 / n) + (i < 100 % n ? 1 : 0));
}

const whole = (n: number) => Math.min(100, Math.max(0, Math.round(n) || 0));

/**
 * The shares when the one at `at` becomes `value`: the others get what is left
 * of 100, in proportion to `base`, which is what they were before the first
 * step. So up and down again gives the same numbers. The gateway takes 0 as a
 * share, so that is the least. Each percent goes to the one furthest below its
 * part: that way no other share shrinks when there is more to give.
 */
export function balance(base: number[], at: number, value: number): number[] {
  if (base.length < 2) return base.map(() => 100);
  const next = whole(value);
  let weights = base.map((n, i) => (i === at ? 0 : whole(n)));
  if (!weights.some(Boolean)) weights = base.map((_, i) => (i === at ? 0 : 1));
  const out = base.map((_, i) => (i === at ? next : 0));
  for (let left = 100 - next; left > 0; left--) {
    let to = -1;
    let most = 0;
    for (const [i, weight] of weights.entries()) {
      const want = weight / (2 * out[i]! + 1);
      if (i !== at && want > most) [to, most] = [i, want];
    }
    out[to]!++;
  }
  return out;
}

/** The form the gateway takes. The share of a bought key is split between its keys */
export function bodyOf(members: Member[], order: Order) {
  if (order !== "by-share") return members.flatMap((m) => m.ids.map((id) => ({ id })));
  const sum = members.reduce((n, m) => n + (m.share ?? 0), 0);
  const even = evenShares(members.length);
  return members.flatMap((m, i) => {
    const share = sum === 100 ? (m.share ?? 0) : even[i]!;
    return m.ids.map((id, j) => ({ id, share: Math.floor(share / m.ids.length) + (j < share % m.ids.length ? 1 : 0) }));
  });
}

const stopped = (m: Member) => m.gone || (m.account && (!m.account.enabled || ["off", "needs_sign_in", "error", "limit_reached"].includes(m.account.state)));

/** What stands where the week would: null when the week is known */
export function whyNoWeek(m: Member): { text: string; bad?: boolean } | null {
  if (m.gone) return { text: "Gone from the gateway", bad: true };
  if (!m.account) return { text: "" };
  if (!m.account.enabled || m.account.state === "off") return { text: "Turned off" };
  if (m.account.state === "needs_sign_in") return { text: "Signed out", bad: true };
  if (m.account.state === "error") return { text: "Does not work", bad: true };
  return leftOf(m.account, "week") === null ? { text: "No limit known" } : null;
}

export function statusOf(members: Member[], forecasts: Forecast[] | undefined, now: Date): { tone: Tone; text: string } {
  if (!members.length || members.every(stopped)) return { tone: "out", text: "No account left" };
  const low = members.filter((m) => stopped(m) || (m.account && runsOut(m.account, forecasts, now)));
  if (!low.length) return { tone: "ok", text: "Works" };
  if (low.length > 1) return { tone: "full", text: `${low.length} accounts run out` };
  const one = low[0]!;
  const what = !stopped(one) ? "runs out" : one.gone ? "is gone" : one.account?.state === "limit_reached" ? "is full" : one.account?.state === "needs_sign_in" ? "is signed out" : one.account?.state === "error" ? "does not work" : "is off";
  return { tone: "full", text: `${one.name} ${what}` };
}

export type Step = { title: string; text: string; dot: "or" | "" | "sk1" };

export function whatNext(pool: Pick<Pool, "order" | "next_models">, members: Member[], forecasts: Forecast[] | undefined, now: Date, nameOf = (id: string) => id): Step[] {
  const able = members.filter((m) => !stopped(m));
  const full: Step = { title: "All full", text: "Requests are refused until the first limit starts again", dot: "sk1" };
  if (!able.length) return [{ title: "Nobody can answer now", text: "Requests are refused", dot: "sk1" }];
  if (able.length === 1 && members.length > 1 && pool.order !== "fill-first") {
    return [{ title: `Only ${able[0]!.name} answers`, text: "The others can't right now", dot: "or" }, full];
  }
  if (pool.order !== "fill-first") {
    return [
      { title: pool.order === "in-turn" ? "They take turns" : "They share the requests", text: list(able.map((m) => m.name)), dot: "or" },
      { title: "One is full", text: "The others take over its requests", dot: "" },
      full,
    ];
  }
  const [first, ...rest] = able;
  const week = first!.account ? leftOf(first!.account, "week") : null;
  const out = first!.account && runsOut(first!.account, forecasts, now);
  const next = pool.next_models.on ? pool.next_models.models[0] : undefined;
  return [
    {
      title: `${first!.name} answers now`,
      text: week === null ? "It has no known limit" : `${percent(week)} of its week is left${out ? `, enough for ${span((out.at - now.getTime()) / 1000)}` : ""}`,
      dot: "or",
    },
    ...rest.map((m): Step => ({ title: `Then ${m.name}`, text: next ? `Also for models it does not have, with ${nameOf(next)}` : "For the models it offers", dot: "" })),
    full,
  ];
}

/** Models of the accounts in a pool, with who has them */
export function modelsOf(models: { id: string; name?: string; accounts: { id: string }[] }[], members: Member[]) {
  const owner = new Map(members.flatMap((m) => [m.id, ...m.ids].map((id) => [id, m] as const)));
  return models.flatMap((m) => {
    const who = [...new Set(m.accounts.map((a) => owner.get(a.id)).filter((x) => !!x))];
    return who.length ? [{ id: m.id, name: m.name || m.id, who: who.map((x) => x.name) }] : [];
  });
}

/** Accounts of two groups never answer for each other, only those of the main one go with all */
export function apart(a: Account, picked: Member[], main: string): string {
  const other = picked.find((m) => m.account?.scope && m.account.scope !== main && m.id !== a.id);
  if (!other || !a.scope || a.scope === main || a.scope === other.account!.scope) return "";
  return `Not together with ${other.name}: ${a.scope} and ${other.account!.scope} stay apart.`;
}

export function move<T>(all: T[], at: number, by: number): T[] {
  const to = at + by;
  if (to < 0 || to >= all.length) return all;
  const out = [...all];
  [out[at], out[to]] = [out[to]!, out[at]!];
  return out;
}

export const poolWords: Record<string, string> = {
  name_in_use: "Another pool has this name, or had it and keys still ask for it.",
  mixed_scopes: "Accounts of these groups can't be in one pool.",
  ambiguous_scope: "One of these accounts is in several groups, so no key can use it.",
  outside_accounts: "Your role does not reach all of these accounts.",
  too_many_consumers: "Too many keys use this pool to change it at once.",
  invalid_models: "One of these models can't be used here.",
  too_long: "This text is too long.",
};
