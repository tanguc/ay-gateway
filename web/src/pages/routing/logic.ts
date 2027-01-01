import type { Account } from "@/api/accounts";
import { leftOf, namesOf, noLimit } from "@/api/accounts";
import type { KeyList } from "@/api/keys";
import { count, percent, plural, type Times } from "@/lib/format";
import { keyName } from "@/lib/words";
import { orderLabel } from "../keys/turns";

export type Setting = { path: string; kind: string; min: number; max: number; choices?: string[]; value: unknown };

export const paths = {
  strategy: "routing.strategy",
  again: "routing.retry.request-retry",
  accounts: "routing.retry.max-retry-credentials",
  wait: "routing.retry.max-retry-interval",
  stay: "routing.session-affinity",
  long: "routing.session-affinity-ttl",
} as const;

export const strategies = [
  { value: "round-robin", label: "In turn", note: "Each request goes to the next account" },
  { value: "weighted-round-robin", label: "By share", note: "An account with share 2 gets twice as many as one with share 1" },
  { value: "fill-first", label: "One after the other", note: "One account until it is at its limit, then the next" },
];

/** Seconds of "1h", "90m" or "1h30m0s". 0 when it is something else */
export function seconds(span: string) {
  if (!/^(\d+(\.\d+)?[hms])+$/.test(span)) return 0;
  let all = 0;
  for (const [, n, unit] of span.matchAll(/([\d.]+)([hms])/g)) all += Number(n) * { h: 3600, m: 60, s: 1 }[unit as "h" | "m" | "s"];
  return all;
}

const lengths = [
  { value: "10m", label: "10 minutes" },
  { value: "1h", label: "1 hour" },
  { value: "24h", label: "1 day" },
];

/** The three of the page, and what the config file has when it is another one */
export function lengthOptions(now: string) {
  const known = lengths.find((one) => seconds(one.value) === seconds(now));
  if (known) return lengths.map((one) => (one === known ? { ...one, value: now } : one));
  return [...lengths, { value: now, label: now.replace(/(?<=[hm])0[ms](0s)?$/, "") }];
}

/** The gateway knows any whole number, the page three words. A number between them stays what it is */
const ranks = { "10": "High", "0": "Normal", "-10": "Low" };
export function rankOptions(now: number) {
  const all = ["10", "0", "-10"].map((value) => ({ value, label: ranks[value as keyof typeof ranks] }));
  if (all.some((one) => Number(one.value) === now)) return all;
  return [...all, { value: String(now), label: `Rank ${now}` }].sort((a, b) => Number(b.value) - Number(a.value));
}
export const rankName = (now: number) => rankOptions(now).find((one) => Number(one.value) === now)!.label;

/** A whole number in these limits, or what is wrong with it */
export function wrongNumber(text: string, min: number, max: number) {
  const n = Number(text);
  return /^\d+$/.test(text.trim()) && n >= min && n <= max ? "" : `Use a whole number from ${count(min)} to ${count(max)}`;
}

/** "64% of the week left", "Needs a sign-in" */
export function standing(a: Account): { text: string; tone: string } {
  if (!a.enabled) return { text: "Switched off", tone: "sec" };
  if (a.state === "needs_sign_in") return { text: "Needs a sign-in", tone: "bad" };
  if (a.state === "needs_verification") return { text: "Verify account", tone: "bad" };
  if (a.state === "plan_ended") return { text: "Plan ended", tone: "bad" };
  if (a.state === "error") return { text: "Does not work", tone: "bad" };
  if (a.state === "limit_reached") return { text: "Limit reached", tone: "low b" };
  const [week, five] = [leftOf(a, "week"), leftOf(a, "5h")];
  if (week === null && five === null) return { text: noLimit(a), tone: "sec" };
  const [left, what] = week === null || (five !== null && five < 10 && five < week) ? [five!, "5 hours"] : [week, "week"];
  return { text: `${percent(left)} of the ${what} left`, tone: left < 10 ? "low b" : "sec" };
}

// who answers

export type Reason = { reason: string; until?: string | null };
export type Answer = {
  result: "one" | "one_of" | "nobody" | "refused" | "unknown_model" | "no_model";
  answers: string[] | null;
  accounts: { id: string; name?: string; provider: string; answers: boolean; reachable: boolean; reasons: Reason[] | null }[];
  refusal?: { status: number; code: string; message: string } | null;
  strategy?: string;
  notes?: unknown[] | null;
  goes_on_with?: string;
};

export type Step = { id: string; kind: "key" | "yes" | "no" | "skip"; title: string; text: string };

