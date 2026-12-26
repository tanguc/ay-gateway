import { changed, keys } from "../data";
import { ago, asks, asksIfSet, type Ctx, noOwner, refuse, type Routes } from "../lib";

const kinds: Record<string, object> = {
  "routing.strategy": { kind: "choice", choices: ["round-robin", "weighted-round-robin", "fill-first"] },
  "routing.session-affinity-ttl": { kind: "span" },
  "routing.session-affinity-rebind-on": { kind: "choice" },
  "routing.retry.request-retry": { kind: "int", min: 0, max: 20 },
  "routing.retry.max-retry-credentials": { kind: "int", min: 0, max: 100 },
  "routing.retry.max-retry-interval": { kind: "int", min: 0, max: 3600 },
};
const setting = (path: string, value: unknown) => ({ path, kind: typeof value === "number" ? "int" : typeof value === "boolean" ? "bool" : "choice", min: 0, max: typeof value === "number" ? 10_000 : 0, ...kinds[path], value });
const plugin = (id: string, enabled: boolean, more = {}) => ({ id, registered: true, enabled, effective_enabled: enabled, config_fields: [], metadata: { version: "0.2.1" }, ...more });

const v8 = "/v8/management";
const at = (day: string, time: string) => `${day}T${time}:00+01:00`;
const by = (person: string, method: string, route: string, target: string) => ({ front: "web", person, person_id: "5f0c", method, route: v8 + route, target });
const versions = () => {
  const list = [
    { id: "v5", time: at("2026-12-12", "20:12"), changed_by: by("Alex", "PATCH", "/config", "routing.strategy") },
    { id: "v4", time: at("2026-11-29", "14:02"), changed_by: { ...by("Alex", "PATCH", "/credentials/fields", "claude-client.json"), with_ai: true } },
    { id: "v3", time: at("2026-11-18", "10:30"), changed_by: by("Robin", "PATCH", "/credentials/fields", "copilot-work.json") },
    { id: "v2", time: at("2026-11-02", "09:15"), changed_by: by("Alex", "POST", "/credentials", "claude-personal.json") },
    { id: "v1", time: at("2026-09-14", "11:40"), changed_by: null },
  ];
  return list.map((one, i) => ({ ...one, current: i === 0, replaced_by: list[i - 1]?.changed_by ?? null, replaced_at: list[i - 1]?.time ?? null }));
};
const changes: Record<string, object[]> = {
  v4: [{ path: "routing.strategy", change: "changed" }],
  v3: [
    { path: "routing.strategy", change: "changed", before: "round-robin", after: "fill-first" },
    { path: "routing.session-affinity", change: "changed", before: "true", after: "false" },
    { path: "requests.proxy-url", change: "added" },
  ],
  v2: [
    { path: "routing.strategy", change: "changed" },
    { path: "requests.proxy-url", change: "added" },
    { path: "oauth.excluded-models.copilot[]", change: "removed", count: 2 },
  ],
};
// every version here brings a proxy back, so each is one for owners
const moves = ["api-keys.openai-compatibility[].base-url", "requests.proxy-url"];
// Ask AI answers only with a key of chosen accounts or a pool. asknone: no key is one
const exact = (flags: Set<string>) => (flags.has("asknone") ? [] : keys.filter((k) => k.name !== "phone").map((k) => k.name));
// a browser with the flag `stale` finds the settings changed at its first try
const etagOf = (flags: Set<string>) => (flags.has("stale") ? '"old"' : '"new"');

const askState = (flags: Set<string>) => (flags.has("askoff") || !changed(flags).ask.consumer ? "off" : flags.has("askkey") ? "no_key" : "ready");

const devices = (flags: Set<string>) => {
  const now = flags.has("fresh") ? "requests_only" : flags.has("local") ? "no" : "yes";
  const open = flags.has("opened") ? "yes" : flags.has("closed") ? "no" : now;
  const missing = flags.has("fresh") ? [{ code: "no_address", message: "Set management.people.address in the config file to the address of the gateway." }] : [];
  return { open, now, restart_needed: open !== now, address: flags.has("fresh") ? null : "https://gateway.acme.test", missing, proxy_here: false, this_device: "other" };
};

// norestart: nothing would start the gateway again. A restart of the mock is over after two seconds
const restart = (flags: Set<string>) => {
  const begun = [...flags].find((f) => f.startsWith("restarting:"));
  if (begun && Date.now() - Number(begun.slice(11)) > 2000) flags.delete(begun);
  const code = begun && flags.has(begun) ? "restarting" : flags.has("bad") ? "config_broken" : flags.has("norestart") ? "not_supervised" : "";
  const words: Record<string, string> = { restarting: "A restart has begun.", config_broken: "The gateway would not start again with this config file.", not_supervised: "Nothing would start the gateway again. Restart it on its machine." };
  return { can_restart: !code, why_not: code ? { code, message: words[code] } : null, running_requests: 3, wait_seconds: 25 };
};

