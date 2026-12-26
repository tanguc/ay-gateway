import { type Account, leftOf } from "@/api/accounts";
import type { Key, KeyList, KeyRules } from "@/api/keys";
import type { Tone } from "@/components/ui/status";
import { percent, plural, type Times, tokens } from "@/lib/format";
import { app as appWord, keyEnd, labelOf, list, noName, plainNote, provider } from "@/lib/words";
import type { AuditEntry } from "@/api/audit";
import type { Pool, Program, Setup } from "./data";

const day = 24 * 3600_000;

/** An account a key can be given, with what the accounts page knows of it */
export type Choice = { id: string; name: string; kind: string; group: string; off: boolean; account?: Account };

export function choicesOf(keys: KeyList | undefined, accounts: Account[] = []): Choice[] {
  const of = new Map(accounts.flatMap((a) => a.account_ids.map((id) => [id, a] as const)));
  return (keys?.accounts ?? []).map((one) => {
    const account = of.get(one.id);
    const plain = account?.name || keys?.key_names?.[one.id] || one.label || one.id.replace(/\.json$/, "");
    const own = account && account.account_ids.length > 1 ? account.keys?.find((k) => k.id === one.id) : undefined;
    return {
      id: one.id,
      name: own ? `${plain} ${own.fingerprint.slice(0, 4)}` : plain,
      kind: account?.kind === "bought_key" || keys?.key_names?.[one.id] ? "Bought key" : provider(one.provider),
      group: one.scope,
      off: one.disabled || account?.enabled === false || own?.enabled === false,
      account: own && account ? { ...account, state: own.state } : account,
    };
  });
}

/** "97% of the week left", or why it can't be used */
export function howFull(c: Choice): { text: string; tone: "sec" | "low" | "bad" } {
  const state = c.account?.state;
  if (state === "needs_sign_in") return { text: "Signed out", tone: "bad" };
  if (c.off || state === "off") return { text: "Turned off", tone: "bad" };
  if (state === "error") return { text: "Does not work", tone: "bad" };
  if (state === "limit_reached") return { text: "Limit reached", tone: "low" };
  if (!c.account) return { text: "", tone: "sec" };
  const [week, five] = [leftOf(c.account, "week"), leftOf(c.account, "5h")];
  if (week !== null) return { text: `${percent(week)} of the week left`, tone: week < 10 ? "low" : "sec" };
  if (five !== null) return { text: `${percent(five)} of 5 hours left`, tone: five < 10 ? "low" : "sec" };
  return { text: "No limit known", tone: "sec" };
}

export const works = (c: Choice) => !c.off && !["needs_sign_in", "off", "error"].includes(c.account?.state ?? "active");

/** Why an account can't come on top of the picked ones, "" when it can */
export function notWith(c: Choice, picked: Choice[], main: string): string {
  if (!c.group) return "Several groups name this account, so no key can use it.";
  const other = picked.find((p) => p.group !== main && p.group !== c.group);
  return c.group !== main && other ? `Not together with ${other.name}: ${c.group} and ${other.group} stay apart.` : "";
}

export type Row = {
  /** as in the address, and as the usage calls it */
  id: string;
  name: string;
  /** the fingerprint: what requests name the key by */
  code: string;
  /** what a person sees of it: its last characters */
  shown: string;
  kind: "named" | "open" | "group";
  /** neither a name nor a note that stands for one */
  nameless?: boolean;
  /** the gateway's own key, local tools use it */
  own: boolean;
  /** position of a key without a name */
  index?: number;
  key?: Key;
  group: string;
  accounts: Choice[];
  /** the gateway did not say which accounts: this reader sees none, and gets how many a key has */
  blind: boolean;
  lastUsed?: string;
  sees?: "own" | "all";
  programs: Program[];
  /** Ask AI answers with it, so only owners and the admin key change it */
  askAi?: boolean;
};

/** What the dialog for its name needs of a key without one */
export const nameless = (row: Row) => ({ fingerprint: row.code, index: row.index, last4: row.shown.startsWith("…") ? row.shown.slice(1) : undefined, note: row.nameless ? undefined : row.name });

