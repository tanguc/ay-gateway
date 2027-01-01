import { accountList, catalog, changed, keys } from "../data";
import { ahead, asks, asksIfSet, noOwner, refuse, type Routes } from "../lib";

// Besides the flags of the server: `many` for 500 accounts with odd names,
// `one` for a gateway with one group, `close` for one account near its limit,
// one at it and one that rests, `ended` for a login whose Claude plan has ended

const names = ["claude-<b>bold</b>", "ein-sehr-langer-name-ohne-ende-fuer-ein-konto-das-niemand-kuerzen-wollte", "konto mit Leerzeichen & Zeichen", "アカウント", "\u202eclaude-turned", "\u{1F642}-account", "one.of.the.team@a-company-with-a-long-name.example.com"];

export function all(flags: Set<string>) {
  const list: Record<string, any>[] = accountList(changed(flags));
  if (flags.has("many")) {
    const from = list[1]!;
    for (let i = 0; i < 500; i++) {
      const id = `many-${i}.json`;
      list.push({ ...from, id, file: id, auth_index: `ix-${i}`, name: names[i] ?? `claude-team-${i}`, account_ids: [id], limits: [{ window: "7d", used_percent: (i * 7) % 101, resets_at: ahead(i * 9 + 5) }], used_by: { consumers: i % 9 ? [] : ["laptop", "acme-ci"] } });
    }
  }
  if (flags.has("close")) {
    const set = (name: string, used: number[], more = {}) => {
      const a = list.find((one) => one.name === name)!;
      Object.assign(a, more, { limits: a.limits.map((l: object, i: number) => ({ ...l, used_percent: used[i] })) });
    };
    set("claude-work", [88.4, 61]);
    set("codex-work", [100, 71], { state: "limit_reached", until: ahead(180) });
    set("claude-client", [22, 95], { state: "resting", until: ahead(4) });
    set("codex-personal", [34, 86]);
  }
  if (flags.has("ended")) Object.assign(list.find((one) => one.name === "claude-work")!, { state: "plan_ended", until: ahead(24), limits: [], plan: undefined });
  if (flags.has("verify")) Object.assign(list.find((one) => one.name === "claude-work")!, { provider: "antigravity", state: "needs_verification", until: ahead(1440), verify_url: "https://accounts.google.com/signin/continue?example=1", plan: "Google AI Pro" });
  // askon: Ask AI answers with family-app
  if (flags.has("askon")) for (const a of list) if (keys.find((k) => k.name === "family-app")!.accounts.some((id) => a.account_ids.includes(id))) a.ask_ai = true;
  if (flags.has("fine")) return list.filter((a) => !["copilot-work", "claude-client"].includes(a.name));
  return list;
}

const groups = [
  { name: "main", default: true, keys: 2 },
  { name: "work", default: false, keys: 0 },
  { name: "client", default: false, keys: 0 },
];

/** What every route that changes an account says to somebody who is no owner, when Ask AI runs on it */
const askOnly = (flags: Set<string>, name: unknown) =>
  noOwner(flags) && all(flags).some((a) => a.ask_ai && (a.file === name || a.id === name || a.name === name))
    ? refuse(409, "ask_key_owner_only", "Ask AI answers through this account, and what answers there reads everybody's questions. Only an owner can change it.")
    : null;
const tooMany = (flags: Set<string>, key = "") => (flags.has("toomany") || key.includes("toomany") ? refuse(429, "too_many_checks", "Too many checks. Wait a little.", { retry_after: 40 }) : null);

const reach = { group: "main", named: [], whole: 2, limits: "limited", keys: 12, anyone: false, login: false };
const ok = { status: "ok", applied: true };

// sign-ins of this process, by state
let turn = 0;
const waiting = new Map<string, { provider: string; again: boolean; asked: number; answered: boolean }>();

