import { keyList, keys as made, main, nameless, notes, scopeOf, scopes } from "../data";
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
//   next          nightly-report goes on with another model
//   lostone       the second account of docs-search is gone
//   differs       somebody changed the accounts of nightly-report by hand
//   none          photo-tagger has no account
//   undone        its last change is too old to take back
//   elsewhere     photo-tagger was not made by this gateway: its name has to be typed
//   owners        with the admin key: there are several owners, so nobody is "me"
//   raced         somebody takes the name of the next key a moment before
//   keyfails      the next key is not made, the one after it is
//   answerlost    the next key is made, and its answer gets lost

const d = 24 * 60;

type Body = Record<string, any>;

const nobody = { on: false, models: [] };
/** accounts of its own, in the order of the gateway */
const own = (accounts: Body[]) => ({ order: "gateway", accounts, next_models: nobody, same_as: "", differs: false });

function fresh(flags: Set<string>): Body {
  const list: Body = keyList();
  const used = (name: string) => (made.find((k) => k.name === name)?.tokens ?? 0) * 1e6;
  for (const k of list.consumers) {
    k.note = notes[k.name]?.[0];
    k.usage_access = "own";
    k.users = usedBy[k.name] ?? [];
    k.scope = k.accounts.map((a: Body) => scopeOf(a.id)).find((scope: string) => scope !== main) ?? main;
    const month = k.name === "client-demo" ? 5_000_000 : used(k.name) * 21;
    k.use = { day: { period: "2026-12-24", tokens: used(k.name), cache_read_tokens: used(k.name) * 4.2 }, month: { period: "2026-12", tokens: month, cache_read_tokens: month * 4.2 }, requests_last_minute: 0, saved: true };
  }
  const report = list.consumers.find((k: Body) => k.name === "nightly-report");
  if (flags.has("sees")) report.usage_access = "all";
  if (flags.has("askon")) list.consumers.find((k: Body) => k.name === "family-app").ask_ai = true;
  if (flags.has("overlap")) report.key_list = [{ fingerprint: "77aa01ce", present: true, last4: "b7d1" }, { ...report.key_list[0], ends_at: ahead(6 * d + 200) }];
  if (flags.has("undo")) report.undo = { at: ago(3 * d) };
  if (flags.has("next")) report.answers.next_models = { on: true, models: ["gpt-6-luna"] };
  if (flags.has("differs")) report.answers.differs = true;
  if (flags.has("none")) Object.assign(list.consumers.find((k: Body) => k.name === "photo-tagger"), { state: "no_accounts", accounts: [], answers: own([]) });
  if (flags.has("lostone")) {
    const key = list.consumers.find((k: Body) => k.name === "docs-search");
    key.answers.accounts[1].id = "gone.json";
    key.accounts.splice(1, 1);
  }
  // Ask AI answers with a key that follows laptop
  if (flags.has("asksame")) list.consumers.find((k: Body) => k.name === "old-laptop").ask_ai = true;
  if (flags.has("elsewhere")) Object.assign(list.consumers.find((k: Body) => k.name === "photo-tagger"), { protected: true, managed_by: "config" });
  if (flags.has("nameless") || flags.has("labelled")) list.unnamed_list.push({ index: 2, fingerprint: nameless.slice(8), last4: "d9a9", first: false, scope: main, usage_name: nameless, usage_access: "own", last_used_at: ago(4), note: flags.has("labelled") ? "Shop bot, Alex" : undefined });
  if (flags.has("named")) {
    const first = list.unnamed_list.shift();
    list.consumers.push({ ...list.consumers[0], name: "gateway", note: undefined, answers: own([{ id: "claude-work.json" }]), key_list: [{ fingerprint: first.fingerprint, present: true, last4: first.last4 }], accounts: [{ id: "claude-work.json", provider: "claude", disabled: false }] });
  }
  if (flags.has("empty")) Object.assign(list, { consumers: [], unnamed_list: [] });
  if (flags.has("open")) Object.assign(list, { active: false, limits: "unlimited" });
  if (flags.has("off")) Object.assign(list, { active: false, limits: "closed" });
  if (flags.has("fine")) Object.assign(list, { consumers: list.consumers.filter((k: Body) => k.name !== "nightly-report"), unnamed_list: list.unnamed_list.slice(0, 1) });
  if (flags.has("many")) for (let i = 0; i < 490; i++) list.consumers.push({ ...list.consumers[i % 10], name: `key-${i}-${"of-a-project-with-a-long-name".slice(0, (i * 7) % 29) || "x"}`, created_at: ago(i * 100) });
  if (flags.has("odd")) {
    list.consumers.push({ ...list.consumers[1], name: "a".repeat(63), note: `<img src=x onerror=alert(1)> ${"long".repeat(30)}`, answers: own([{ id: "gone.json" }]), accounts: [{ id: "gone.json", provider: "claude", label: `${"x".repeat(70)}@example.com`, disabled: false }] });
    list.consumers.push({ ...list.consumers[2], name: "protected-key", note: "\u202Eright to left, \u{1F4A9}", protected: true, rules: { models: ["claude-*", "m".repeat(120)], expires_at: ago(d), tokens_per_day: 1234567 } });
    list.consumers.push({ ...list.consumers[0], name: "from-template", template: "team", answers: own(list.consumers[0].answers.accounts) });
  }
  return {
    ...list,
    accounts: flags.has("empty") ? [] : list.accounts,
    default_scope: main,
    scopes,
    limits_available: true,
  };
}