/** named is false for someone who does not see accounts, see useNamesAccounts */
export function rowsOf(keys: KeyList, accounts?: Account[], programs: Program[] = [], named = true): Row[] {
  const choices = choicesOf(keys, accounts);
  const byId = new Map(choices.map((c) => [c.id, c]));
  const seen = new Map<string, Program[]>();
  for (const p of programs) seen.set(p.consumer, [...(seen.get(p.consumer) ?? []), p]);
  const first = (k: Key) => k.key_list.find((one) => one.present && !one.ends_at) ?? k.key_list[0];
  return [
    ...keys.consumers.map((k): Row => ({
      id: k.name,
      name: k.name,
      code: first(k)?.fingerprint ?? "",
      shown: keyEnd(first(k)),
      kind: "named",
      own: !!keys.gateway_key && k.key_list.some((one) => one.fingerprint === keys.gateway_key),
      key: k,
      group: k.scope,
      accounts: k.accounts.map((a) => byId.get(a.id) ?? { id: a.id, name: a.label || a.id.replace(/\.json$/, ""), kind: a.id ? provider(a.provider) : "", group: k.scope, off: a.disabled }),
      blind: !named || k.accounts.some((a) => !a.id),
      lastUsed: k.last_used_at,
      sees: k.usage_access,
      programs: seen.get(k.name) ?? [],
      askAi: k.ask_ai,
    })),
    ...keys.unnamed_list.map((k): Row => {
      const id = k.usage_name || `unnamed:${k.fingerprint}`;
      const group = k.scope || keys.default_scope || "main";
      const own = !!k.first || k.fingerprint === keys.gateway_key;
      return { id, name: labelOf(k), nameless: labelOf(k) === noName, code: k.fingerprint, shown: keyEnd(k), kind: "open", own, index: k.index, group, accounts: choices.filter((c) => c.group === group), blind: !named, lastUsed: k.last_used_at, sees: k.usage_access, programs: seen.get(id) ?? [], askAi: k.ask_ai };
    }),
    ...(keys.scope_list ?? []).map((k): Row => ({
      id: `group:${k.fingerprint}`,
      name: labelOf(k),
      nameless: labelOf(k) === noName,
      code: k.fingerprint,
      shown: keyEnd(k),
      kind: "group",
      index: k.index,
      own: k.fingerprint === keys.gateway_key,
      group: k.scope,
      accounts: choices.filter((c) => c.group === k.scope),
      blind: !named,
      programs: [],
      askAi: k.ask_ai,
    })),
  ];
}

/** What is left of its token limits, the smaller one */
export function limitLeft(key: Key | undefined): { left: number; per: "today" | "this month" } | null {
  const { tokens_per_day, tokens_per_month } = key?.rules ?? {};
  const of = (most: number | null | undefined, used: number) => (most ? Math.max(0, (1 - used / most) * 100) : null);
  const [d, m] = [of(tokens_per_day, key?.use?.day.tokens ?? 0), of(tokens_per_month, key?.use?.month.tokens ?? 0)];
  if (m !== null && (d === null || m < d)) return { left: m, per: "this month" };
  return d === null ? null : { left: d, per: "today" };
}

export type State = { tone: Tone; text: string; look: boolean };

export function stateOf(row: Row, now: Date): State {
  const { key } = row;
  const look = (tone: Tone, text: string): State => ({ tone, text, look: true });
  if (row.kind === "open" && !row.own) return look("look", `Reaches all of ${row.group}`);
  if (key?.state === "paused") return { tone: "paused", text: "Paused", look: false };
  if (key?.state === "expired") return look("out", "Expired");
  if (key?.state === "no_key") return look("out", "Has no key");
  if (key?.state === "no_pool") return look("out", "Its pool is gone");
  const left = limitLeft(key);
  if (left && left.left <= 0) return look("full", "Limit reached");
  // a key without a name reaches its group, and what is in it is not known here
  if (!(row.blind && row.kind !== "named") && !row.accounts.some(works)) return look("out", "No working account");
  const ends = endsIn(key, now);
  if (ends !== null && ends < 7 * day) return look("soon", ends < day ? "Expires today" : `Expires in ${plural(Math.ceil(ends / day), "day")}`);
  if (left && left.left < 25) return look("low", `${percent(left.left)} left ${left.per}`);
  return { tone: "ok", text: "Works", look: false };
}

