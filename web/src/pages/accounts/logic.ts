import { type Account, leftOf, limitOf, noLimit, runsOut } from "@/api/accounts";
import type { AuditEntry } from "@/api/audit";
import type { Forecast } from "@/api/usage";
import type { Tone } from "@/components/ui/status";
import { addDays, dayName, span, type Times } from "@/lib/format";
import { list, provider } from "@/lib/words";
import type { LimitHistory, PlanModel, Settings } from "./api";

export { noLimit, runsOut };

const formats: Record<string, string> = { claude: "Claude compatible", gemini: "Gemini compatible", openai: "OpenAI compatible", "openai-responses": "OpenAI compatible" };
export const speaks = (a: Account) => formats[a.format] ?? provider(a.provider);

/** "Claude, Max 20x" or "Bought key, OpenAI compatible" */
export function kindOf(a: Account) {
  return a.kind === "bought_key" ? `Bought key, ${speaks(a)}` : [provider(a.provider), a.plan].filter(Boolean).join(", ");
}

export type Now = { tone: Tone; text: string; look: boolean };

export function nowOf(a: Account, forecasts: Forecast[] | undefined, times: Times, now: Date): Now {
  if (!a.enabled || a.state === "off") return { tone: "paused", text: "Turned off", look: false };
  const until = a.until ? ` until ${times.moment(a.until, now)}` : "";
  if (a.state === "needs_sign_in") return { tone: "out", text: "Signed out", look: true };
  if (a.state === "needs_verification") return { tone: "out", text: "Verify account", look: true };
  if (a.state === "plan_ended") return { tone: "out", text: "Plan ended", look: true };
  if (a.state === "error") return { tone: "out", text: "Does not work", look: true };
  if (a.state === "limit_reached") return { tone: "full", text: `Limit reached${until}`, look: true };
  if (a.state === "resting") return { tone: "soon", text: `Rests${until}`, look: false };
  const out = runsOut(a, forecasts, now);
  if (out) return { tone: "full", text: `Out in ${span((out.at - now.getTime()) / 1000)}`, look: true };
  return { tone: "ok", text: "Works", look: false };
}

/** Where a plan is paid, null for a provider whose page is not known */
export function billingOf(a: Pick<Account, "provider">) {
  if (a.provider === "claude") return { text: "Open billing at Claude", href: "https://claude.ai/settings/billing" };
  return a.provider === "codex" ? { text: "Open ChatGPT", href: "https://chatgpt.com/" } : null;
}

export function planEnded(a: Pick<Account, "provider" | "until">, times: Times, now: Date) {
  const why =
    a.provider === "claude"
      ? "Anthropic refuses this login: its Claude plan has ended or a payment is due."
      : a.provider === "codex"
        ? "The paid ChatGPT plan of this account has ended. It stays so until a model answers here again."
        : "The plan of this account has ended.";
  return `${why}${a.until ? ` It is tried again at ${times.moment(a.until, now)}.` : ""}`;
}

/** Signed out, then bad, then the least left. Without limits, then turned off, last */
export function inOrder(accounts: Account[], state: (a: Account) => Now) {
  const rank = (a: Account) => {
    const now = state(a);
    if (now.tone === "paused") return 1000;
    if (now.tone === "out") return -2;
    if (now.look) return -1;
    return leftOf(a, "week") ?? leftOf(a, "5h") ?? 900;
  };
  return accounts.map((a) => ({ a, rank: rank(a) })).sort((x, y) => x.rank - y.rank || x.a.name.localeCompare(y.a.name, "en", { numeric: true })).map((x) => x.a);
}

const canAnswer = (a: Account) => a.enabled && !["off", "needs_sign_in", "needs_verification", "plan_ended", "error"].includes(a.state);

export function wantsVerification(a: Pick<Account, "until">, times: Times, now: Date) {
  return `Google refuses this account until you confirm it there. Test it after that, and it works again at once.${a.until ? ` The gateway tries again at ${times.moment(a.until, now)}.` : ""}`;
}

export type After = { key: string; others: Account[] };

/** What each key has left when this account stops */
export function without(a: Account, all: Account[]): After[] {
  const names = a.used_by?.consumers ?? [];
  const rest = new Map<string, Account[]>(names.map((name) => [name, []]));
  for (const other of all) {
    if (other.id === a.id || !canAnswer(other)) continue;
    for (const name of other.used_by?.consumers ?? []) rest.get(name)?.push(other);
  }
  return names.map((key) => ({ key, others: rest.get(key)! }));
}

export function goesOn(others: Account[]) {
  if (!others.length) return "Stops, it has no other";
  return others.length === 1 ? `Goes on with ${others[0]!.name}` : `Goes on with ${others.length} others`;
}

