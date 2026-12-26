import { list } from "@/lib/words";

// GET /settings, /config-versions and /ask/settings

export type Value = string | number | boolean;
export type Setting = { path: string; kind: "bool" | "int" | "choice" | "span"; min: number; max: number; choices?: string[]; value: Value };
export type Plugin = {
  id: string;
  registered: boolean;
  enabled: boolean;
  effective_enabled: boolean;
  metadata?: { version?: string } | null;
  /** why it can't be switched off here: "limits" keeps keys to their accounts, "required" the gateway doesn't start without */
  locked?: string;
};
export type Settings = {
  settings: Setting[];
  plugins_enabled: boolean;
  plugins: Plugin[];
  /** what only the config file changes */
  fixed: Partial<{
    "management.admin-page": string;
    "management.confirm-changes": string;
    "server.host": string;
    "server.port": number;
    "observability.logs.request-log": boolean;
  }>;
};

export type Change = { front: string; person?: string; person_id?: string; with_ai?: boolean; method: string; route: string; target?: string };
export type Version = { id: string; time: string; current: boolean; /** missing when the role may not read the history */ changed_by?: Change | null; replaced_by?: Change | null; replaced_at?: string | null };
export type Versions = { versions: Version[]; kept: number };
/** before is the value in use, after the one going back brings. Only switches, numbers and choices have them */
export type Difference = { path: string; change: "added" | "removed" | "changed"; count?: number; before?: string; after?: string };
export type Preview = {
  id: string;
  changes: Difference[];
  not_shown?: number;
  widens: string[];
  refused: { code: string; message: string } | null;
  /** settings that say where provider keys and requests go, and accounts Ask AI answers through. With one of them the version is for owners */
  owner_only?: string[];
  /** what names an account that gets its earlier id back, and goes along with it */
  follows?: Follows[];
  etag: string;
};
export type Follows = { account: string; consumers: string[]; pools: string[]; templates: string[] };

/** "client keys team-app and bot, pool work" */
export const followText = (list: Follows[]) => {
  const all = (pick: (one: Follows) => string[]) => [...new Set(list.flatMap(pick))].sort();
  const named = (names: string[], one: string, many: string) => (names.length ? `${names.length === 1 ? one : many} ${names.join(", ")}` : "");
  return [named(all((one) => one.consumers), "client key", "client keys"), named(all((one) => one.pools), "pool", "pools"), named(all((one) => one.templates), "key template", "key templates")]
    .filter(Boolean)
    .join("; ");
};

export type AskSettings = { consumer: string; model: string; per_day: number; state: "ready" | "off" | "no_key"; consumers: string[] };

export const valueOf = (settings: Setting[], path: string) => settings.find((one) => one.path === path)?.value;

// Names for what a version changes. The longest path that fits wins
const names: Record<string, string> = {
  "models": "The list of models",
  "routing": "Routing",
  "routing.strategy": "How accounts take turns",
  "routing.session-affinity": "Staying on one account",
  "routing.session-affinity-ttl": "How long a chat stays on one account",
  "routing.session-affinity-subagents": "Helpers stay on the account of their chat",
  "routing.session-affinity-rebind-on": "When a chat moves to another account",
  "routing.force-model-prefix": "Accounts with a prefix",
  "routing.retry": "Trying again",
  "routing.cooldown": "How long an account rests",
  "requests": "Requests",
  "requests.proxy-url": "The way out to the internet",
  "requests.payload": "Rules that rewrite requests",
  "client": "Programs that connect",
  "upstream": "Bought keys and providers",
  "upstream.openai-compatibility": "Bought keys",
  "oauth": "Accounts",
  "oauth.model-alias": "Other names of models",
  "oauth.excluded-models": "Models that are left out",
  "oauth.settings": "Settings of accounts",
  "oauth.providers": "Settings of accounts",
  "multimedia": "Images and video",
  "observability": "Logs and usage",
  "observability.logs": "The log",
  "observability.logs.debug": "More detail in the log",
  "observability.logs.logging-to-file": "The log in a file",
  "observability.logs.logs-max-total-size-mb": "The size of the log",
  "observability.logs.error-request-logs": "Keeping failed requests",
  "observability.logs.error-logs-max-files": "How many failed requests are kept",
  "observability.usage": "Usage",
  "plugins": "Plugins",
  "server": "The gateway",
  "server.discovery": "Being found on the local network",
  "management": "The back office",
};

export function pathName(path: string) {
  const plugin = /^plugins\.configs\.([^.[]+)/.exec(path)?.[1];
  if (plugin) return `The plugin ${plugin}`;
  const parts = path.replace(/\[\d*\]/g, "").split(".");
  for (let n = parts.length; n > 0; n--) {
    const name = parts.slice(0, n).join(".");
    if (Object.hasOwn(names, name)) return names[name]!;
  }
  return path;
}

const plain = (value: string) => ({ true: "on", false: "off" })[value] ?? value;

/** The gateway says that a setting differs. What it was comes only for switches, numbers and choices: anything else could hold a secret */
export function changeText({ path, change, count, before, after }: Difference) {
  const n = count ?? 1;
  if (path.endsWith("[]")) return change === "added" ? `${n} ${n === 1 ? "entry comes" : "entries come"} back` : `${n} ${n === 1 ? "entry goes" : "entries go"} away`;
  const now = before === undefined ? "" : ` It is ${plain(before)} now.`;
  if (after !== undefined) return `${change === "added" ? "Comes back as" : "Goes back to"} ${plain(after)}.${now}`;
  if (now) return `${change === "removed" ? "Goes away." : "Goes back to what it was."}${now}`;
  return { added: "Comes back", removed: "Goes away", changed: "Goes back to what it was" }[change] ?? "Changes";
}

const plugins: Record<string, string> = {
  "account-scope": "Keeps keys to their accounts",
  archive: "Keeps a copy of chats on your own disk",
  logbook: "Adds up usage by the hour and the day",
  bulkhead: "Holds back requests before an account is overloaded",
};
export function pluginText({ id, metadata, locked, enabled, effective_enabled }: Plugin, on: boolean) {
  const what = Object.hasOwn(plugins, id) ? plugins[id]! : metadata?.version ? `Version ${metadata.version}` : "";
  const more = locked === "required" ? "The gateway does not start without it" : enabled && on && !effective_enabled ? "It is on, but does not run. The log says why" : "";
  return [what, more].filter(Boolean).join(". ");
}

export type Option = { value: string; label: string };

/** The sizes to pick from, and the one in use when it is another */
export function sizes(now: number, some: number[], label: (n: number) => string): Option[] {
  const all = [...new Set([...some, now])].sort((a, b) => (a || Infinity) - (b || Infinity));
  return all.map((n) => ({ value: String(n), label: label(n) }));
}

/** "bot uses the pool work", below the choice of a key */
export function payerText(name: string, key: { pool?: string; accounts: string[] } | undefined) {
  if (key?.pool) return `${name} uses the pool ${key.pool}`;
  return key?.accounts.length ? `${name} uses ${list(key.accounts)}` : "";
}

/** Is the text of answered requests kept somewhere? */
export function answeredText({ fixed, plugins, plugins_enabled }: Pick<Settings, "fixed" | "plugins" | "plugins_enabled">) {
  if (fixed["observability.logs.request-log"]) return "Kept with their text, because request-log is on in the config file";
  if (plugins_enabled && plugins.some((one) => one.id === "archive" && one.enabled)) return "Counted. The plugin archive keeps their text";
  return "Only counted. Their text is never kept";
}