// who uses which key at the start: the ids of people.ts
const usedBy: Record<string, string[]> = { laptop: ["5f0c"], "family-app": ["5f0c", "7a1b", "9c2d"], "docs-search": ["3d44"] };
const names: Record<string, string> = { "5f0c": "Alex", "3d44": "Robin", "7a1b": "Sam", "9c2d": "Kim", "6b5a": "Pat", "8e7f": "Kit", "3c9d": "Jo", "4d3e": "Noor" };
const seesPeople = (flags: Set<string>) => flags.has("adminkey") || flags.has("deputy") || flags.has("recruiter") || !["manager", "viewer", "auditor", "reader"].some((f) => flags.has(f));
const meOf = (flags: Set<string>) => (flags.has("manager") ? "7a1b" : flags.has("recruiter") ? "6b5a" : flags.has("auditor") ? "8e7f" : flags.has("reader") ? "3c9d" : flags.has("deputy") ? "4d3e" : "5f0c");

/** The people of a key as this reader gets them */
function usersFor(key: Body, flags: Set<string>) {
  const all: string[] = key.users ?? [];
  const told = seesPeople(flags) ? all : all.filter((id) => id === meOf(flags));
  return { users: told.map((id) => ({ id, name: names[id] })), ...(!seesPeople(flags) && { other_users: all.length - told.length }) };
}

/** Ids from a request: "me" is who asks, and nobody names others without seeing people */
function usersIn(asked: string[], flags: Set<string>) {
  if (asked.includes("me") && flags.has("adminkey") && flags.has("owners")) return refuse(409, "choose_person", "There are several owners. Say who gets it.");
  const ids = [...new Set(asked.map((id) => (id === "me" ? meOf(flags) : id)))];
  if (!seesPeople(flags) && ids.some((id) => id !== meOf(flags))) return refuse(403, "no_right", "Your role does not allow this.");
  if (ids.some((id) => !names[id])) return refuse(400, "unknown_person", "This person is gone.");
  return ids;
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
  return run(key, ctx, list) ?? { status: "ok", name: key.name, consumer: { ...shown(key, list), ...usersFor(key, ctx.flags) }, consumers_changed: followers(list, key.name).map((k) => k.name) };
};

const followers = (list: Body, name: string): Body[] => list.consumers.filter((k: Body) => k.answers?.same_as === name);

