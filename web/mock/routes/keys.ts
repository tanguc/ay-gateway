import { keyList, keys as made, main, nameless, notes, pools, scopeOf, scopes } from "../data";
import { ago, ahead, asks, asksIfSet, type Ctx, noOwner, perBrowser, refuse, type Routes } from "../lib";

// Keys, what they may do, and what was seen with them. More flags of the cookie:
//   many, odd     500 keys, names and texts nobody should trust
//   sees          nightly-report sees all usage, and this person does not
//   overlap       an old key of nightly-report still works
//   nameless      a key without a name did the work of family-app
//   labelled      the same, and people gave it a name
//   named         the gateway's own key has a name
//   paused        all keys are paused
//   lost          the limits of a new key are refused, so no key is made
//   elsewhere     photo-tagger was not made by this gateway: its name has to be typed

const d = 24 * 60;

type Body = Record<string, any>;

function fresh(flags: Set<string>): Body {
  const list: Body = keyList();
  const used = (name: string) => (made.find((k) => k.name === name)?.tokens ?? 0) * 1e6;
  for (const k of list.consumers) {
    k.note = notes[k.name]?.[0];
    k.usage_access = "own";
    k.scope = k.accounts.map((a: Body) => scopeOf(a.id)).find((scope: string) => scope !== main) ?? main;
    const month = k.name === "client-demo" ? 5_000_000 : used(k.name) * 21;
    k.use = { day: { period: "2026-12-24", tokens: used(k.name), cache_read_tokens: used(k.name) * 4.2 }, month: { period: "2026-12", tokens: month, cache_read_tokens: month * 4.2 }, requests_last_minute: 0, saved: true };
  }
  const report = list.consumers.find((k: Body) => k.name === "nightly-report");
  if (flags.has("sees")) report.usage_access = "all";
  if (flags.has("askon")) list.consumers.find((k: Body) => k.name === "family-app").ask_ai = true;
  if (flags.has("overlap")) report.key_list = [{ fingerprint: "77aa01ce", present: true, last4: "b7d1" }, { ...report.key_list[0], ends_at: ahead(6 * d + 200) }];
  if (flags.has("undo")) Object.assign(report, { pool: "", undo: { at: ago(0), pool: "client", accounts: [] } });
  if (flags.has("elsewhere")) Object.assign(list.consumers.find((k: Body) => k.name === "photo-tagger"), { protected: true, managed_by: "config" });
  if (flags.has("nameless") || flags.has("labelled")) list.unnamed_list.push({ index: 2, fingerprint: nameless.slice(8), last4: "d9a9", first: false, scope: main, usage_name: nameless, usage_access: "own", last_used_at: ago(4), note: flags.has("labelled") ? "Shop bot, Alex" : undefined });
  if (flags.has("named")) {
    const own = list.unnamed_list.shift();
    list.consumers.push({ ...list.consumers[0], name: "gateway", note: undefined, pool: "", key_list: [{ fingerprint: own.fingerprint, present: true, last4: own.last4 }], accounts: [{ id: "claude-work.json", provider: "claude", disabled: false }] });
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
    accounts: flags.has("empty") ? [] : list.accounts,
    default_scope: main,
    scopes,
    limits_available: true,
  };
}

const mineOf = perBrowser("keys", fresh);
/** What this browser changed */
const mine = ({ flags }: Ctx, change = false): Body => mineOf(flags, change);

// 48 hex characters, as the gateway makes them. Made up
const newKey = () => `${"0e".repeat(22)}e81d`;
const hex = () => crypto.randomUUID().slice(0, 8);
const fresh8 = () => ({ fingerprint: hex(), present: true, last4: "e81d" });
const gone = () => refuse(404, "not_found", "There is no such key.");

/** Changes a key by its name */
const change = (run: (key: Body, ctx: Ctx, list: Body) => unknown, withRole = false) => (ctx: Ctx) => {
  if (ctx.flags.has("bad")) return refuse(500, "invalid_config", "The config file is broken.");
  const list = mine(ctx, true);
  const key = list.consumers.find((k: Body) => k.name === ctx.params.name);
  if (!key) return gone();
  if (key.ask_ai && noOwner(ctx.flags) && !withRole) return refuse(409, "ask_key_owner_only", "Ask AI answers with this key, so only an owner or the admin key changes it.");
  if (key.protected && ctx.body.confirm_name !== key.name) return refuse(409, "protected", "Type the name of this key.");
  return run(key, ctx, list) ?? { status: "ok", consumer: key };
};

function access(key: Body, body: Body) {
  const pool = pools.find((p) => p.name === body.pool);
  if (body.pool && !pool) return refuse(404, "unknown_pool", "There is no such pool.");
  const ids: string[] = pool?.accounts ?? body.accounts ?? [];
  if (!ids.length) return refuse(400, "no_accounts", "A key needs an account.");
  const own = new Set(ids.map(scopeOf).filter((scope) => scope !== main));
  if (own.size > 1) return refuse(400, "mixed_scopes", "These accounts can't be together.");
  Object.assign(key, { pool: pool?.name ?? "", scope: [...own][0] ?? main, accounts: ids.map((id) => ({ id, provider: id.split(/[-:]/)[0], disabled: false })) });
}