const are = (names: string[], one: string, many: string) => `${list(names)} ${names.length === 1 ? one : many}`;

/** Which keys stop, for the boxes before a change: a title and a line */
export function whatStops(after: After[]) {
  const stops = after.filter((k) => !k.others.length).map((k) => k.key);
  const rest = after.length - stops.length;
  return {
    stops: stops.length > 0,
    title: stops.length ? are(stops, "stops working.", "stop working.") : "No key stops working.",
    rest: !after.length
      ? "No key uses it."
      : stops.length
        ? rest
          ? `${rest === 1 ? "1 other key goes" : `${rest} other keys go`} on with ${rest === 1 ? "its" : "their"} other accounts.`
          : `${stops.length === 1 ? "It has" : "They have"} no other account.`
        : "Every key that uses it has another account.",
  };
}

/** "client-demo stops then. nightly-report goes on with codex-work." */
export function thenWhat(after: After[], then: string) {
  const stops = after.filter((k) => !k.others.length).map((k) => k.key);
  const go = after.filter((k) => k.others.length);
  if (!after.length) return "No key uses it.";
  const on = go.length === 1 ? `${go[0]!.key} goes on with ${go[0]!.others.length === 1 ? go[0]!.others[0]!.name : `${go[0]!.others.length} others`}.` : go.length ? `${go.length} ${stops.length ? "other keys go" : "keys go"} on with other accounts.` : "";
  return [stops.length > 0 && `${are(stops, "stops", "stop")}${then}.`, on].filter(Boolean).join(" ");
}

export type Rank = "high" | "normal" | "low";
export const rankOf = (priority: number | null | undefined): Rank => (!priority ? "normal" : priority > 0 ? "high" : "low");
export const priorities: Record<Rank, number> = { high: 10, normal: 0, low: -10 };
export const rankName: Record<Rank, string> = { high: "High", normal: "Normal", low: "Low" };

/** Used up to that much, for each of 35 days. null for a day nothing was seen */
export function weekBars(history: LimitHistory | undefined, account: string, today: string, dayKey: (at: number) => string) {
  const rows = history?.limits.filter((l) => l.account === account && limitWindow(l.window)) ?? [];
  if (!rows.some((r) => r.points.length)) return null;
  const top = new Map<string, number>();
  for (const { points } of rows) {
    for (const [at, used] of points) {
      const day = dayKey(at * 1000);
      top.set(day, Math.max(top.get(day) ?? 0, used));
    }
  }
  return Array.from({ length: 35 }, (_, i) => {
    const day = addDays(today, i - 34);
    return { day, name: dayName(day), used: top.get(day) ?? null };
  });
}
const limitWindow = (window: string) => ["7d", "week", "weekly", "seven_day"].includes(window);

export type ModelRow = {
  id: string;
  title: string;
  /** what else it is called */
  names: string[];
  on: boolean;
  /** a pattern that leaves it out, which a switch can't undo */
  rule?: string;
};

