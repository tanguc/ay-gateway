import { accountList, bought, usersOf } from "../data";
import { ago, ahead, asks, dayOf, now, refuse, type Routes } from "../lib";

// Besides the flags of the server: `many` for 500 accounts with odd names,
// `one` for a gateway with one group

const second = "openai-compatibility:acme-ai:89ab01234567";
const day = 24 * 60;

const more: Record<string, Record<string, unknown>> = {
  "claude-personal.json": { email: "alex@acme.test", since: ago(116 * day) },
  "codex-work.json": { email: "work@acme.test", since: ago(81 * day) },
  "codex-personal.json": { email: "alex@acme.test", since: ago(35 * day) },
  "copilot-work.json": { email: "acme-work", since: ago(34 * day) },
  "claude-work.json": { email: "work@acme.test", scope: "work", since: ago(52 * day), note: "My own machines" },
  "claude-client.json": { email: "client@acme.test", scope: "client", since: ago(88 * day), note: "Only for work billed to the client" },
};

const names = ["claude-<b>bold</b>", "ein-sehr-langer-name-ohne-ende-fuer-ein-konto-das-niemand-kuerzen-wollte", "konto mit Leerzeichen & Zeichen", "アカウント", "\u202eclaude-turned", "🙂-account", "one.of.the.team@a-company-with-a-long-name.example.com"];

function all(flags: Set<string>) {
  const list: Record<string, any>[] = accountList().map((a) => {
    if (a.kind === "plan") return { ...a, file: a.id, auth_index: `ix-${a.id}`, can_sign_in: true, scope: "main", ...more[a.id] };
    const key = (a as any).keys[0];
    return {
      ...a,
      scope: "main",
      address: "https://api.acme.test/v1",
      priority: -10,
      account_ids: [bought, second],
      keys: [key, { ...key, key: 1, fingerprint: "5e6f7a8b", id: second, rank: 2 }],
      models: [
        { name: "acme-chat", alias: "chat", on: true },
        { name: "acme-embed", alias: "acme-embed", on: true },
        { name: "acme-old", alias: "acme-old", on: false },
      ],
    };
  });
  list.push({
    id: "claude/0",
    kind: "bought_key",
    provider: "claude",
    format: "claude",
    name: "acme-lab",
    address: "https://lab.acme.test",
    group: 0,
    scope: "main",
    note: "",
    enabled: false,
    state: "off",
    until: null,
    billing: "pay_by_use",
    limits: [],
    priority: -10,
    account_ids: ["claude:apikey:00aa11bb22cc"],
    keys: [{ key: 0, fingerprint: "9c0d1e2f", id: "claude:apikey:00aa11bb22cc", rank: 1, enabled: false, state: "off", until: null, used_by: { consumers: [], pools: [] } }],
    models: [],
    used_by: { consumers: [], pools: [] },
  });
  if (flags.has("many")) {
    const from = list[1]!;
    for (let i = 0; i < 500; i++) {
      const id = `many-${i}.json`;
      list.push({ ...from, id, file: id, auth_index: `ix-${i}`, name: names[i] ?? `claude-team-${i}`, account_ids: [id], limits: [{ window: "7d", used_percent: (i * 7) % 101, resets_at: ahead(i * 9 + 5) }], used_by: { consumers: i % 9 ? [] : ["laptop", "acme-ci"], pools: [] } });
    }
  }
  if (flags.has("fine")) return list.filter((a) => !["copilot-work", "claude-client"].includes(a.name));
  return list;
}

const groups = [
  { name: "main", default: true, keys: 2 },
  { name: "work", default: false, keys: 0 },
  { name: "client", default: false, keys: 0 },
];

const reach = { group: "main", named: [], whole: 2, limits: "limited", keys: 12, anyone: false, login: false };
const ok = { status: "ok", applied: true };

