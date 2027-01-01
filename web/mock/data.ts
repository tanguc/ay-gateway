import { ago, ahead, perBrowser } from "./lib";

// Made-up names and numbers, those of the design

const h = 60;
const d = 24 * h;

type Plan = { id: string; name: string; provider: string; email: string; since: number; scope?: string; note?: string; plan?: string; five?: number; week?: number; fiveIn?: number; weekIn?: number; seen?: number; state?: string };

const plans: Plan[] = [
  { id: "claude-personal.json", name: "claude-personal", provider: "claude", email: "alex@acme.test", since: 116, plan: "Pro", five: 100, week: 97, fiveIn: 4 * h, weekIn: 5 * d + 9 * h, seen: 95 },
  { id: "codex-work.json", name: "codex-work", provider: "codex", email: "work@acme.test", since: 81, plan: "Pro", five: 94, week: 88, fiveIn: 3 * h, weekIn: 4 * d + 2 * h },
  { id: "codex-personal.json", name: "codex-personal", provider: "codex", email: "alex@acme.test", since: 35, plan: "Plus", five: 46, week: 31, fiveIn: 2 * h, weekIn: 1 * d + 6 * h, seen: 3 },
  { id: "copilot-work.json", name: "copilot-work", provider: "copilot", email: "acme-work", since: 34, plan: "Business", state: "needs_sign_in" },
  { id: "claude-work.json", name: "claude-work", provider: "claude", email: "work@acme.test", since: 52, scope: "work", note: "My own machines", plan: "Max 20x", five: 72, week: 64, fiveIn: 2 * h, weekIn: 2 * d + 12 * h },
  { id: "claude-client.json", name: "claude-client", provider: "claude", email: "client@acme.test", since: 88, scope: "client", note: "Only for work billed to the client", plan: "Max 20x", five: 21, week: 5, fiveIn: 1 * h, weekIn: 16 * h + 3 },
];

export const main = "main";
/** the group of the access rules an account is in */
export const scopeOf = (id: string) => plans.find((p) => p.id === id)?.scope ?? main;
export const scopes = [main, "work", "client"];

const limit = (window: string, left: number | undefined, minutes = 0, seen = 0) => (left === undefined ? [] : [{ window, used_percent: 100 - left, resets_at: ahead(minutes), seen_at: ago(seen) }]);

export type MockKey = {
  name: string;
  code: string;
  app: string;
  accounts: string[];
  /** as the gateway does, when missing */
  order?: string;
  shares?: number[];
  /** the key it follows */
  same?: string;
  tokens: number;
  requests: number;
  failed: number;
  refused: number;
  cost: number;
  last?: number;
  state?: string;
  rules?: Record<string, unknown>;
  created: number;
};

export const bought = "openai-compatibility:acme-ai:0123456789ab";
/** the second key of acme-ai, used when the first can't answer */
export const second = "openai-compatibility:acme-ai:89ab01234567";
const lab = "claude:apikey:00aa11bb22cc";

// tokens in millions, today
export const keys: MockKey[] = [
  { name: "laptop", code: "3f9a", app: "claude-code", order: "fill-first", accounts: ["claude-work.json", "codex-work.json"], tokens: 6.2, requests: 640, failed: 1, refused: 0, cost: 15.1, last: 0, created: 52 },
  { name: "acme-ci", code: "c14e", app: "claude-code", accounts: ["claude-work.json"], tokens: 4.9, requests: 520, failed: 0, refused: 0, cost: 11.2, last: 2, created: 46, rules: { models: ["claude-sonnet-5-6"], tokens_per_day: 20_000_000 } },
  { name: "nightly-report", code: "0d52", app: "openai-python", order: "fill-first", accounts: ["claude-client.json", "codex-work.json"], tokens: 2.1, requests: 180, failed: 3, refused: 0, cost: 6.42, last: 840, created: 88, rules: { expires_at: ahead(3 * d) } },
  { name: "family-app", code: "77b0", app: "openai-node", order: "in-turn", accounts: ["claude-personal.json", "codex-personal.json"], tokens: 1.7, requests: 210, failed: 0, refused: 0, cost: 1.9, last: 8, created: 35, rules: { tokens_per_day: 2_000_000 } },
  { name: "bot", code: "e8c3", app: "openai-node", accounts: [bought], tokens: 1.1, requests: 260, failed: 2, refused: 0, cost: 0, last: 1, created: 23 },
  { name: "phone", code: "9a21", app: "acme-chat", accounts: ["claude-personal.json", "codex-work.json"], tokens: 0.9, requests: 96, failed: 0, refused: 0, cost: 1.35, last: 31, created: 52 },
  { name: "docs-search", code: "51aa", app: "openai-python", order: "by-share", shares: [50, 30, 20], accounts: ["codex-work.json", bought, "claude-personal.json"], tokens: 0.8, requests: 110, failed: 0, refused: 0, cost: 1.55, last: 5, created: 13 },
  { name: "client-demo", code: "2c7d", app: "opencode", accounts: ["claude-client.json"], tokens: 0.3, requests: 34, failed: 6, refused: 41, cost: 2.9, last: 3, created: 21, rules: { tokens_per_month: 5_000_000 } },
  { name: "photo-tagger", code: "84e9", app: "script", accounts: ["copilot-work.json"], tokens: 0, requests: 0, failed: 0, refused: 18, cost: 0, last: 120, created: 34 },
  { name: "old-laptop", code: "b6f2", app: "codex", same: "laptop", order: "fill-first", accounts: ["claude-work.json", "codex-work.json"], tokens: 0, requests: 0, failed: 0, refused: 0, cost: 0, last: 12 * d, created: 116, state: "paused", rules: { paused: true } },
];