function name(body: Body, list: Body) {
  if (!/^[a-z0-9][a-z0-9_-]{0,62}$/.test(body.name)) return refuse(400, "invalid_name", "This name can't be used.");
  if (list.consumers.some((k: Body) => k.name === body.name)) return refuse(409, "name_in_use", "This name is taken.");
}

export const routes: Routes = {
  "GET /consumers": (ctx) => mine(ctx),
  "POST /consumers": asksIfSet((ctx) => {
    const { body } = ctx;
    if (ctx.flags.has("bad")) return refuse(500, "invalid_config", "The config file is broken.");
    const ruleFields = ["paused", "expires_at", "models", "tokens_per_day", "tokens_per_month", "requests_per_minute"];
    const odd = Object.keys(body).find((f) => !["name", "accounts", "pool", "note", "admin_key", ...ruleFields].includes(f));
    if (odd) return refuse(400, "invalid_body", "The gateway could not read this request.");
    // all or nothing
    if (ctx.flags.has("lost")) return refuse(400, "invalid_rule", "tokens_per_day: the gateway does not take this limit.");
    if (body.note?.length > 200) return refuse(400, "invalid_note", "The note is too long.");
    const rules = Object.fromEntries(ruleFields.flatMap((f) => (body[f] == null ? [] : [[f, body[f]]])));
    const list = mine(ctx, true);
    const key: Body = { name: body.name, managed_by: "gateway", protected: false, key_list: [fresh8()], created_at: ago(0), state: rules.paused ? "paused" : "active", rules: Object.keys(rules).length ? rules : null, undo: null, note: body.note, usage_access: "own" };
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
  "PUT /consumers/:name/accounts": asksIfSet(
    change((key, { body }) => {
      const undo = { at: ago(0), pool: key.pool, accounts: key.accounts.map((a: Body) => a.id) };
      const wrong = access(key, body);
      if (wrong) return wrong;
      key.undo = undo;
    }),
  ),
  "PUT /consumers/:name/pool": change((key, { body }) => {
    const undo = { at: ago(0), pool: key.pool, accounts: key.accounts.map((a: Body) => a.id) };
    const wrong = access(key, body);
    if (wrong) return wrong;
    key.undo = undo;
  }),
  // twice is back again
  "POST /consumers/:name/undo": change((key) => {
    if (!key.undo) return refuse(409, "nothing_to_undo", "There is nothing to undo.");
    const back = { at: ago(0), pool: key.pool, accounts: key.accounts.map((a: Body) => a.id) };
    access(key, key.undo.pool ? { pool: key.undo.pool } : { accounts: key.undo.accounts });
    key.undo = back;
  }),
  "PUT /consumers/:name/note": change((key, { body }) => {
    if (body.note.length > 200) return refuse(400, "invalid_note", "The note is too long.");
    key.note = body.note || undefined;
  }, true),
  "PUT /consumers/:name/usage-access": change((key, { body }) => {
    key.usage_access = body.access;
  }),
  "POST /consumers/:name/key": asks(
    change((key, { body, flags }, list) => {
      if (key.usage_access === "all" && noOwner(flags)) return refuse(409, "sees_all_usage", "This key sees the usage of everyone, and a new key for it would too. Only an owner can make one.");
      if (key.key_list.length > 1) return refuse(409, "overlap_running", "An old key still works.");
      const own = key.key_list[0].fingerprint === list.gateway_key;
      if (own && !(body.overlap_minutes >= 1)) return refuse(400, "overlap_needed", "The old key has to work for a while.");
      const old = { ...key.key_list[0], ends_at: ahead(body.overlap_minutes) };
      key.key_list = [fresh8(), ...(body.overlap_minutes ? [old] : [])];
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
      if (body.confirm_name && body.confirm_name !== key.name) return refuse(400, "name_mismatch", "The name you typed is not the name of this key.");
      list.consumers.splice(list.consumers.indexOf(key), 1);
    }),
  ),
  "PUT /keys/:fingerprint/note": (ctx) => {
    if (ctx.flags.has("bad")) return refuse(500, "invalid_config", "The config file is broken.");
    const old = mine(ctx, true).unnamed_list.find((k: Body) => k.fingerprint === ctx.params.fingerprint);
    if (!old || old.index !== ctx.body.index) return refuse(409, "key_list_changed", "The list changed. Look again.");
    if (ctx.body.note.length > 200) return refuse(400, "invalid_note", "The note is too long.");
    old.note = ctx.body.note || undefined;
    return { status: "ok", note: ctx.body.note };
  },
  "POST /keys/:fingerprint/name": (ctx) => {
    const list = mine(ctx, true);
    const old = list.unnamed_list.find((k: Body) => k.fingerprint === ctx.params.fingerprint);
    if (!old || old.index !== ctx.body.index) return refuse(409, "key_moved", "The list changed. Look again.");
    if (old.first && ctx.body.confirm_name !== old.fingerprint) return refuse(400, "name_mismatch", "What you typed is not this key.");
    const key: Body = { name: ctx.body.name, protected: false, key_list: [{ fingerprint: old.fingerprint, present: true, last4: old.last4 }], note: old.note, last_used_at: old.last_used_at, state: "active", rules: null, undo: null, usage_access: "own" };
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
};
