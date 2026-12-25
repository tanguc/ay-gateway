import { ago, ahead } from "./lib";

// Made-up names and numbers, those of the design

const h = 60;
const d = 24 * h;

type Plan = { id: string; name: string; provider: string; plan?: string; five?: number; week?: number; fiveIn?: number; weekIn?: number; state?: string };

const plans: Plan[] = [
  { id: "claude-personal.json", name: "claude-personal", provider: "claude", plan: "Pro", five: 100, week: 97, fiveIn: 4 * h, weekIn: 5 * d + 9 * h },
  { id: "codex-work.json", name: "codex-work", provider: "codex", plan: "Pro", five: 94, week: 88, fiveIn: 3 * h, weekIn: 4 * d + 2 * h },
  { id: "codex-personal.json", name: "codex-personal", provider: "codex", plan: "Plus", five: 46, week: 31, fiveIn: 2 * h, weekIn: 1 * d + 6 * h },
  { id: "copilot-work.json", name: "copilot-work", provider: "copilot", plan: "Business", state: "needs_sign_in" },
  { id: "claude-work.json", name: "claude-work", provider: "claude", plan: "Max 20x", five: 72, week: 64, fiveIn: 2 * h, weekIn: 2 * d + 12 * h },
  { id: "claude-client.json", name: "claude-client", provider: "claude", plan: "Max 20x", five: 21, week: 5, fiveIn: 1 * h, weekIn: 16 * h + 3 },
];

const limit = (window: string, left: number | undefined, minutes = 0) => (left === undefined ? [] : [{ window, used_percent: 100 - left, resets_at: ahead(minutes) }]);