export const usersOf = (id: string) => ({
  consumers: keys.filter((k) => k.accounts.includes(id)).map((k) => k.name),
});

/** what a key is for and what was seen with it */
export const notes: Record<string, [note: string, kind: string, version: string]> = {
  laptop: ["Alex", "coding_agent", "2.1.340"],
  "acme-ci": ["Build jobs of acme/shop", "coding_agent", "2.1.338"],
  "nightly-report": ["Report script", "sdk", "2.8.0"],
  "family-app": ["Family app, Sam", "sdk", "6.10.0"],
  bot: ["Shop bot", "sdk", "6.10.0"],
  phone: ["Alex", "chat_app", ""],
  "docs-search": ["Docs search, Robin", "sdk", "2.8.0"],
  "client-demo": ["Robin", "coding_agent", "1.4.2"],
  "photo-tagger": ["Photo tagger, Sam", "script", ""],
  "old-laptop": ["Alex", "coding_agent", "0.80.0"],
};

export const unnamed = ["unnamed:86f4aa10", "unnamed:1f4e77d0"];

/** with ?mock=nameless a busy key has no name */
export const nameless = "unnamed:5c0e9b21";

/** the models of acme-ai at the start */
const boughtModels = [
  { name: "acme-chat", alias: "acme-chat", on: true },
  { name: "acme-embed", alias: "acme-embed", on: true },
  { name: "acme-old", alias: "acme-old", on: false },
];
/** the rank of acme-ai among the accounts at the start */
const boughtRank = { priority: -10, weight: 1 };

const claude = ["claude-personal.json", "claude-work.json", "claude-client.json"];
const codex = ["codex-work.json", "codex-personal.json"];

/** every model with the accounts that have it */
export const catalog = [
  { id: "claude-opus-5-6", name: "Opus 5.6", on: claude },
  { id: "claude-sonnet-5-6", name: "Sonnet 5.6", on: ["claude-personal.json", "copilot-work.json", "claude-work.json", "claude-client.json"] },
  { id: "claude-haiku-5-5", name: "Haiku 5.5", on: claude },
  { id: "gpt-6-luna", name: "GPT-6 Luna", on: [...codex, "copilot-work.json"] },
  { id: "gpt-6-luna-mini", name: "GPT-6 Luna mini", on: codex },
  { id: "acme-chat", name: "acme-chat", on: [bought, second] },
  { id: "acme-embed", name: "acme-embed", on: [bought, second] },
  // switched off on the key: every account leaves it out
  { id: "acme-old", name: "acme-old", on: [bought, second] },
];

export type AccountSettings = { priority: number | null; weight: number | null; note: string; prefix: string; proxy: string; excluded_models: string[]; odd_aliases: boolean; aliases: { name: string; alias: string; fork: boolean }[] };
const alias = (name: string, other: string) => ({ name, alias: other, fork: true });
const ranked: Record<string, Partial<AccountSettings>> = {
  "claude-work.json": { priority: 10, weight: 2 },
  "codex-work.json": { weight: 2, excluded_models: ["gpt-6-old", "gpt-5*"] },
  "claude-client.json": { proxy: "http://proxy.acme.test:8080", excluded_models: ["claude-haiku-*"] },
};

/** what a login file holds next to the login, at the start */
const settings = new Map<string, AccountSettings>(
  plans.map((p) => [
    p.id,
    {
      priority: null,
      weight: null,
      note: p.note ?? "",
      prefix: "",
      proxy: "",
      excluded_models: [],
      odd_aliases: false,
      aliases: [
        ...(claude.includes(p.id) ? [alias("claude-opus-5-6", "smart"), alias("claude-sonnet-5-6", "default"), alias("claude-haiku-5-5", "fast")] : []),
        ...(codex.includes(p.id) ? [alias("gpt-6-luna-mini", "small")] : []),
      ],
      ...ranked[p.id],
    },
  ]),
);

/** what the gateway runs on at the start */
const rules: Record<string, unknown> = {
  "routing.strategy": "round-robin",
  "routing.session-affinity": true,
  "routing.session-affinity-ttl": "1h",
  "routing.session-affinity-rebind-on": "any",
  "routing.session-affinity-subagents": true,
  "routing.retry.request-retry": 3,
  "routing.retry.max-retry-credentials": 4,
  "routing.retry.max-retry-interval": 30,
  "observability.logs.logging-to-file": true,
  "observability.logs.logs-max-total-size-mb": 50,
  "observability.logs.error-request-logs": true,
  "observability.logs.error-logs-max-files": 50,
  "observability.logs.debug": false,
  "observability.usage.fetch-usage-prices": true,
};