const modelNames: Record<string, [string, string][]> = {
  claude: [["claude-opus-5-6", "Claude Opus 5.6"], ["claude-sonnet-5-6", "Claude Sonnet 5.6"], ["claude-haiku-5-5", "Claude Haiku 5.5"]],
  codex: [["gpt-6-luna", "GPT-6 Luna"], ["gpt-6-luna-mini", "GPT-6 Luna mini"]],
  copilot: [["claude-sonnet-5-6", "Claude Sonnet 5.6"], ["gpt-6-luna", "GPT-6 Luna"]],
};
const other: Record<string, string> = { "claude-opus-5-6": "smart", "claude-sonnet-5-6": "default", "claude-haiku-5-5": "fast" };

// sign-ins of this process, by state
let turn = 0;
const waiting = new Map<string, { provider: string; again: boolean; asked: number; answered: boolean }>();

export const routes: Routes = {
  "GET /accounts": ({ flags }) => {
    if (flags.has("empty")) return { accounts: [], groups: groups.slice(0, 1), list: [] };
    const list = all(flags);
    return { accounts: list, groups: flags.has("one") ? groups.slice(0, 1) : groups, list };
  },
  "GET /accounts/models": ({ query, flags }) => {
    const a = all(flags).find((one) => one.id === query.get("id") || one.account_ids.includes(query.get("id")));
    if (!a || a.state === "needs_sign_in") return { models: [] };
    return { models: (modelNames[a.provider] ?? []).map(([id, display_name]) => ({ id, display_name })) };
  },
  "GET /accounts/settings": ({ query, flags }) => {
    const a = all(flags).find((one) => one.file === query.get("name"));
    if (!a) return refuse(404, "account_gone");
    return {
      priority: null,
      weight: null,
      note: a.note,
      prefix: "",
      proxy: a.name === "claude-client" ? "http://proxy.acme.test:8080" : "",
      excluded_models: a.name === "codex-work" ? ["gpt-6-old", "gpt-5*"] : [],
      odd_aliases: false,
      aliases: (modelNames[a.provider] ?? []).flatMap(([name]) => (other[name] ? [{ name, alias: other[name], fork: true }] : [])),
    };
  },
  "POST /accounts/settings": ({ body }) => {
    if (body.proxy && !/^(https?|socks5):\/\/[^/\s]+:\d+$/.test(body.proxy)) return refuse(400, "invalid_proxy", "Write the proxy as socks5://host:port, http://host:port or https://host:port, or direct for none.");
    return ok;
  },
  "POST /accounts/status": () => ({ status: "ok" }),
  "POST /accounts/test": async ({ body, flags }) => {
    await Bun.sleep(300);
    const a = all(flags).find((one) => one.account_ids.includes(body.id) || one.id === body.id);
    if (a?.state === "needs_sign_in") return { verified: false, error: "the provider ended this sign-in", status: 401, ms: 210 };
    return { verified: true, error: "", status: 200, ms: 1400 };
  },
  "POST /accounts/remove": asks(({ body, flags }) => {
    const a = all(flags).find((one) => one.file === body.name);
    return a && [a.name, a.email].includes(body.confirm_name) ? { status: "ok" } : refuse(400, "name_mismatch");
  }),
  "POST /accounts/models/refresh": () => ({ status: "ok", source: "catalog", models: [], ms: 380 }),
  "POST /accounts/scope/check": ({ body }) =>
    body.scope === "main"
      ? { from: "client", to: "main", gains: [], loses: ["client-demo"], reach }
      : { from: "main", to: body.scope, gains: [], loses: [], reach: { ...reach, group: body.scope, whole: 0 } },
  "POST /accounts/scope": asks(() => ok),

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
  "POST /providers/check": async ({ body }) => {
    await Bun.sleep(200);
    if (body.group === -1 && !/^[\w .-]+$/.test(body.group_name)) return refuse(400, "invalid_group", "Give it a name of letters, digits, spaces, dots and dashes.");
    if (body.group === -1 && body.group_name === "acme-ai") return refuse(400, "group_known");
    if (body.base_url && !/^https?:\/\/\S+$/.test(body.base_url)) return refuse(400, "invalid_address", "Give the address of the provider's API, starting with https://.");
    const base = { id: "openai-compatibility:new:001122334455", reach };
    if (body.key.includes("refused")) return { ...base, ok: false, reason: "key_refused", message: "", ms: 95 };
    if (body.key.includes("nolist")) return { ...base, ok: false, reason: "wrong_format", message: "", ms: 95 };
    const models = body.key.includes("many") ? Array.from({ length: 300 }, (_, i) => ({ name: `vendor-${i % 12}/model-with-a-long-name-${i}` })) : [{ name: "acme-chat" }, { name: "acme-embed" }, { name: "acme-old" }];
    return { ...base, ok: true, models, ms: 900 };
  },
  "POST /providers": asks(() => ok),
  "POST /providers/replace": asks(() => ok),
  "POST /providers/change": () => ({ ...ok, account: null }),
  "POST /providers/status": () => ok,
  "POST /providers/remove": asks(({ body }) => (body.confirm_name === body.name ? ok : refuse(400, "name_mismatch"))),

  "GET /usage/forecast": ({ flags }) => ({
    at: ago(0),
    forecasts: all(flags).flatMap((a) =>
      a.limits.map((l: any) => ({
        account: a.id,
        account_name: a.name,
        provider: a.provider,
        window: l.window,
        used_percent: l.used_percent,
        seen_at: ago(2),
        resets_at: l.resets_at,
        ...(a.name === "claude-client" && l.window === "7d" ? { state: "runs_out", runs_out_at: ahead(140), percent_per_hour: 2.1 } : { state: "lasts" }),
      })),
    ),
  }),
  "GET /usage/limits": ({ query, flags }) => {
    const only = query.get("account");
    return {
      columns: ["time", "used_percent", "resets_at"],
      timezone: "UTC",
      limits: all(flags)
        .filter((a) => a.limits.length && (!only || a.id === only))
        .slice(0, 20)
        .map((a) => ({
          account: a.id,
          account_name: a.name,
          provider: a.provider,
          window: "7d",
          points: Array.from({ length: 35 }, (_, i) => {
            const at = Date.parse(`${dayOf(new Date(now().getTime() - (34 - i) * day * 60_000))}T12:00:00Z`) / 1000;
            return [at, [11, 31, 46, 58, 80, 94, 100][i % 7]! - (i % 4), at + 86400];
          }),
        })),
    };
  },
  "GET /models": ({ flags }) => {
    const list = all(flags);
    const ids = new Map<string, { id: string; name: string; accounts: unknown[] }>();
    for (const a of list) {
      const own: [string, string][] = a.kind === "plan" ? (modelNames[a.provider] ?? []) : a.models.filter((m: any) => m.on).map((m: any) => [m.alias, m.name]);
      for (const [id, name] of own) {
        const one = ids.get(id) ?? { id, name, accounts: [] };
        for (const account of a.account_ids) one.accounts.push({ id: account, name: a.name, provider: a.provider, asked_as: [id], enabled: a.enabled });
        ids.set(id, one);
      }
    }
    return { models: [...ids.values()].map((m) => ({ ...m, other_names: other[m.id] ? [other[m.id]] : [], keys: usersOf((m.accounts[0] as any).id).consumers })), consumer: "" };
  },
  "GET /audit": () => ({
    enabled: true,
    missed: 0,
    entries: [
      { time: ago(21 * day), person: "Alex", method: "PATCH", route: "/v8/management/credentials/fields", target: "claude-client.json", status: 200, result: "ok" },
      { time: ago(25 * day), person: "Alex", method: "PATCH", route: "/v8/management/credentials/status", target: "claude-client.json", detail: "enabled", status: 200, result: "ok" },
      { time: ago(88 * day), person: "Alex", method: "POST", route: "/v8/management/oauth/auth-url", target: "claude-client.json", status: 200, result: "ok" },
      { time: ago(23 * day), person: "Alex", method: "POST", route: "/v8/management/providers", target: "acme-ai", status: 200, result: "ok" },
    ],
  }),
};
