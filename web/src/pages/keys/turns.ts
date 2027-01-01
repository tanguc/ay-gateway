import type { Answers, Key, KeyList, NextModels, Order } from "@/api/keys";
import { plural } from "@/lib/format";
import { list } from "@/lib/words";
import { type Choice, type Row, works } from "./logic";

// Who answers for a key: its accounts, how they take turns and what each one gets

export const orders: { value: Order; label: string; note: string }[] = [
  { value: "gateway", label: "As the gateway does", note: "The rule of the page Routing, the same for every key." },
  { value: "fill-first", label: "One after the other", note: "The first account answers until it is at its limit, then the next." },
  { value: "in-turn", label: "In turn", note: "Every account answers in turn, so all of them last." },
  { value: "by-share", label: "By share", note: "You choose how much each account gets." },
];
export const orderLabel = (order: Order) => orders.find((o) => o.value === order)?.label ?? orders[0]!.label;

/** An account in the list of a key */
export type Turn = Choice & { share: number | null; gone: boolean };

/** The accounts of a key as they answer. One the gateway no longer has stays in the list */
export function turnsOf(row: Pick<Row, "accounts" | "key">): Turn[] {
  const known = new Map(row.accounts.map((a) => [a.id, a]));
  const said = row.key?.answers?.accounts ?? [];
  const out = said.map(({ id, share }): Turn => {
    const one = known.get(id);
    known.delete(id);
    return { ...(one ?? { id, name: id.replace(/\.json$/, ""), kind: "", group: "", off: false }), share: share ?? null, gone: !!id && !one };
  });
  return [...out, ...[...known.values()].map((a) => ({ ...a, share: null, gone: false }))];
}

/** Why an account can't take a request now, "" when it can */
export function whyNot(t: Turn): string {
  if (t.gone) return "is gone";
  const state = t.account?.state;
  if (state === "needs_sign_in") return "is signed out";
  if (state === "needs_verification") return "has to be verified";
  if (state === "plan_ended") return "has an ended plan";
  if (t.off || state === "off") return "is turned off";
  if (state === "error") return "does not work";
  if (state === "limit_reached") return "is at its limit";
  if (state === "resting") return "rests for a moment";
  return works(t) ? "" : "does not work";
}

/** One look: who answers now, and what happens at a limit */
export function sentence(turns: Turn[], order: Order, goesOn = false): string {
  if (!turns.length) return "No account. Every request is refused.";
  // a share of 0 leaves an account out
  const part = order === "by-share" ? turns.filter((t) => t.share) : turns;
  const able = part.filter((t) => !whyNot(t));
  const out = part.filter((t) => whyNot(t));
  if (!able.length) {
    const refused = part.some((t) => t.account?.state === "plan_ended" || t.account?.state === "limit_reached") ? " Requests are refused." : "";
    return `Nobody can answer now: ${list(part.map((t) => `${t.name} ${whyNot(t)}`), 4)}.${refused}`;
  }
  const [first, second] = able;
  const mixed = (some: Turn[]) => new Set(some.map((t) => t.kind)).size > 1;
  if (able.length === 1) {
    const why = out.length ? `${part.length > 2 ? "Only " : ""}${first!.name} answers, because ${list(out.map((t) => `${t.name} ${whyNot(t)}`), 4)}.` : `${first!.name} answers.`;
    return goesOn ? why : `${why} When it is at its limit, requests are refused.`;
  }
  if (order === "fill-first") {
    // only those before it are the reason
    const before = part.slice(0, part.indexOf(first!));
    const now = `${first!.name} answers${before.length ? `, because ${list(before.map((t) => `${t.name} ${whyNot(t)}`), 4)}` : ""}.`;
    const then = able.length > 2 ? `${second!.name} goes on, then ${list(able.slice(2).map((t) => t.name))}` : `${second!.name} goes on`;
    return `${now} When it is at its limit, ${then}${mixed(able) ? ", for the models it has" : ""}.`;
  }
  const others = `When one is at its limit, the ${able.length > 2 ? "others go" : "other goes"} on${mixed(able) ? `, for the models ${able.length > 2 ? "they have" : "it has"}` : ""}.`;
  const names = list(able.map((t) => t.name), 5);
  if (order === "by-share") {
    const sum = able.reduce((n, t) => n + (t.share ?? 0), 0);
    const [a, ...rest] = able;
    const of = (t: Turn) => (sum === 100 ? `${t.share}%` : `${t.share} of ${sum}`);
    return `${a!.name} gets ${sum === 100 ? `${of(a!)} of the` : of(a!)} requests, ${list(rest.map((t) => `${t.name} ${of(t)}`), 5)}. ${others}`;
  }
  if (order === "in-turn") return `${names} take turns. ${others}`;
  const either = able.length > 4 ? `one of ${able.length} accounts` : `${able.slice(0, -1).map((t) => t.name).join(", ")} or ${able.at(-1)!.name}`;
  return `The gateway picks ${either}. ${others}`;
}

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