export function endsIn(key: Key | undefined, now: Date): number | null {
  const at = key?.rules?.expires_at ? Date.parse(key.rules.expires_at) : Number.NaN;
  return Number.isNaN(at) ? null : at - now.getTime();
}

export const noteOf = (key: Key | undefined) => plainNote(key?.note);

const libraries = ["sdk", "script", "automation"];

/** The program a key is mostly used by. One with a name goes before one without */
export function mainProgram(programs: Program[]): Program | undefined {
  const rank = (p: Program) => (p.app === "(not recorded)" ? 2 : p.app_kind === "unknown" ? 1 : 0);
  return [...programs].sort((a, b) => rank(a) - rank(b) || b.requests - a.requests)[0];
}

/**
 * What the list calls the app. A coding agent or a chat app has a name of its
 * own. For an SDK or a script the note says what it is, and the program stands below.
 */
export function appOf(row: Row, maySee = true): { name: string; below: string; known: boolean } {
  const note = noteOf(row.key) || (row.nameless === false ? row.name : "");
  if (row.own) return { name: "ay", below: "The gateway", known: true };
  // without the right to see usage nobody says which programs it are
  if (!maySee) return { name: note || "No note", below: "", known: !!note };
  const p = mainProgram(row.programs);
  const nameless = !p || p.app === "(not recorded)" || p.app_kind === "unknown";
  if (nameless) {
    const below = row.lastUsed ? (note && p && p.app !== "(not recorded)" ? appWord(p.app) : "App not recognised") : "Never used";
    return note ? { name: note, below, known: true } : { name: "Not known", below: row.lastUsed ? "No note" : "Never used", known: false };
  }
  const word = appWord(p.app);
  if (libraries.includes(p.app_kind) && note) {
    // "Shop bot, Alex": what it is, then whose it is
    const [what = "", ...whose] = note.split(",").map((one) => one.trim());
    return { name: what || note, below: [word, ...whose.filter(Boolean)].join(", "), known: true };
  }
  // the note of a new key starts with the app that was picked
  const rest = note.toLowerCase().startsWith(word.toLowerCase()) ? note.slice(word.length).replace(/^[\s,]+/, "") : note;
  return { name: word, below: rest || "No note", known: true };
}

export function letters(name: string, known: boolean) {
  if (!known) return "?";
  const words = name.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
  return words.map((w) => [...w][0]).join("").slice(0, 2).toUpperCase() || "?";
}

const sizes: Record<string, number> = { "": 1, k: 1e3, thousand: 1e3, m: 1e6, mio: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9 };