export const routes: Routes = {
  "GET /accounts": ({ flags }) => {
    if (flags.has("empty")) return { accounts: [], groups: groups.slice(0, 1), list: [] };
    const list = all(flags);
    return { accounts: list, groups: flags.has("one") ? groups.slice(0, 1) : groups, list };
  },
  "GET /accounts/limits": ({ flags }) => ({ limits: Object.fromEntries(all(flags).filter((a) => a.limits.length).map((a) => [a.id, a.limits])) }),
  "GET /accounts/models": ({ query, flags }) => {
    const a = all(flags).find((one) => one.id === query.get("id") || one.account_ids.includes(query.get("id")));
    if (!a || a.state === "needs_sign_in") return { models: [] };
    return { models: catalog.filter((m) => m.on.some((id) => a.account_ids.includes(id))).map((m) => ({ id: m.id, display_name: m.name })) };
  },
  "GET /accounts/settings": ({ query, flags }) => {
    const name = query.get("name") ?? "";
    const blank = { priority: null, weight: null, note: "", prefix: "", proxy: "", excluded_models: [], odd_aliases: false, aliases: [] };
    return changed(flags).settings.get(name) ?? (all(flags).some((a) => a.file === name) ? blank : refuse(404, "account_gone", "This account is no longer on the gateway."));
  },
  // a new way out is asked for each time, the rest only with `always`
  "POST /accounts/settings": asksIfSet(
    ({ body, flags }) => {
      // one that signed in a moment ago, see "GET /accounts/sign-in"
      if (/^\w+-new\.json$/.test(body.name)) return ok;
      if (!changed(flags).settings.has(body.name)) return refuse(404, "account_gone", "This account is no longer on the gateway.");
      if (askOnly(flags, body.name)) return askOnly(flags, body.name);
      if ("proxy" in body && noOwner(flags)) return refuse(403, "owner_only", "Only an owner or the admin key sets the proxy of this account.");
      if (body.proxy && !/^(https?|socks5):\/\/[^/\s]+:\d+$/.test(body.proxy)) return refuse(400, "invalid_proxy", "Write the proxy as socks5://host:port, http://host:port or https://host:port, or direct for none.");
      if (body.name === "codex-personal.json" && body.aliases) return refuse(409, "unsupported_config", "The model names in this login file are in a form the page cannot change.");
      const { name: _, admin_key: __, new_name: ___, ...fields } = body;
      if (!Object.keys(fields).length && body.new_name === undefined) return refuse(400, "nothing_changed");
      Object.assign(changed(flags, true).settings.get(body.name)!, fields);
      return ok;
    },
    ({ body }) => "proxy" in body,
  ),
  "POST /accounts/status": asksIfSet(({ body, flags }) => askOnly(flags, body.name) ?? { status: "ok" }),
  "POST /accounts/test": async ({ body, flags }) => {
    if (tooMany(flags)) return tooMany(flags);
    await Bun.sleep(300);
    const a = all(flags).find((one) => one.account_ids.includes(body.id) || one.id === body.id);
    if (a?.state === "needs_sign_in") return { verified: false, error: "the provider ended this sign-in", status: 401, ms: 210 };
    if (a?.state === "plan_ended") return { verified: false, error: "OAuth authentication is currently not allowed for this organization.", status: 403, ms: 190 };
    return { verified: true, error: "", status: 200, ms: 1400 };
  },
  "POST /accounts/remove": asks(({ body, flags }) => {
    if (askOnly(flags, body.name)) return askOnly(flags, body.name);
    const a = all(flags).find((one) => one.file === body.name);
    return a && [a.name, a.email].includes(body.confirm_name) ? { status: "ok" } : refuse(400, "name_mismatch");
  }),
  "POST /accounts/models/refresh": ({ flags }) => tooMany(flags) ?? { status: "ok", source: "catalog", models: [], ms: 380 },
  "POST /accounts/scope/check": ({ body }) =>
    body.scope === "main"
      ? { from: "client", to: "main", gains: [], loses: ["client-demo"], reach }
      : { from: "main", to: body.scope, gains: [], loses: [], reach: { ...reach, group: body.scope, whole: 0 } },
  "POST /accounts/scope": asks(({ body, flags }) => askOnly(flags, body.id) ?? ok),

  "POST /accounts/sign-in": asks(({ body }) => {
    const state = `mock-state-${++turn}`;
    const provider = body.provider ?? String(body.name).split("-")[0];
    waiting.set(state, { provider, again: !body.provider, asked: 0, answered: false });
    if (provider === "copilot") return { url: "https://github.com/login/device", state, code: "WDJB-7QXK", device: true, expires_in: 840 };
    if (provider === "kimi") return { url: "https://www.kimi.com/code/authorize_device?user_code=KM4T-93XP", state, code: "KM4T-93XP", device: true, expires_in: 900 };
    const page = provider === "codex" ? "https://auth.openai.com/oauth/authorize" : "https://claude.ai/oauth/authorize";
    return { url: `${page}?client_id=example&state=${state}`, state, code: "", device: false };
  }),
  "POST /accounts/sign-in/address": ({ body }) => {
    const one = waiting.get(body.state);
    if (!one) return refuse(409, "sign_in_over", "This sign-in is over. Start it again.");
    if (!String(body.address).includes(`state=${body.state}`) || !String(body.address).includes("code=")) return refuse(400, "wrong_address", "This address is not from this sign-in.");
    one.answered = true;
    return { status: "ok" };
  },
  "GET /accounts/sign-in": ({ query }) => {
    const one = waiting.get(query.get("state") ?? "");
    if (!one) return { status: "error", error: "This sign-in is over.", requires_sign_in: true };
    // a code is typed elsewhere: the third question finds it done
    if (one.provider === "copilot" || one.provider === "kimi") one.answered = ++one.asked > 2;
    if (!one.answered) return { status: "wait", requires_sign_in: false };
    return {
      status: "ok",
      requires_sign_in: false,
      account: { id: `${one.provider}-new.json`, file: `${one.provider}-new.json`, auth_index: "ix-new", name: "dana@acme.test", email: "dana@acme.test", plan: one.provider === "claude" ? "Max 5x" : undefined, scope: "main", enabled: one.again, new: !one.again },
      reach,
    };
  },
  "DELETE /accounts/sign-in": ({ query }) => {
    waiting.delete(query.get("state") ?? "");
    return { status: "ok" };
  },

  "GET /providers": () => ({ groups: [], providers: ["claude", "gemini", "openai-compatibility"], editable: true }),
  // the key says what comes out: "refused", "nolist", anything else is fine
  "POST /providers/check": async ({ body, flags }) => {
    await Bun.sleep(200);
    if (tooMany(flags, body.key)) return tooMany(flags, body.key);
    if (body.group === -1 && !/^[\w .-]+$/.test(body.group_name)) return refuse(400, "invalid_group", "Give it a name of letters, digits, spaces, dots and dashes.");
    if (body.group === -1 && body.group_name === "acme-ai") return refuse(400, "group_known");
    if (body.base_url && !/^https?:\/\/\S+$/.test(body.base_url)) return refuse(400, "invalid_address", "Give the address of the provider's API, starting with https://.");
    const base = { id: "openai-compatibility:new:001122334455", reach };
    if (body.key.includes("refused")) return { ...base, ok: false, reason: "key_refused", message: "", ms: 95 };
    if (body.key.includes("nolist")) return { ...base, ok: false, reason: "wrong_format", message: "", ms: 95 };
    const models = body.key.includes("many") ? Array.from({ length: 300 }, (_, i) => ({ name: `vendor-${i % 12}/model-with-a-long-name-${i}` })) : [{ name: "acme-chat" }, { name: "acme-embed" }, { name: "acme-old" }];
    return { ...base, ok: true, models, ms: 900 };
  },
  "POST /providers": asks(({ body, flags }) => tooMany(flags, body.key) ?? ok),
  "POST /providers/replace": asks(({ body, flags }) => tooMany(flags, body.key) ?? ok),
  // a new address or way out is asked for each time
  "POST /providers/change": asksIfSet(
    ({ body, flags }) => {
      if (body.group !== 0 || body.name !== "acme-ai") return refuse(409, "key_moved", "The list has changed. Read it again.");
      if (/localhost:8317|127\.0\.0\.1:8317/.test(body.base_url ?? "")) return refuse(400, "invalid_address", "The address can't be the gateway's own.");
      if (/localhost:8317|127\.0\.0\.1:8317/.test(body.proxy ?? "")) return refuse(400, "invalid_proxy", "The proxy can't be the gateway's own address.");
      // people show a key of the account before it goes to another place. "sk-acme-current" is that key here
      if (("base_url" in body || "proxy" in body) && !flags.has("adminkey")) {
        // acme-ai has two keys: nobody but an owner has one key to show for both
        if (noOwner(flags)) return refuse(403, "owner_only", "A new address or proxy gets every key and header of this account, and it has more than one key you could show. Only an owner can change where it goes.");
        const fingerprints = ["a916031a"];
        if (!body.current_key) return refuse(403, "key_needed", "Send a key of this account.", { fingerprints });
        if (body.current_key !== "sk-acme-current") return refuse(403, "key_mismatch", "This is not a key of this account.", { fingerprints });
      }
      const now = changed(flags, true);
      for (const { name, on } of body.models ?? []) {
        const line = now.boughtModels.find((m) => (m.alias || m.name) === name);
        if (!line) return refuse(400, "unknown_model", "The account has no model of this name.");
        line.on = on;
      }
      if (body.priority !== undefined) now.boughtRank.priority = body.priority;
      if (body.weight !== undefined) now.boughtRank.weight = body.weight ?? 1;
      return { ...ok, account: accountList(now).find((a) => a.name === "acme-ai") };
    },
    ({ body }) => "base_url" in body || "proxy" in body,
  ),
  "POST /providers/status": asksIfSet(() => ok),
  "POST /providers/remove": asks(({ body }) => (body.confirm_name === body.name ? ok : refuse(400, "name_mismatch"))),
};