export function move<T>(all: T[], at: number, by: number): T[] {
  const to = at + by;
  if (to < 0 || to >= all.length) return all;
  const out = [...all];
  [out[at], out[to]] = [out[to]!, out[at]!];
  return out;
}

/** What a form holds. Shares are text, as they are typed */
export type Draft = {
  /** the key to follow, "" while none is picked. null: accounts of its own */
  same: string | null;
  ids: string[];
  order: Order;
  shares: Record<string, string>;
};
export const noDraft: Draft = { same: null, ids: [], order: "gateway", shares: {} };

export function draftOf(key: Pick<Key, "accounts" | "answers"> | undefined): Draft {
  if (!key) return noDraft;
  const { answers } = key;
  const said = answers?.accounts?.length ? answers.accounts : key.accounts.map((a) => ({ id: a.id, share: undefined }));
  return {
    same: answers?.same_as || null,
    ids: said.map((a) => a.id),
    order: answers?.order ?? "gateway",
    shares: Object.fromEntries(said.flatMap((a) => (a.share == null ? [] : [[a.id, String(a.share)]]))),
  };
}

const share = (d: Draft, id: string) => Number(d.shares[id]) || 0;
export const sumOf = (d: Draft) => d.ids.reduce((n, id) => n + share(d, id), 0);
const withShares = (d: Draft, parts: number[]): Draft => ({ ...d, shares: Object.fromEntries(d.ids.map((id, i) => [id, String(parts[i])])) });

/** One more account, or one less. The others keep their proportion */
export function pick(d: Draft, ids: string[]): Draft {
  const next = { ...d, ids };
  if (d.order !== "by-share" || !ids.length) return next;
  const more = ids.filter((id) => !d.ids.includes(id)).length;
  const kept = ids.length - more;
  if (more && kept === d.ids.length && more === 1) return withShares(next, balance([...d.ids.map((id) => share(d, id)), 0], kept, Math.floor(100 / ids.length)));
  // a place that gets nothing stands for the ones that left
  if (!more && ids.some((id) => share(d, id))) return withShares(next, balance([...ids.map((id) => share(d, id)), 0], ids.length, 0));
  return withShares(next, evenShares(ids.length));
}

export function setOrder(d: Draft, order: Order): Draft {
  const next = { ...d, order };
  return order === "by-share" && sumOf(next) !== 100 ? withShares(next, evenShares(d.ids.length)) : next;
}

export const step = (d: Draft, base: number[], id: string, to: number) => withShares(d, balance(base, d.ids.indexOf(id), to));
export const sharesNow = (d: Draft) => d.ids.map((id) => share(d, id));

/** Why it can't be saved, "" when it can */
export function missing(d: Draft): string {
  if (d.same !== null) return d.same ? "" : "Pick a key";
  if (!d.ids.length) return "Pick at least one account";
  if (d.order === "by-share" && d.ids.length > 1 && (d.ids.some((id) => !/^\d{1,3}$/.test(d.shares[id] ?? "")) || sumOf(d) !== 100)) return `The shares are whole numbers that add up to 100. Now they are ${sumOf(d)}`;
  return "";
}