export type MockKey = {
  name: string;
  code: string;
  app: string;
  pool?: string;
  accounts: string[];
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

export const pools = [
  { name: "work", note: "My own machines", order: "fill-first", accounts: ["claude-work.json", "codex-work.json"] },
  { name: "home", note: "Apps at home", order: "in-turn", accounts: ["claude-personal.json", "codex-personal.json"] },
  { name: "client", note: "Everything billed to a client", order: "fill-first", accounts: ["claude-client.json", "codex-work.json"] },
];
const inPool = (name: string) => ({ pool: name, accounts: pools.find((p) => p.name === name)!.accounts });
export const bought = "openai-compatibility:acme-ai:0123456789ab";

// tokens in millions, today
export const keys: MockKey[] = [
  { name: "laptop", code: "3f9a", app: "claude-code", ...inPool("work"), tokens: 6.2, requests: 640, failed: 1, refused: 0, cost: 15.1, last: 0, created: 52 },
  { name: "acme-ci", code: "c14e", app: "claude-code", accounts: ["claude-work.json"], tokens: 4.9, requests: 520, failed: 0, refused: 0, cost: 11.2, last: 2, created: 46, rules: { models: ["claude-sonnet-5-6"], tokens_per_day: 20_000_000 } },
  { name: "nightly-report", code: "0d52", app: "openai-python", ...inPool("client"), tokens: 2.1, requests: 180, failed: 3, refused: 0, cost: 6.42, last: 840, created: 88, rules: { expires_at: ahead(3 * d) } },
  { name: "family-app", code: "77b0", app: "openai-node", ...inPool("home"), tokens: 1.7, requests: 210, failed: 0, refused: 0, cost: 1.9, last: 8, created: 35, rules: { tokens_per_day: 2_000_000 } },
  { name: "bot", code: "e8c3", app: "openai-node", accounts: [bought], tokens: 1.1, requests: 260, failed: 2, refused: 0, cost: 0, last: 1, created: 23 },
  { name: "phone", code: "9a21", app: "acme-chat", accounts: ["claude-personal.json", "codex-work.json"], tokens: 0.9, requests: 96, failed: 0, refused: 0, cost: 1.35, last: 31, created: 52 },
  { name: "docs-search", code: "51aa", app: "openai-python", accounts: ["codex-work.json", bought], tokens: 0.8, requests: 110, failed: 0, refused: 0, cost: 1.55, last: 5, created: 13 },
  { name: "client-demo", code: "2c7d", app: "opencode", accounts: ["claude-client.json"], tokens: 0.3, requests: 34, failed: 6, refused: 41, cost: 2.9, last: 3, created: 21, rules: { tokens_per_month: 5_000_000 } },
  { name: "photo-tagger", code: "84e9", app: "script", accounts: ["copilot-work.json"], tokens: 0, requests: 0, failed: 0, refused: 18, cost: 0, last: 120, created: 34 },
  { name: "old-laptop", code: "b6f2", app: "codex", ...inPool("work"), tokens: 0, requests: 0, failed: 0, refused: 0, cost: 0, last: 12 * d, created: 116, state: "paused", rules: { paused: true } },
];

export const usersOf = (id: string) => ({
  consumers: keys.filter((k) => k.accounts.includes(id)).map((k) => k.name),
  pools: pools.filter((p) => p.accounts.includes(id)).map((p) => p.name),
});

export const boughtModels = [
  { name: "vendor/acme-chat", alias: "acme-chat", on: true },
  { name: "acme-embed", on: true },
];

/** what a login file holds of the routing, changed by the page */
export const routed: Record<string, { priority?: number | null; weight?: number | null }> = {
  "claude-work.json": { priority: 10, weight: 2 },
  "codex-work.json": { weight: 2 },
};

export function accountList() {
  return [
    ...plans.map((p) => ({
      id: p.id,
      kind: "plan",
      provider: p.provider,
      format: p.provider === "claude" ? "claude" : "openai",
      name: p.name,
      plan: p.plan,
      note: "",
      enabled: true,
      state: p.state ?? "active",
      until: null,
      billing: "plan",
      limits: [...limit("5h", p.five, p.fiveIn), ...limit("7d", p.week, p.weekIn)],
      priority: routed[p.id]?.priority ?? 0,
      weight: routed[p.id]?.weight ?? undefined,
      account_ids: [p.id],
      used_by: usersOf(p.id),
    })),
    {
      id: "openai-compatibility/0",
      kind: "bought_key",
      provider: "openai-compatibility",
      format: "openai",
      name: "acme-ai",
      address: "https://api.example.com/v1",
      group: 0,
      note: "",
      enabled: true,
      state: "active",
      until: null,
      billing: "pay_by_use",
      limits: [],
      priority: routed[bought]?.priority ?? 0,
      account_ids: [bought],
      keys: [{ key: 0, fingerprint: "1a2b3c4d", id: bought, rank: 1, enabled: true, state: "active", until: null, used_by: usersOf(bought) }],
      models: boughtModels,
      used_by: usersOf(bought),
    },
  ];
}

export function keyList() {
  return {
    consumers: keys.map((k) => ({
      name: k.name,
      managed_by: "gateway",
      protected: false,
      scope: "main",
      accounts: k.accounts.map((id) => ({ id, provider: id.split(/[-:]/)[0], disabled: false })),
      key_list: [{ fingerprint: `${k.code}58c8`, present: true }],
      created_at: ago(k.created * d),
      last_used_at: k.last === undefined ? undefined : ago(k.last),
      state: k.state ?? "active",
      rules: k.rules ?? null,
      pool: k.pool ?? "",
      undo: null,
    })),
    unnamed_list: [
      { index: 0, fingerprint: "86f4aa10", first: true, scope: "main", usage_name: "unnamed:86f4aa10", usage_access: "own", last_used_at: ago(0) },
      { index: 1, fingerprint: "1f4e77d0", first: false, scope: "main", usage_name: "unnamed:1f4e77d0", usage_access: "own" },
    ],
    scope_list: [],
    accounts: [...plans.map((p) => ({ id: p.id, provider: p.provider, disabled: false, scope: ["claude-work", "claude-client"].includes(p.name) ? p.name.slice(7) : "main" })), { id: bought, provider: "openai-compatibility", disabled: false, scope: "main" }],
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