/** "20M", "20 million", "20,000,000" or "1.5M". null for nothing, NaN for what is no number */
export function readAmount(text: string): number | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  const hit = /^(\d[\d.,\s_']*?)\s*([a-z]*)$/.exec(t);
  const size = hit && Object.hasOwn(sizes, hit[2]!) ? sizes[hit[2]!]! : Number.NaN;
  let digits = (hit?.[1] ?? "").trim();
  if (/^\d{1,3}([.,\s_'])\d{3}(\1\d{3})*$/.test(digits) && (size === 1 || !/^\d+\.\d+$/.test(digits))) digits = digits.replace(/\D/g, "");
  else digits = digits.replace(",", ".");
  const n = Math.round(Number(digits || "x") * size);
  return n >= 1 && n <= 1e15 ? n : Number.NaN;
}

/** What to put back into the field: 20M, 2.5M, 1234567 */
export function writeAmount(n: number | null | undefined) {
  if (!n) return "";
  for (const [name, size] of [["B", 1e9], ["M", 1e6], ["k", 1e3]] as const) {
    if (n >= size && (n / size) * 100 === Math.round((n / size) * 100)) return `${n / size}${name}`;
  }
  return String(n);
}

/** "Shop bot, Alex" as the name of a key: shop-bot-alex */
export const nameFrom = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9_]+/g, "-").replace(/^[-_]+/, "").slice(0, 63).replace(/-+$/, "");

export const badName = (name: string) => !/^[a-z0-9][a-z0-9_-]{0,62}$/.test(name);

/** Only what differs, so a change of somebody else at the same time stays */
export function rulesDiff(old: KeyRules | null | undefined, next: KeyRules): KeyRules {
  const same = (a: unknown, b: unknown) => JSON.stringify(Array.isArray(a) ? [...a].sort() : (a ?? null)) === JSON.stringify(Array.isArray(b) ? [...b].sort() : (b ?? null));
  return Object.fromEntries(Object.entries(next).filter(([k, v]) => !same(old?.[k as keyof KeyRules], v)));
}

export const inDays = (days: number, now = Date.now()) => new Date(now + days * day).toISOString().replace(/\.\d+Z$/, "Z");

/** What goes to a coding agent. Without `secret` it says where the key is */
export function setupPrompt(app: string, { addresses: at }: Setup, secret?: string) {
  return [
    `Connect ${app} to our AI gateway.`,
    "",
    `Address for the Claude format: ${at.claude}`,
    `Address for the OpenAI format: ${at.openai}`,
    `Address for the Gemini format: ${at.gemini}`,
    secret ? `Key: ${secret}` : "Key: it is in the environment variable AY_KEY. If it is missing, ask me to set it. Don't ask me to paste it into this chat.",
    "",
    "Do this:",
    "1. Find where this project calls an AI service.",
    `2. Use the address above that fits, and read the key from AY_KEY.${secret ? " Save the key in a file that git ignores." : ""}`,
    `3. Get the list of models from ${at.openai}/models. Use only names from that list.`,
    "4. Send one short test request and show me the answer.",
    "5. Tell me which files you changed.",
    "",
    "Never print the key, and never put it in git.",
    "If the gateway refuses a request, show me its message. It says why.",
  ].join("\n");
}

export function byHand(app: string, { addresses: at }: Setup, secret: string): { text: string; lines: string } {
  if (app === "Claude Code") return { text: "Put these two lines in the terminal where you start Claude Code.", lines: `export ANTHROPIC_BASE_URL=${at.claude}\nexport ANTHROPIC_AUTH_TOKEN=${secret}` };
  if (app === "Codex") return { text: "Put these two lines in the terminal where you start Codex.", lines: `export OPENAI_BASE_URL=${at.openai}\nexport OPENAI_API_KEY=${secret}` };
  return { text: "Most apps ask for these two. Apps in the Claude format use the address without /v1.", lines: `Address ${at.openai}\nKey ${secret}` };
}

/** What a key can use, for someone who reads no names of accounts */
export const blindText = (row: Pick<Row, "kind" | "group" | "accounts">) => (row.kind === "named" ? plural(row.accounts.length, "account") : `All of ${row.group}`);
export const blindNote = "Their names are for people who see accounts.";

export const poolText = (pool: Pool, choices: Choice[]) => {
  // without the right to see accounts the gateway says how many, not which
  if (pool.accounts.some((a) => !a.id)) return plural(pool.accounts.length, "account");
  const names = pool.accounts.map((a) => choices.find((c) => c.id === a.id)?.name ?? a.id.replace(/\.json$/, ""));
  return pool.order === "fill-first" ? names.join(", then ") || "No account" : list(names, 6) || "No account";
};

/** A line of the history: "Alex paused it" */
export function auditWords(e: AuditEntry, times: Times): string {
  const who = (e.person || "The admin key") + (e.with_ai ? ", with AI," : "");
  const route = `${e.method} ${e.route.replace(/^.*\/management/, "")}`;
  const detail = e.detail ?? "";
  const said: Record<string, string> = {
    "POST /consumers": "made the key",
    "PUT /consumers/:name/accounts": "changed its accounts",
    "PUT /consumers/:name/pool": detail.startsWith("pool=") ? `gave it the pool ${detail.slice(5)}` : "gave it a pool",
    "POST /consumers/:name/undo": "undid the change of its accounts",
    "POST /consumers/:name/key": "renewed the key",
    "DELETE /consumers/:name/overlap": "ended the old key",
    "PUT /consumers/:name/note": "changed its note",
    "PUT /consumers/:name/usage-access": detail === "usage=all" ? "let it see all usage" : "let it see only its own usage",
    "PUT /unnamed-keys/:fingerprint/note": "changed what it is called",
    "POST /unnamed-keys/:fingerprint/consumer": "gave the key its name",
    "PATCH /consumers/:name/rules": list(detail.split(" ").flatMap((one) => ruleWords(one, times)), 9) || "changed its limits",
  };
  return `${who} ${Object.hasOwn(said, route) ? said[route] : "changed the key"}`;
}

function ruleWords(one: string, times: Times): string[] {
  const [name, value = ""] = one.split("=");
  const none = value === "none";
  switch (name) {
    case "paused":
      return [value === "true" ? "paused it" : "started it again"];
    case "expires_at":
      return [none ? "took its end date away" : `set it to expire on ${times.longDate(value)}`];
    case "models":
      return [value === "all" ? "allowed all models" : `limited it to ${plural(Number(value), "model")}`];
    case "tokens_per_day":
      return [none ? "took the daily limit away" : `set ${tokens(Number(value))} tokens a day`];
    case "tokens_per_month":
      return [none ? "took the monthly limit away" : `set ${tokens(Number(value))} tokens a month`];
    case "requests_per_minute":
      return [none ? "took the limit per minute away" : `set ${plural(Number(value), "request")} a minute`];
  }
  return [];
}

/** One sentence on what is wrong with a key and what to do, "" when nothing is */
export function warningOf(row: Row, state: State, times: Times, refused?: number): string {
  const { key } = row;
  if (row.own) return "This is the gateway's own key. Programs next to the gateway use it, so you can't pause or revoke it here. You can renew it.";
  if (row.kind === "open") return `It reaches everything in ${row.group}, and nothing limits it. Choose the accounts it needs, or revoke it.`;
  if (row.kind === "group") return `The config file gives this key everything in ${row.group}. Change that there.`;
  if (key?.state === "paused") return "It is paused. Every request is refused until you start it again.";
  if (key?.state === "expired") return `It expired on ${times.longDate(key.rules?.expires_at)}. Every request is refused. Renew it, or set a later end date.`;
  if (key?.state === "no_key") return "Its key is not in the gateway any more. Renew it to get a new one.";
  if (key?.state === "no_pool") return "The pool it uses is gone. Every request is refused until you change its access.";
  if (state.tone === "full") {
    const limit = limitLeft(key);
    const no = refused ? ` ${plural(refused, "request was", "requests were")} refused today.` : "";
    return limit?.per === "today" ? `It used its ${tokens(key?.rules?.tokens_per_day)} tokens for today.${no} It starts again at 00:00.` : `It used its ${tokens(key?.rules?.tokens_per_month)} tokens for this month.${no} It starts again on the 1st.`;
  }
  if (state.tone === "out") {
    const only = row.accounts.length === 1 && row.accounts[0]!;
    if (!row.accounts.length) return "It has no account. Every request is refused.";
    return only ? `Its only account${only.name && `, ${only.name},`} ${howFull(only).text === "Signed out" ? "is signed out" : howFull(only).text === "Turned off" ? "is turned off" : "does not work"}. Every request is refused.` : "None of its accounts works. Every request is refused.";
  }
  if (state.tone === "soon") return `It expires on ${times.longDate(key?.rules?.expires_at)}. Renew it before then, and the old key can keep working while you change it.`;
  if (state.tone === "low") {
    const limit = limitLeft(key)!;
    return `${percent(limit.left)} of its tokens for ${limit.per} are left. It starts again ${limit.per === "today" ? "at 00:00" : "on the 1st"}.`;
  }
  return "";
}