/** What the gateway takes. A key that can't have an order gets the accounts only */
export function bodyOf(d: Draft, plain = false): { same_as: string } | { accounts: (string | { id: string; share: number })[]; order?: Order } {
  if (d.same !== null) return { same_as: d.same };
  if (plain) return { accounts: d.ids };
  if (d.order === "by-share") return { accounts: d.ids.map((id) => ({ id, share: d.ids.length === 1 ? 100 : share(d, id) })), order: d.order };
  return { accounts: d.ids, order: d.order };
}

export const sameDraft = (a: Draft, b: Draft) => (a.same !== null || b.same !== null ? a.same === b.same : JSON.stringify(bodyOf(a)) === JSON.stringify(bodyOf(b)));
export const nextOf = (answers?: Answers): NextModels => ({ on: !!answers?.next_models?.on, models: answers?.next_models?.models ?? [] });
const sameNext = (a: NextModels, b: NextModels) => a.on === b.on && (!a.on || a.models.join("\n") === b.models.join("\n"));

/** Several accounts as the gateway picks them. Its order has no other models to go on with */
export const noNext = (d: Draft) => d.same === null && d.order === "gateway" && d.ids.length > 1;
/** The next models a key has after a save */
export const nextFor = (d: Draft, next: NextModels): NextModels => (noNext(d) ? { ...next, on: false } : next);

/** What a save sends. `whole`: the accounts and their order too, and not only the next models */
export function saveBody(d: Draft, next: { was: NextModels; now: NextModels }, whole = true) {
  if (d.same !== null) return { same_as: d.same };
  const then = nextFor(d, next.now);
  if (d.order === "gateway" && !then.on) return { ...(whole && bodyOf(d)), ...(next.was.on && { next_models: { on: false } }) };
  // next models need an order of the key's own. With one account it changes nothing else
  const order: Order = d.order === "gateway" ? "fill-first" : d.order;
  return { ...(whole ? bodyOf({ ...d, order }) : order !== d.order && { order }), ...(JSON.stringify(then) !== JSON.stringify(next.was) && { next_models: then }) };
}

/** Who answers for a key as one text, to see whether somebody changed it */
export function seenOf(key: Pick<Key, "answers"> | undefined) {
  const { answers } = key ?? {};
  return answers ? JSON.stringify([answers.order, answers.accounts?.map((a) => [a.id, a.share ?? null]), nextOf(answers), answers.same_as || ""]) : "";
}

/**
 * Whether saving the same again helps: somebody changed the accounts of the key,
 * or of one that follows it, by hand in the config file. What the key it follows
 * lost is put right there.
 */
export function repairs(key: Pick<Key, "answers"> | undefined, keys: Pick<KeyList, "consumers"> | undefined): boolean {
  const differs = (name: string) => !!keys?.consumers.find((k) => k.name === name)?.answers?.differs;
  const { differs: own, same_as, followed_by } = key?.answers ?? {};
  return same_as ? !!own && !differs(same_as) : !!own || !!followed_by?.some(differs);
}

type Names = (id: string) => string;

/** The accounts as one line: "a, then b", "a 80%, b 20%" */
export function lineOf(ids: string[], order: Order, shares: (id: string) => number, name: Names): string {
  const names = ids.map((id) => (order === "by-share" && ids.length > 1 ? `${name(id)} ${shares(id)}%` : name(id)));
  return order === "fill-first" && names.length < 5 ? names.join(", then ") : list(names, 5);
}
export const draftLine = (d: Draft, name: Names) => (d.same !== null ? `Same accounts as ${d.same}` : lineOf(d.ids, d.order, (id) => share(d, id), name));
export const answersLine = (answers: Answers | undefined, name: Names) => {
  const all = answers?.accounts ?? [];
  // without the right to see accounts the gateway says how many, not which
  if (all.some((a) => !a.id)) return plural(all.length, "account");
  return lineOf(all.map((a) => a.id), answers?.order ?? "gateway", (id) => all.find((a) => a.id === id)?.share ?? 0, name) || "No account";
};