/** Accounts, order, shares, next models or another key to follow, as PUT /consumers/<name>/accounts takes them */
function access(key: Body, body: Body, list: Body) {
  const was = key.answers ?? own([]);
  let next: Body;
  const first = key.key_list[0].fingerprint === list.gateway_key;
  if (first && (body.same_as || (body.order && body.order !== "gateway"))) return refuse(409, "first_key", "The first key has no order.");
  if (body.same_as !== undefined) {
    const other = list.consumers.find((k: Body) => k.name === body.same_as);
    if (body.accounts || body.order || body.next_models) return refuse(400, "invalid_body", "same_as goes alone.");
    if (body.same_as === key.name) return refuse(409, "follows_itself");
    if (!other) return refuse(404, "not_found");
    if (other.answers.same_as) return refuse(409, "follows_another");
    if (other.template || other.state === "no_accounts" || other.key_list[0].fingerprint === list.gateway_key) return refuse(409, "cannot_be_followed", "No key can follow this one.");
    if (followers(list, key.name).length) return refuse(409, "followed", "Other keys follow this one.", { consumers: followers(list, key.name).map((k) => k.name) });
    next = { ...other.answers, same_as: other.name };
  } else {
    const order = body.order ?? was.order;
    const accounts: Body[] = (body.accounts ?? was.accounts).map((a: Body | string) => (typeof a === "string" ? { id: a } : a));
    if (was.same_as && !body.accounts && !body.order) return refuse(409, "follows_another", "The next models come from the key it follows.");
    if (!accounts.length) return refuse(400, "no_accounts", "A key needs an account.");
    if (order !== "by-share" && body.accounts && accounts.some((a) => a.share != null)) return refuse(400, "invalid_shares", "shares need the order by-share");
    const models = { ...was.next_models, ...body.next_models };
    // the order of the gateway has no next models: they are turned off with it, or it stays
    if (order === "gateway" && (body.next_models?.on || body.next_models?.models?.length || (was.next_models.on && body.next_models?.on !== false))) return refuse(400, "invalid_order", "Next models need an order of the key's own.");
    if (order === "by-share" && accounts.reduce((n, a) => n + (a.share ?? Number.NaN), 0) !== 100) return refuse(400, "invalid_shares");
    if (new Set(accounts.map((a) => scopeOf(a.id)).filter((scope) => scope !== main)).size > 1) return refuse(400, "mixed_scopes", "These accounts can't be together.");
    next = { order, accounts: accounts.map(({ id, share }) => (order === "by-share" ? { id, share } : { id })), next_models: order === "gateway" ? nobody : models, same_as: "", differs: false };
  }
  put(key, next);
  for (const one of followers(list, key.name)) put(one, { ...next, same_as: key.name });
}

function put(key: Body, answers: Body) {
  const ids: string[] = answers.accounts.map((a: Body) => a.id);
  const undo = key.answers ? { at: ago(0), answers: key.answers } : null;
  Object.assign(key, { answers, undo, scope: ids.map(scopeOf).find((scope) => scope !== main) ?? main, accounts: ids.map((id) => ({ id, provider: id.split(/[-:]/)[0], disabled: false })) });
  if (key.state === "no_accounts") key.state = "active";
}

/** What the gateway says of a key: who follows it, and only when it can be undone */
const shown = (key: Body, list: Body) => ({ ...key, answers: { ...key.answers, followed_by: followers(list, key.name).map((k) => k.name) }, undo: key.undo && { at: key.undo.at } });

function name(body: Body, list: Body) {
  if (!/^[a-z0-9][a-z0-9_-]{0,62}$/.test(body.name)) return refuse(400, "invalid_name", "This name can't be used.");
  if (list.consumers.some((k: Body) => k.name === body.name)) return refuse(409, "name_in_use", "This name is taken.");
}