const fits = (pattern: string, id: string) => {
  const [p, text] = [pattern.toLowerCase(), id.toLowerCase()];
  if (!p.includes("*")) return p === text;
  const parts = p.split("*");
  if (!text.startsWith(parts[0]!) || !text.endsWith(parts.at(-1)!)) return false;
  let at = parts[0]!.length;
  for (const part of parts.slice(1, -1)) {
    const found = text.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  return at <= text.length - parts.at(-1)!.length;
};

/** Models of a plan: those it has, and those left out by name */
export function planModels(models: PlanModel[], settings: Pick<Settings, "aliases" | "excluded_models"> | undefined): ModelRow[] {
  const aliases = settings?.aliases ?? [];
  const excluded = settings?.excluded_models ?? [];
  const aliasNames = new Set(aliases.map((a) => a.alias));
  const known = new Map(models.map((m) => [m.id, m.display_name || m.id]));
  const ids = [...known.keys()].filter((id) => !aliasNames.has(id));
  // an alias without fork takes the place of its model
  for (const { name } of aliases) if (!ids.includes(name)) ids.push(name);
  for (const name of excluded) if (!name.includes("*") && !ids.includes(name)) ids.push(name);
  return ids.map((id) => {
    const rule = excluded.find((p) => p.includes("*") && fits(p, id));
    const on = !rule && !excluded.some((p) => fits(p, id));
    return { id, title: known.get(id) ?? id, names: aliases.filter((a) => a.name === id).map((a) => a.alias), on, rule };
  });
}

export function boughtModels(a: Account): ModelRow[] {
  return (a.models ?? []).map((m) => ({ id: m.alias || m.name, title: m.name, names: m.alias && m.alias !== m.name ? [m.alias] : [], on: m.on }));
}

export function modelNote(m: ModelRow) {
  if (m.rule) return `Left out by the rule ${m.rule}`;
  if (!m.on) return "Left out, no key gets it from here";
  return m.names.length ? `Also called ${list(m.names)}` : "No other name";
}

/** Lines of the history about one account, in words */
export function historyOf(entries: AuditEntry[], a: Account) {
  // a bought key stands in the history as "provider/name", or "provider / name" for a change of its settings
  const bought = a.kind === "bought_key" ? [`${a.provider}/${a.name}`, `${a.provider} / ${a.name}`] : [];
  const names = new Set([a.id, a.file, a.name, a.email, ...bought].filter((n): n is string => !!n));
  const out: { time: string; text: string }[] = [];
  for (const e of entries) {
    if (e.result !== "ok" || !e.target?.split(", ").some((t) => names.has(t))) continue;
    // a change of a bought key is a change of the config, and says what changed after the name
    const rest = e.target.split(", ").slice(1).join(", ");
    const did = /config(\.yaml)?$/.test(e.route) && rest ? (inConfig[rest] ?? `changed it: ${rest}`) : verb(e);
    if (did) out.push({ time: e.time, text: `${e.person || "Admin key"} ${did}` });
  }
  return out;
}

const inConfig: Record<string, string> = { "switched on": "turned it on", "switched off": "turned it off", "key added": "added a key", "key replaced": "replaced a key", "key removed": "removed a key" };

function verb({ route, detail, method }: AuditEntry) {
  if (/consumers|pools/.test(route)) return "";
  if (/status$/.test(route)) return detail === "disabled" ? "turned it off" : detail === "enabled" ? "turned it on" : "switched it";
  if (/oauth|sign-in/.test(route)) return "signed in";
  if (/verify$|test$/.test(route)) return "";
  if (/cooldown|quota/.test(route)) return "let it try again";
  if (method === "DELETE" || /remove$/.test(route)) return "removed a key";
  if (/replace$/.test(route)) return "replaced a key";
  if (method === "POST" && /(credentials|providers)$/.test(route)) return "connected it";
  if (/credentials|bought-keys|providers|settings/.test(route)) return "changed its settings";
  return "";
}

/** 21% left, starts again at 18:40, or in 16h 03m when it is not today */
export function startsAgain(a: Account, window: "5h" | "week", times: Times, now: Date) {
  const at = limitOf(a, window)?.resets_at;
  if (!at || !(Date.parse(at) > now.getTime())) return "";
  return window === "5h" ? `Starts again at ${times.moment(at, now)}` : `Starts again ${times.until(at, now)}`;
}

/** Only an https address leaves this page */
export function safeLink(raw: string) {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.username ? url : null;
  } catch {
    return null;
  }
}

/** Why an account can't go into another group */
export const scopeWords: Record<string, string> = {
  account_in_use: "Keys name this account, and they can't use the other group. Take it away from them first.",
  group_by_pattern: "The config file puts this account into its group with a pattern, so it can only be changed there.",
  last_in_group: "It is the last account of its group, so it has to stay.",
  unknown_group: "This group is gone.",
  invalid_name: "A name has up to 80 characters, in one line.",
};

/** People show a key of a bought account when its address or way out changes: the key goes there. The admin key does not */
export const wantsKey = (plan: boolean, person: boolean, moves: boolean) => !plan && person && moves;

/** Why someone who is no owner can't move a bought account: there is no one key to show for all that goes along */
export const severalWords = "A new address or way out gets every key and header of this account, and it has several keys or headers of its own. So only an owner can change where it goes.";

/** Somebody who is no owner shows the one key of a bought account. With several keys there is none that stands for all */
export const moveLocked = (a: { kind: string; keys?: unknown[] }, noOwner: boolean) => a.kind === "bought_key" && noOwner && (a.keys?.length ?? 0) > 1;

/** Refusals of a new address or way out. key_needed and key_mismatch say which keys would do */
export function changeWords(e: unknown, plan: boolean): Record<string, string> {
  const marks = ((e as { data?: { fingerprints?: unknown } }).data?.fingerprints as string[] | undefined) ?? [];
  const which = marks.length > 1 ? ` One of the keys marked ${list(marks)} will do.` : marks.length ? ` It is the key marked ${marks[0]}.` : "";
  return {
    key_needed: `Paste a key of this account to change where it goes.${which}`,
    key_mismatch: `That is not a key of this account.${which}`,
    owner_only: plan ? "Only an owner can change the way out of this account: its sign-in goes through it." : severalWords,
  };
}