export const routes: Routes = {
  "GET /settings/restart": ({ flags }) => restart(flags),
  // never asks for the password
  "POST /settings/restart": ({ flags }) => {
    const now = restart(flags);
    if (now.why_not) return refuse(409, now.why_not.code, now.why_not.message);
    flags.add(`restarting:${Date.now()}`);
    return { status: "ok", running_requests: now.running_requests, wait_seconds: now.wait_seconds };
  },
  "GET /settings": ({ flags }) => ({
    groups: [],
    settings: Object.entries(changed(flags).rules).map(([path, value]) => setting(path, value)),
    plugins_enabled: true,
    plugins: [
      plugin("account-scope", true, { locked: "required" }),
      plugin("logbook", true),
      plugin("archive", false),
      ...(flags.has("many") ? [plugin("a-plugin-with-a-name-that-goes-on-and-on-and-on-and-says-nothing", true, { effective_enabled: false })] : []),
    ],
    fixed: { "management.admin-page": flags.has("local") ? "local" : "remote", "management.confirm-changes": flags.has("always") ? "always" : "dangerous", "server.host": flags.has("local") ? "127.0.0.1" : "", "server.port": 8317 },
  }),
  "POST /settings": asksIfSet(({ body, flags }) => {
    if (flags.has("bad")) return refuse(500, "invalid_config");
    for (const path of Object.keys(body.values ?? {})) if (!(path in changed(flags).rules)) return refuse(400, "unknown_setting", "This setting can't be changed here.");
    Object.assign(changed(flags, true).rules, body.values);
    return { status: "ok" };
  }),
  "POST /plugins": asks(({ body }) => (body.id === "account-scope" ? refuse(409, "plugin_locked") : { status: "ok" })),
  "GET /settings/other-devices": ({ flags }) => devices(flags),
  "POST /settings/other-devices/open": asks(({ flags }) => {
    flags.add("opened");
    return { status: "ok", ...devices(flags) };
  }),
  "POST /settings/other-devices/close": asksIfSet(({ body, flags }) => {
    if (!body.accept_lockout) return refuse(409, "locks_you_out", "This device would lose the back office.");
    flags.delete("opened");
    flags.add("closed");
    return { status: "ok", ...devices(flags) };
  }),
  "GET /settings/admin-key": ({ flags }) => (flags.has("envkey") ? { replaceable: false, reason: "key_from_environment" } : { replaceable: true, reason: "" }),
  "POST /settings/admin-key/replace": asks(() => ({ status: "ok", admin_key: "ayadm_EXAMPLE_7Qm2_only_for_show" })),
  "GET /config-versions": ({ flags }) => {
    if (flags.has("empty")) return { versions: [], kept: 10, stays_as_now: [] };
    const list = versions();
    // the change that came in between
    if (flags.has("changed")) {
      list[0]!.current = false;
      list.unshift({ id: "v6", time: ago(1), current: true, changed_by: by("Robin", "PATCH", "/config", "observability.logs.logs-max-total-size-mb"), replaced_by: null, replaced_at: null });
    }
    return { versions: list, kept: 10, stays_as_now: [] };
  },
  "GET /config-versions/:id": ({ params, flags }: Ctx) => {
    if (params.id === "v1") return refuse(409, "version_damaged", "This version cannot be read.");
    return {
      id: params.id,
      changes: [...(changes[params.id!] ?? []), ...(flags.has("changed") ? [{ path: "observability.logs.logs-max-total-size-mb", change: "changed" }] : [])],
      widens: params.id === "v2" ? ["the models that are left out change, so some may become usable again"] : [],
      stays_as_now: ["access", "management"],
      refused: flags.has("refused") ? { code: "account_lost_its_group", message: "An account would lose its group." } : null,
      owner_only: params.id === "v1" ? [] : moves,
      follows: params.id === "v2" ? [{ account: "api-keys.openai-compatibility[]", consumers: ["team-app"], pools: ["work"], templates: [] }] : [],
      etag: etagOf(flags),
    };
  },
  "POST /config-versions/:id/restore": asks(({ body, flags }) => {
    if (flags.has("stale")) {
      flags.delete("stale");
      flags.add("changed");
      return refuse(409, "config_changed", "The config changed.");
    }
    if (noOwner(flags)) return refuse(403, "owner_only", "this version changes where provider keys and requests go (an address, a proxy or headers), so only an owner can go back to it", { paths: moves });
    return body.etag === etagOf(flags) ? { status: "ok" } : refuse(409, "config_changed", "The config changed.");
  }),
  "GET /ask/settings": ({ flags }) => (flags.has("askoff") || flags.has("asknone") ? { consumer: "", model: "", per_day: 100, state: "off", consumers: exact(flags) } : { ...changed(flags).ask, state: askState(flags), consumers: exact(flags) }),
  "PUT /ask/settings": asks(({ body, flags }) => {
    if (body.consumer && !exact(flags).includes(body.consumer)) return refuse(409, "ask_key_not_exact", "Ask AI answers only with a client key that has a name and uses a pool or accounts chosen one by one.");
    flags.delete("askoff");
    Object.assign(changed(flags, true).ask, body);
    if (!body.consumer) flags.add("askoff");
    return { status: "ok" };
  }),
  "GET /ask/models": ({ query }) => ({ models: query.get("consumer") === "bot" ? ["acme-large-1", "acme-small-1"] : ["claude-opus-5-6", "claude-sonnet-5-6", "gpt-6-luna"] }),
};
