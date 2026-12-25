import { accountList, bought, keyList, keys as made, pools } from "../data";
import { ago, ahead, asks, type Ctx, refuse, type Routes } from "../lib";

// Keys, what they may do, and what was seen with them. More flags of the cookie:
//   many, odd     500 keys, names and texts nobody should trust
//   sees          nightly-report sees all usage, and this person does not
//   overlap       an old key of nightly-report still works
//   named         the gateway's own key has a name
//   paused        all keys are paused
//   lost          a new key is made, but its limits are refused

const d = 24 * 60;

const notes: Record<string, [note: string, kind: string, version: string]> = {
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

const main = "main";
const groups: Record<string, string> = { "claude-work.json": "work", "claude-client.json": "client" };

type Body = Record<string, any>;
const states = new Map<string, Body>();

function fresh(flags: Set<string>): Body {
  const list: Body = keyList();
  const used = (name: string) => (made.find((k) => k.name === name)?.tokens ?? 0) * 1e6;
  for (const k of list.consumers) {
    k.note = notes[k.name]?.[0];
    k.usage_access = "own";
    k.scope = k.accounts.map((a: Body) => groups[a.id]).find(Boolean) ?? main;
    const month = k.name === "client-demo" ? 5_000_000 : used(k.name) * 21;
    k.use = { day: { period: "2026-12-24", tokens: used(k.name), cache_read_tokens: used(k.name) * 4.2 }, month: { period: "2026-12", tokens: month, cache_read_tokens: month * 4.2 }, requests_last_minute: 0, saved: true };
  }
  const report = list.consumers.find((k: Body) => k.name === "nightly-report");
  if (flags.has("sees")) report.usage_access = "all";
  if (flags.has("overlap")) report.key_list = [{ fingerprint: "77aa01ce", present: true }, { ...report.key_list[0], ends_at: ahead(6 * d + 200) }];
  if (flags.has("undo")) Object.assign(report, { pool: "", undo: { at: ago(0), pool: "client", accounts: [] } });
  if (flags.has("named")) {
    const own = list.unnamed_list.shift();
    list.consumers.push({ ...list.consumers[0], name: "gateway", note: undefined, pool: "", key_list: [{ fingerprint: own.fingerprint, present: true }], accounts: [{ id: "claude-work.json", provider: "claude", disabled: false }] });
  }
  if (flags.has("empty")) Object.assign(list, { consumers: [], unnamed_list: [] });
  if (flags.has("open")) Object.assign(list, { active: false, limits: "unlimited" });
  if (flags.has("off")) Object.assign(list, { active: false, limits: "closed" });
  if (flags.has("fine")) Object.assign(list, { consumers: list.consumers.filter((k: Body) => k.name !== "nightly-report"), unnamed_list: list.unnamed_list.slice(0, 1) });
  if (flags.has("many")) for (let i = 0; i < 490; i++) list.consumers.push({ ...list.consumers[i % 10], name: `key-${i}-${"of-a-project-with-a-long-name".slice(0, (i * 7) % 29) || "x"}`, created_at: ago(i * 100) });
  if (flags.has("odd")) {
    list.consumers.push({ ...list.consumers[1], name: "a".repeat(63), note: `<img src=x onerror=alert(1)> ${"long".repeat(30)}`, pool: "", accounts: [{ id: "gone.json", provider: "claude", label: `${"x".repeat(70)}@example.com`, disabled: false }] });
    list.consumers.push({ ...list.consumers[2], name: "protected-key", note: "\u202Eright to left, \u{1F4A9}", protected: true, rules: { models: ["claude-*", "m".repeat(120)], expires_at: ago(d), tokens_per_day: 1234567 } });
    list.consumers.push({ ...list.consumers[0], name: "from-template", template: "team", pool: "" });
  }
  return {
    ...list,
    accounts: flags.has("empty") ? [] : accountList().flatMap((a) => a.account_ids.map((id) => ({ id, provider: a.provider, label: a.name, disabled: false, scope: groups[id] ?? main }))),
    default_scope: main,
    scopes: [main, "work", "client"],
    limits_available: true,
  };
}

/** What this browser changed, kept as long as the mock server runs */
function mine({ flags }: Ctx, change = false): Body {
  const id = [...flags].find((f) => f.startsWith("keys:"));
  if (id && states.has(id)) return states.get(id)!;
  const state = fresh(flags);
  if (change) {
    const next = `keys:${crypto.randomUUID()}`;
    if (id) flags.delete(id);
    flags.add(next);
    states.set(next, state);
  }
  return state;
}

const newKey = () => `ay_EXAMPLE_${"4n2k_9x7q_made_up_".repeat(2)}e81d`;
const hex = () => crypto.randomUUID().slice(0, 8);
const gone = () => refuse(404, "not_found", "There is no such key.");

/** Changes a key by its name */
const change = (run: (key: Body, ctx: Ctx, list: Body) => unknown) => (ctx: Ctx) => {
  if (ctx.flags.has("bad")) return refuse(500, "invalid_config", "The config file is broken.");
  const list = mine(ctx, true);
  const key = list.consumers.find((k: Body) => k.name === ctx.params.name);
  if (!key) return gone();
  if (key.protected && ctx.body.confirm_name !== key.name) return refuse(409, "protected", "Type the name of this key.");
  return run(key, ctx, list) ?? { status: "ok", consumer: key };
};

function access(key: Body, body: Body) {
  const pool = pools.find((p) => p.name === body.pool);
  if (body.pool && !pool) return refuse(404, "unknown_pool", "There is no such pool.");
  const ids: string[] = pool?.accounts ?? body.accounts ?? [];
  if (!ids.length) return refuse(400, "no_accounts", "A key needs an account.");
  const own = new Set(ids.map((id) => groups[id]).filter(Boolean));
  if (own.size > 1) return refuse(400, "mixed_scopes", "These accounts can't be together.");
  Object.assign(key, { pool: pool?.name ?? "", scope: [...own][0] ?? main, accounts: ids.map((id) => ({ id, provider: id.split(/[-:]/)[0], disabled: false })) });
}

function name(body: Body, list: Body) {
  if (!/^[a-z0-9][a-z0-9_-]{0,62}$/.test(body.name)) return refuse(400, "invalid_name", "This name can't be used.");
  if (list.consumers.some((k: Body) => k.name === body.name)) return refuse(409, "name_in_use", "This name is taken.");
}

const row = (consumer: string, share = 1) => {
  const k = made.find((one) => one.name === consumer)!;
  const n = (x: number) => Math.round(x * share);
  const text = k.tokens * 1e6;
  return { requests: n(k.requests), failed: n(k.failed), refused: n(k.refused), input_tokens: n(text * 0.45), output_tokens: n(text * 0.2), cache_write_tokens: n(text * 0.35), cache_read_tokens: n(text * 4.2), other_tokens: 0, cost_usd: (k.cost * share).toFixed(4), unpriced_requests: k.cost ? 0 : n(k.requests) };
};

export const routes: Routes = {
  "GET /consumers": (ctx) => mine(ctx),
  "POST /consumers": asks((ctx) => {
    const { body } = ctx;
    if (ctx.flags.has("bad")) return refuse(500, "invalid_config", "The config file is broken.");
    const odd = Object.keys(body).find((f) => !["name", "accounts", "pool", "note", "admin_key"].includes(f));
    if (odd) return refuse(400, "invalid_body", "The gateway could not read this request.");
    const list = mine(ctx, true);
    const key: Body = { name: body.name, managed_by: "gateway", protected: false, key_list: [{ fingerprint: hex(), present: true }], created_at: ago(0), state: "active", rules: null, undo: null, note: body.note, usage_access: "own" };
    const wrong = name(body, list) ?? access(key, body);
    if (wrong) return wrong;
    list.consumers.push(key);
    return { name: key.name, key: newKey(), consumer: key };
  }),
  "PATCH /consumers/:name/rules": change((key, { body, flags }) => {
    if (flags.has("lost")) return refuse(502, "not_applied", "The change did not work and is undone.");
    const { confirm_name: _, admin_key: __, ...rules } = body;
    key.rules = Object.fromEntries(Object.entries({ ...key.rules, ...rules }).filter(([, v]) => v !== null));
    if ("paused" in rules) key.state = rules.paused ? "paused" : "active";
  }),
  "PUT /consumers/:name/accounts": change((key, { body }) => {
    const undo = { at: ago(0), pool: key.pool, accounts: key.accounts.map((a: Body) => a.id) };
    const wrong = access(key, body);
    if (wrong) return wrong;
    key.undo = undo;
  }),
  "PUT /consumers/:name/pool": change((key, { body }) => {
    const undo = { at: ago(0), pool: key.pool, accounts: key.accounts.map((a: Body) => a.id) };
    const wrong = access(key, body);
    if (wrong) return wrong;
    key.undo = undo;
  }),
  "POST /consumers/:name/undo": change((key) => {
    if (!key.undo) return refuse(409, "nothing_to_undo", "There is nothing to undo.");
    access(key, key.undo.pool ? { pool: key.undo.pool } : { accounts: key.undo.accounts });
    key.undo = null;
  }),
  "PUT /consumers/:name/note": change((key, { body }) => {
    if (body.note.length > 200) return refuse(400, "invalid_note", "The note is too long.");
    key.note = body.note || undefined;
  }),
  "PUT /consumers/:name/usage-access": change((key, { body }) => {
    key.usage_access = body.access;
  }),
  "POST /consumers/:name/key": asks(
    change((key, { body, flags }, list) => {
      if (key.usage_access === "all" && flags.has("manager")) return refuse(409, "sees_all_usage", "This key sees the usage of everyone.");
      if (key.key_list.length > 1) return refuse(409, "overlap_running", "An old key still works.");
      const own = key.key_list[0].fingerprint === list.gateway_key;
      if (own && !(body.overlap_minutes >= 1)) return refuse(400, "overlap_needed", "The old key has to work for a while.");
      const old = { ...key.key_list[0], ends_at: ahead(body.overlap_minutes) };
      key.key_list = [{ fingerprint: hex(), present: true }, ...(body.overlap_minutes ? [old] : [])];
      if (own) list.gateway_key = key.key_list[0].fingerprint;
      return { name: key.name, key: newKey(), consumer: key };
    }),
  ),
  "POST /consumers/:name/overlap/end": change((key) => {
    if (key.key_list.length < 2) return refuse(409, "no_overlap", "No old key works any more.");
    key.key_list = key.key_list.filter((one: Body) => !one.ends_at);
  }),
  "POST /consumers/:name/revoke": asks(
    change((key, { body }, list) => {
      if (body.confirm_name !== key.name) return refuse(400, "name_mismatch", "The name you typed is not the name of this key.");
      list.consumers.splice(list.consumers.indexOf(key), 1);
    }),
  ),
  "POST /keys/:fingerprint/name": (ctx) => {
    const list = mine(ctx, true);
    const old = list.unnamed_list.find((k: Body) => k.fingerprint === ctx.params.fingerprint);
    if (!old || old.index !== ctx.body.index) return refuse(409, "key_moved", "The list changed. Look again.");
    if (old.first && ctx.body.confirm_name !== old.fingerprint) return refuse(400, "name_mismatch", "What you typed is not this key.");
    const key: Body = { name: ctx.body.name, protected: false, key_list: [{ fingerprint: old.fingerprint, present: true }], last_used_at: old.last_used_at, state: "active", rules: null, undo: null, usage_access: "own" };
    const wrong = name(ctx.body, list) ?? access(key, ctx.body);
    if (wrong) return wrong;
    list.unnamed_list = list.unnamed_list.filter((k: Body) => k !== old);
    list.consumers.push(key);
    return { status: "ok", consumer: key };
  },
  "POST /keys/:fingerprint/revoke": asks((ctx) => {
    const list = mine(ctx, true);
    const old = list.unnamed_list.find((k: Body) => k.fingerprint === ctx.params.fingerprint);
    if (!old) return gone();
    if (ctx.body.confirm_name !== old.fingerprint) return refuse(400, "name_mismatch", "What you typed is not this key.");
    list.unnamed_list = list.unnamed_list.filter((k: Body) => k !== old);
    return { status: "ok" };
  }),
  "GET /consumers/:name/setup": (ctx) => {
    const key = mine(ctx).consumers.find((k: Body) => k.name === ctx.params.name);
    if (!key) return gone();
    const base = "https://gateway.acme.test";
    return { consumer: key.name, app: ctx.query.get("app"), state: key.state, pool: key.pool, addresses: { base, claude: base, openai: `${base}/v1`, gemini: base }, address_from: "config", only_this_machine: ctx.flags.has("here"), models: [{ id: "claude-sonnet-5-6" }], limits: {}, next_models: [] };
  },
  "GET /pools": ({ flags }) => ({ pools: flags.has("empty") ? [] : pools.map((p) => ({ ...p, accounts: p.accounts.map((id) => ({ id, present: true })) })) }),
  "GET /models": ({ flags }) => {
    const on = (...ids: string[]) => ids.map((id) => ({ id, name: id, enabled: true }));
    const claude = on("claude-personal.json", "claude-work.json", "claude-client.json");
    const codex = on("codex-work.json", "codex-personal.json", "copilot-work.json");
    return {
      models: flags.has("empty")
        ? []
        : [
            { id: "claude-opus-5-6", name: "Claude Opus 5.6", accounts: claude },
            { id: "claude-sonnet-5-6", name: "Claude Sonnet 5.6", other_names: ["sonnet"], accounts: claude },
            { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", accounts: claude },
            { id: "gpt-6-luna", name: "GPT 6 Luna", other_names: ["luna"], accounts: [...codex, ...on(bought)] },
            { id: "gpt-5.6-luna", name: "GPT 5.6 Luna", accounts: codex },
          ],
      consumer: "",
    };
  },
  "GET /usage": ({ flags }) => ({ totals: [...(flags.has("empty") ? [] : made.map((k) => ({ consumer: k.name, ...row(k.name) }))), { ...row("bot", 0.36), consumer: "unnamed:86f4aa10" }] }),
  "GET /usage/apps": ({ query, flags }) => ({
    from: ago(30 * d),
    apps: flags.has("empty")
      ? []
      : made
          .filter((k) => !query.has("consumer") || query.get("consumer") === k.name)
          .map((k) => ({ consumer: k.name, app: k.app, app_kind: notes[k.name]![1], app_version: notes[k.name]![2], first_seen: ago(14 * d), last_seen: ago(k.last ?? 0), ...row(k.name, 15.5) })),
  }),
  "GET /usage/forecast": () => ({
    at: ago(0),
    forecasts: [
      { account: "claude-client.json", window: "7d", state: "runs_out", runs_out_at: ahead(140), resets_at: ahead(16 * 60) },
      ...["codex-work.json", "claude-work.json", "claude-personal.json"].map((account) => ({ account, window: "7d", state: "lasts" })),
    ],
  }),
  "GET /audit": () => ({
    entries: [
      ["PUT", "/consumers/:name/accounts", 22, ""],
      ["PATCH", "/consumers/:name/rules", 88, "expires_at=2026-12-27T17:00:00Z"],
      ["POST", "/consumers", 88, ""],
    ].map(([method, route, days, detail]) => ({ time: ago((days as number) * d), front: "web", method, route: `/v8/management${route}`, target: "nightly-report", status: 200, result: "ok", detail, person: "Alex" })),
  }),
};