const start = { settings, boughtModels, boughtRank, rules, ask: { consumer: "docs-search", model: "claude-sonnet-5-6", per_day: 100 } };
export type Changed = typeof start;

/**
 * What the pages change: the settings of accounts, the models and rank of acme-ai,
 * the settings of the gateway (Settings and Routing) and those of Ask AI.
 * `changed(flags)` reads what this browser has, `changed(flags, true)` before a write
 */
export const changed = perBrowser<Changed>("set", () => structuredClone(start));

const nobody = { consumers: [] };

/** Plans and bought keys, as every page gets them */
/** `now` is what the browser changed. Without it: as at the start */
export function accountList(now: Changed = start) {
  const key = (n: number, fingerprint: string, id: string) => ({ key: n, fingerprint, id, rank: n + 1, enabled: true, state: "active", until: null, used_by: usersOf(id) });
  return [
    ...plans.map((p) => {
      const own = now.settings.get(p.id)!;
      return {
        id: p.id,
        kind: "plan",
        provider: p.provider,
        format: p.provider === "claude" ? "claude" : "openai",
        name: p.name,
        plan: p.plan,
        note: own.note,
        file: p.id,
        auth_index: `ix-${p.id}`,
        email: p.email,
        can_sign_in: true,
        scope: p.scope ?? main,
        since: ago(p.since * d),
        enabled: true,
        state: p.state ?? "active",
        until: null,
        billing: "plan",
        limits: [...limit("5h", p.five, p.fiveIn, p.seen), ...limit("7d", p.week, p.weekIn, p.seen)],
        priority: own.priority ?? 0,
        weight: own.weight ?? 1,
        account_ids: [p.id],
        used_by: usersOf(p.id),
      };
    }),
    {
      id: "openai-compatibility/0",
      kind: "bought_key",
      provider: "openai-compatibility",
      format: "openai",
      name: "acme-ai",
      address: "https://api.acme.test/v1",
      group: 0,
      scope: main,
      note: "",
      enabled: true,
      state: "active",
      until: null,
      billing: "pay_by_use",
      limits: [],
      priority: now.boughtRank.priority,
      weight: now.boughtRank.weight,
      account_ids: [bought, second],
      keys: [key(0, "1a2b3c4d", bought), key(1, "5e6f7a8b", second)],
      models: now.boughtModels,
      used_by: usersOf(bought),
    },
    {
      id: "claude/0",
      kind: "bought_key",
      provider: "claude",
      format: "claude",
      name: "acme-lab",
      address: "https://lab.acme.test",
      group: 0,
      scope: main,
      note: "",
      enabled: false,
      state: "off",
      until: null,
      billing: "pay_by_use",
      limits: [],
      priority: -10,
      account_ids: [lab],
      keys: [{ key: 0, fingerprint: "9c0d1e2f", id: lab, rank: 1, enabled: false, state: "off", until: null, used_by: nobody }],
      models: [],
      used_by: nobody,
    },
  ];
}

/** what names a key in requests. Its last characters are `code` */
export const fingerprintOf = (k: MockKey) => `${k.code}58c8`;

export function keyList() {
  return {
    consumers: keys.map((k) => ({
      name: k.name,
      managed_by: "gateway",
      protected: false,
      scope: "main",
      accounts: k.accounts.map((id) => ({ id, provider: id.split(/[-:]/)[0], disabled: false })),
      key_list: [{ fingerprint: fingerprintOf(k), present: true, last4: k.code }],
      created_at: ago(k.created * d),
      last_used_at: k.last === undefined ? undefined : ago(k.last),
      state: k.state ?? "active",
      rules: k.rules ?? null,
      answers: { order: k.order ?? "gateway", accounts: k.accounts.map((id, i) => ({ id, ...(k.shares && { share: k.shares[i] }) })), next_models: { on: false, models: [] as string[] }, same_as: k.same ?? "", differs: false },
      undo: null,
    })),
    unnamed_list: [
      { index: 0, fingerprint: "86f4aa10", last4: "7c1e", first: true, scope: "main", usage_name: "unnamed:86f4aa10", usage_access: "own", last_used_at: ago(0) },
      // a short key: its last characters would give too much away
      { index: 1, fingerprint: "1f4e77d0", first: false, scope: "main", usage_name: "unnamed:1f4e77d0", usage_access: "own" },
    ],
    scope_list: [],
    accounts: accountList().flatMap((a) => a.account_ids.map((id) => ({ id, provider: a.provider, label: a.name, disabled: !a.enabled, scope: scopeOf(id) }))),
    default_scope: "main",
    active: true,
    refused: false,
    limits: "limited",
    open: false,
    login: false,
    gateway_key: "86f4aa10",
    key_names: { [bought]: "acme-ai" },
    time_zone: "+01:00",
  };
}