/** What a save changes, one sentence each. Empty when nothing does */
export function changes(was: Draft, now: Draft, next: { was: NextModels; now: NextModels }, name: Names, model: Names = (id) => id): string[] {
  const out: string[] = [];
  if (now.same !== null) return was.same === now.same || !now.same ? [] : [`It uses the same accounts as ${now.same} from now on, and follows every change there.`];
  if (was.same) out.push(`It no longer follows ${was.same}.`);
  const more = now.ids.filter((id) => !was.ids.includes(id));
  const less = was.ids.filter((id) => !now.ids.includes(id));
  if (more.length) out.push(`${list(more.map(name), 5)} ${more.length === 1 ? "is" : "are"} added.`);
  if (less.length) out.push(`${list(less.map(name), 5)} ${less.length === 1 ? "stops" : "stop"} at once for this key.`);
  const turns = (d: Draft) => (d.order === "fill-first" ? d.ids : d.order === "by-share" ? sharesNow(d) : []).join("\n");
  if (now.ids.length > 1 && (was.order !== now.order || turns(was) !== turns(now))) out.push(`${orderLabel(now.order)}: ${draftLine(now, name)}.`);
  const then = nextFor(now, next.now);
  if (!sameNext(next.was, then)) out.push(then.on ? `When none of them can serve a model, ${list(then.models.map(model), 5)} ${then.models.length === 1 ? "answers" : "answer"} in its place.` : `Nothing answers in the place of a model that can't be served${noNext(now) ? ": the order of the gateway has no other models to go on with" : ""}.`);
  return out;
}

/** The keys another one can follow: they have accounts and an order of their own */
export function canFollow(keys: Pick<KeyList, "consumers" | "gateway_key"> | undefined, names: string[] = []): Key[] {
  // one that others follow can't follow itself
  if (!keys || keys.consumers.some((k) => names.includes(k.name) && k.answers?.followed_by?.length)) return [];
  const own = (k: Key) => k.key_list.some((one) => one.fingerprint === keys.gateway_key);
  return keys.consumers.filter((k) => !names.includes(k.name) && !own(k) && !k.template && !k.answers?.same_as && k.state !== "no_accounts").sort((a, b) => a.name.localeCompare(b.name));
}

/** The ids a draft reaches */
export const reachOfDraft = (d: Draft, keys: Pick<KeyList, "consumers"> | undefined) => (d.same === null ? d.ids : (keys?.consumers.find((k) => k.name === d.same)?.accounts.map((a) => a.id) ?? []));

export const followersOf = (row: Pick<Row, "key">) => row.key?.answers?.followed_by ?? [];

const free = "Give them accounts of their own first.";
/** For a save without a key to follow: somebody made this one follow another in the meantime */
export const followsNow = { follows_another: "This key uses the same accounts as another key now, so the model to go on with changes there. Close this and look again." };
/** What the gateway says when a change of accounts can't be */
export const refusals: Record<string, string> = {
  followed: `Other keys use the same accounts as this key, so it can't follow another one. ${free}`,
  follows_another: "The key you picked follows another one itself. Pick that one, or a key with accounts of its own.",
  follows_itself: "A key can't follow itself. Pick another key.",
  cannot_be_followed: "No key can follow the one you picked: it is the gateway's own, has a template, or has no accounts. Pick another key.",
  invalid_order: "Going on with another model does not work with the order of the gateway. Pick how the accounts take turns, or turn it off.",
  invalid_shares: "The shares must be whole numbers that add up to 100. Look at them again.",
  mixed_scopes: "These accounts belong to groups that stay apart, so one key can't have them all. Take some out.",
  ambiguous_scope: "One of these accounts is in several groups, so no key can use it. Take it out.",
  outside_accounts: "Your role does not reach all of these accounts. Pick only yours.",
  first_key: "This is the gateway's own key. It takes accounts, but no order, and it can't follow another key.",
  too_many_consumers: "Too many keys follow this one to change them all at once. Give some of them accounts of their own first.",
  invalid_models: "One of the models to go on with can't be used here. Pick another one.",
};