const closed = ["not_in_accounts", "other_group", "not_for_this_key"];
const most = 12;

type Input = { answer: Answer; model: string; key: string; keys?: KeyList; accounts?: Account[]; shares?: Map<string, number>; times: Times; now: Date };

/** The gateway left the names out: the reader does not see accounts, and gets the accounts of the key without their ids */
export const unnamed = (answer: Answer) => answer.accounts.some((a) => !a.id) || (answer.answers ?? []).some((id) => !id);

/** The big line: who it will be */
export function headline(answer: Answer, name: (id: string) => string) {
  const who = answer.answers ?? [];
  if (!who.length) return answer.goes_on_with ? `Goes on with ${answer.goes_on_with}` : "Refused";
  if (unnamed(answer)) return who.length === 1 ? "One account answers" : `One of ${count(who.length)} accounts`;
  if (who.length === 1) return `${name(who[0]!)} answers`;
  return who.length === 2 ? `${name(who[0]!)} or ${name(who[1]!)}` : `One of ${count(who.length)} accounts`;
}

/** Names as on Logs: a bought account with two keys says which key */
export const namer = (answer: Answer, accounts?: Account[]) => {
  const names = namesOf(accounts);
  return (id: string) => (accounts?.some((a) => a.account_ids.includes(id)) ? names(id) : answer.accounts.find((a) => a.id === id)?.name || id);
};

/** The way of a request, from its key to an account or a refusal */
export function steps({ answer, model, key, keys, accounts, shares: known, times, now }: Input): Step[] {
  const name = namer(answer, accounts);
  const of = (id: string) => accounts?.find((a) => a.account_ids.includes(id));
  const out: Step[] = [{ id: "key", kind: "key", title: keyName(key), text: keyText(key, keys) }];
  const who = answer.answers ?? [];
  if (unnamed(answer)) return [...out, ...unnamedSteps(answer, model, times, now)];
  // what a share is worth among those that answer. Nothing is said when one is not known, as for bought keys
  const own = keys?.consumers.find((k) => k.name === key)?.answers;
  const list = own && own.order !== "gateway" ? (own.accounts ?? []) : [];
  const byShare = own?.order === "by-share" || (!list.length && answer.strategy === "weighted-round-robin");
  const shares = who.map((id) => (list.length ? (list.find((a) => a.id === id)?.share ?? Number.NaN) : (known?.get(of(id)?.id ?? "") ?? Number.NaN)));
  const all = shares.reduce((a, n) => a + n, 0);
  const week = (id: string) => {
    const left = of(id) ? leftOf(of(id)!, "week") : null;
    return left === null ? "" : `, ${percent(left)} of its week is left`;
  };

  who.slice(0, most).forEach((id, i) => {
    const share = byShare && who.length > 1 && all > 0 ? `Gets ${shares[i]} of ${all} requests` : who.length > 1 ? "May answer" : "Answers";
    out.push({ id, kind: "yes", title: name(id), text: share + week(id) });
  });
  if (who.length > most) out.push({ id: "more who answer", kind: "yes", title: `${count(who.length - most)} more accounts`, text: "May answer" });

  const rest = answer.accounts.filter((a) => !who.includes(a.id));
  const reach = rest.filter((a) => a.reachable && !a.reasons?.some((r) => closed.includes(r.reason)));
  const place = (id: string) => list.findIndex((a) => a.id === id);
  const behind = reach.filter((a) => a.reasons?.length === 1 && a.reasons[0]!.reason === "lower_priority").sort((a, b) => place(a.id) - place(b.id));
  const first = who.length === 1 ? of(who[0]!) : undefined;
  const words = (a: Answer["accounts"][number]): Step => {
    if (behind.includes(a)) {
      // the order of a key goes by its list, not by the rank of an account
      if (own?.order === "fill-first") return { id: a.id, kind: "skip", title: name(a.id), text: a === behind[0] ? `Next, when ${first ? first.name : "the first"} is at its limit` : "After that" };
      const next = answer.strategy === "fill-first" && first && of(a.id)?.priority === first.priority;
      return { id: a.id, kind: "skip", title: name(a.id), text: next ? `Next, when ${first.name} is full` : "Next, lower rank" };
    }
    const why = a.reasons?.find((r) => r.reason !== "lower_priority" && r.reason !== "model_not_offered") ?? a.reasons?.[0];
    // an account that never has this model is not in trouble
    const only = a.reasons?.some((r) => r.reason === "model_not_offered");
    const reason = only ? { reason: "model_not_offered" } : why;
    return { id: a.id, kind: only || reason?.reason === "model_left_out" || reason?.reason === "off" ? "skip" : "no", title: name(a.id), text: reasonText(reason, model, times, now) };
  };
  const others = [...behind, ...reach.filter((a) => !behind.includes(a))].map(words);
  out.push(...others.slice(0, most));
  if (others.length > most) out.push({ id: "more others", kind: "skip", title: `${count(others.length - most)} more accounts`, text: "Can't answer this either, or come later" });

  const shut = rest.filter((a) => !reach.includes(a));
  if (shut.length) {
    out.push({ id: "no access", kind: "skip", title: `${count(shut.length)} other ${shut.length === 1 ? "account" : "accounts"}`, text: `No access: ${some(shut.map((a) => name(a.id)))}` });
  }
  if (!who.length) {
    out.push(
      answer.goes_on_with
        ? { id: "goes on", kind: "yes", title: answer.goes_on_with, text: "The key goes on with this model" }
        : { id: "refused", kind: "no", title: "Refused", text: refusedText(answer, model) },
    );
  }
  return out;
}