export const routes: Routes = {
  "GET /consumers": (ctx) => {
    const list = mine(ctx);
    return { ...list, consumers: list.consumers.map((k: Body) => ({ ...shown(k, list), ...usersFor(k, ctx.flags) })) };
  },
  "GET /consumer-counts": (ctx) => {
    const all = mine(ctx).consumers as Body[];
    return { last_used_at: Object.fromEntries(all.filter((k) => k.last_used_at).map((k) => [k.name, k.last_used_at])), use: Object.fromEntries(all.filter((k) => k.use).map((k) => [k.name, k.use])) };
  },
  "POST /consumers": asksIfSet((ctx) => {
    const { body } = ctx;
    if (ctx.flags.has("bad")) return refuse(500, "invalid_config", "The config file is broken.");
    const ruleFields = ["paused", "expires_at", "models", "tokens_per_day", "tokens_per_month", "requests_per_minute"];
    const odd = Object.keys(body).find((f) => !["name", "accounts", "order", "next_models", "same_as", "note", "users", "admin_key", ...ruleFields].includes(f));
    if (odd) return refuse(400, "invalid_body", "The gateway could not read this request.");
    // all or nothing
    if (ctx.flags.has("lost")) return refuse(400, "invalid_rule", "tokens_per_day: the gateway does not take this limit.");
    if (body.note?.length > 200) return refuse(400, "invalid_note", "The note is too long.");
    const rules = Object.fromEntries(ruleFields.flatMap((f) => (body[f] == null ? [] : [[f, body[f]]])));
    const list = mine(ctx, true);
    const key: Body = { name: body.name, managed_by: "gateway", protected: false, key_list: [fresh8()], created_at: ago(0), state: rules.paused ? "paused" : "active", rules: Object.keys(rules).length ? rules : null, undo: null, note: body.note, usage_access: "own" };
    const users = usersIn(body.users ?? [], ctx.flags);
    if (!Array.isArray(users)) return users;
    key.users = users;
    if (ctx.flags.delete("keyfails")) return refuse(502, "not_applied", "The change did not work and is undone.");
    if (ctx.flags.delete("raced")) list.consumers.push({ ...list.consumers[0], name: body.name, users: [] });
    const wrong = name(body, list) ?? access(key, body, list);
    if (wrong) return wrong;
    list.consumers.push(key);
    if (ctx.flags.delete("answerlost")) return new Response("Bad Gateway", { status: 502 });
    return { name: key.name, key: newKey(), consumer: shown(key, list) };
  }),
  "PATCH /consumers/:name/rules": change((key, { body, flags }) => {
    if (flags.has("lost")) return refuse(502, "not_applied", "The change did not work and is undone.");
    const { confirm_name: _, admin_key: __, ...rules } = body;
    key.rules = Object.fromEntries(Object.entries({ ...key.rules, ...rules }).filter(([, v]) => v !== null));
    if ("paused" in rules) key.state = rules.paused ? "paused" : "active";
  }),
  "PUT /consumers/:name/accounts": asksIfSet(change((key, { body, flags }, list) => (noOwner(flags) && followers(list, key.name).some((k) => k.ask_ai) ? refuse(409, "ask_key_owner_only", "The key Ask AI answers with follows this one, so only an owner or the admin key changes it.") : access(key, body, list)))),
  "PATCH /consumers/:name/users": asks(
    change((key, { body, flags }) => {
      if (Object.keys(body).some((f) => !["add", "remove", "admin_key"].includes(f))) return refuse(400, "invalid_body", "The gateway could not read this request.");
      const add = usersIn(body.add ?? [], flags);
      const remove = usersIn(body.remove ?? [], flags);
      if (!Array.isArray(add)) return add;
      if (!Array.isArray(remove)) return remove;
      key.users = [...new Set([...(key.users ?? []), ...add])].filter((id) => !remove.includes(id));
    }),
    ({ params, body, flags }) => {
      const had: string[] = mineOf(flags).consumers.find((k: Body) => k.name === params.name)?.users ?? [];
      return flags.has("always") || (body.add ?? []).some((id: string) => !had.includes(id === "me" ? meOf(flags) : id));
    },
  ),
  // twice is back again
  "POST /consumers/:name/undo": change((key, { flags }, list) => {
    if (flags.has("undone")) return refuse(409, "undo_outdated", "An account is gone.");
    if (!key.undo) return refuse(409, "nothing_to_undo", "There is nothing to undo.");
    const back = key.undo.answers ?? own(key.answers.accounts.slice(0, 1));
    put(key, back);
    for (const one of followers(list, key.name)) put(one, { ...back, same_as: key.name });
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
      if (followers(list, key.name).length) return refuse(409, "followed", "Other keys follow this one.", { consumers: followers(list, key.name).map((k) => k.name) });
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
    const wrong = name(ctx.body, list) ?? access(key, ctx.body, list);
    if (wrong) return wrong;
    list.unnamed_list = list.unnamed_list.filter((k: Body) => k !== old);
    list.consumers.push(key);
    return { status: "ok", consumer: shown(key, list) };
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
    return { consumer: key.name, app: ctx.query.get("app"), state: key.state, addresses: { base, claude: base, openai: `${base}/v1`, gemini: base, mcp: `${base}/mcp/models` }, address_from: "config", only_this_machine: ctx.flags.has("here"), models: [{ id: "claude-sonnet-5-6" }], limits: {}, next_models: [] };
  },
};