/** Without names: how many accounts answer, and how many don't for each reason */
function unnamedSteps(answer: Answer, model: string, times: Times, now: Date): Step[] {
  const out: Step[] = [];
  const yes = answer.accounts.filter((a) => a.answers).length || (answer.answers ?? []).length;
  if (yes) out.push({ id: "answer", kind: "yes", title: plural(yes, "account"), text: `${yes > 1 ? "May answer" : "Answers"}. The names are for people who see accounts.` });
  const why = new Map<string, { n: number; skip: boolean }>();
  for (const a of answer.accounts.filter((a) => !a.answers)) {
    const reasons = a.reasons ?? [];
    const behind = reasons.length === 1 && reasons[0]!.reason === "lower_priority";
    const reason = reasons.find((r) => r.reason === "model_not_offered") ?? reasons.find((r) => r.reason !== "lower_priority") ?? reasons[0];
    const text = behind ? "Next, lower rank" : reasonText(reason, model, times, now);
    const one = why.get(text) ?? { n: 0, skip: behind || ["model_not_offered", "model_left_out", "off"].includes(reason?.reason ?? "") };
    why.set(text, { ...one, n: one.n + 1 });
  }
  for (const [text, { n, skip }] of why) out.push({ id: text, kind: skip ? "skip" : "no", title: plural(n, "account"), text });
  if (!yes) {
    out.push(
      answer.goes_on_with
        ? { id: "goes on", kind: "yes", title: answer.goes_on_with, text: "The key goes on with this model" }
        : { id: "refused", kind: "no", title: "Refused", text: refusedText(answer, model) },
    );
  }
  return out;
}

const some = (names: string[]) => (names.length > 7 ? `${names.slice(0, 6).join(", ")} and ${count(names.length - 6)} more` : names.join(", "));

function keyText(key: string, keys?: KeyList) {
  if (keys?.limits === "unlimited") return "Reaches every account, the access rules are off";
  const one = keys?.consumers.find((k) => k.name === key);
  const { same_as: same, order = "gateway" } = one?.answers ?? {};
  if (same) return `Same accounts as ${same}`;
  if (one) return order === "gateway" ? "Accounts picked by hand" : `Accounts of its own, ${orderLabel(order).toLowerCase()}`;
  return `Reaches all of ${keys?.unnamed_list.find((k) => k.usage_name === key)?.scope || "main"}`;
}

function refusedText(answer: Answer, model: string) {
  if (answer.result === "unknown_model") return `No account of this gateway knows ${model}`;
  if (answer.result === "refused" && answer.refusal?.message) return answer.refusal.message;
  return "No account of this key can answer";
}

function reasonText(why: Reason | undefined, model: string, times: Times, now: Date) {
  const until = why?.until && Date.parse(why.until) > now.getTime() ? ` until ${times.moment(why.until, now)}` : "";
  switch (why?.reason) {
    case "off":
      return "Switched off";
    case "needs_sign_in":
      return "Needs a sign-in";
    case "needs_verification":
      return `Google wants the account verified${until.replace(" until ", ", next try ")}`;
    case "plan_ended":
      return `Plan ended${until.replace(" until ", ", next try ")}`;
    case "token_expired":
      return "Its sign-in has expired";
    case "resting":
      return `Rests${until}`;
    case "limit_reached":
      return `Its limit is reached${until}`;
    case "model_left_out":
      return `Leaves ${model} out`;
    case "model_not_offered":
      return `Does not offer ${model}`;
    case "provider_not_running":
      return "Its provider does not run";
    case "weight_zero":
      return "Has share 0";
    default:
      return "Can't answer right now";
  }
}
