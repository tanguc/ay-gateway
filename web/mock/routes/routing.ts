import { accountList, bought, boughtModels, routed } from "../data";
import { ahead, asks, refuse, type Routes } from "../lib";
import { accountsOfKey, offers, poolOf, settings } from "./models";

const rules: Record<string, unknown> = {
  "routing.strategy": "round-robin",
  "routing.session-affinity": true,
  "routing.session-affinity-ttl": "1h",
  "routing.session-affinity-rebind-on": "any",
  "routing.session-affinity-subagents": true,
  "routing.retry.request-retry": 3,
  "routing.retry.max-retry-credentials": 4,
  "routing.retry.max-retry-interval": 30,
};
const kinds: Record<string, object> = {
  "routing.strategy": { kind: "choice", choices: ["round-robin", "weighted-round-robin", "fill-first"] },
  "routing.session-affinity-ttl": { kind: "span" },
  "routing.retry.request-retry": { kind: "int", min: 0, max: 20 },
  "routing.retry.max-retry-credentials": { kind: "int", min: 0, max: 100 },
  "routing.retry.max-retry-interval": { kind: "int", min: 0, max: 3600 },
};

function answers(key: string, model: string) {
  const mine = accountsOfKey(key);
  if (!mine) return refuse(404, "not_found");
  const accounts = accountList().flatMap((a) =>
    a.account_ids.map((id) => {
      const reasons: { reason: string; until?: string }[] = [];
      if (!mine.includes(id)) reasons.push({ reason: poolOf(key) ? "not_in_pool" : "not_in_accounts" });
      if (a.state === "needs_sign_in") reasons.push({ reason: "needs_sign_in" });
      if (!offers(id, model)) reasons.push({ reason: settings.get(id)?.excluded_models.length && model.includes("haiku") ? "model_left_out" : "model_not_offered" });
      return { id, name: a.name, provider: a.provider, answers: false, reachable: mine.includes(id), reasons, rank: settings.get(id)?.priority ?? 0 };
    }),
  );
  const free = accounts.filter((a) => !a.reasons.length);
  const best = Math.max(...free.map((a) => a.rank));
  let first = true;
  for (const a of free) {
    a.answers = a.rank === best && (first || rules["routing.strategy"] !== "fill-first");
    if (a.answers) first = false;
    else a.reasons.push({ reason: "lower_priority" });
  }
  const names = accounts.filter((a) => a.answers).map((a) => a.id);
  const pool = poolOf(key);
  return {
    consumer: key,
    model,
    result: names.length > 1 ? "one_of" : names.length ? "one" : "nobody",
    answers: names,
    accounts: accounts.map(({ rank: _, ...a }) => a),
    strategy: pool?.order === "fill-first" ? "fill-first" : rules["routing.strategy"],
    conversations_stay: true,
    ...(pool && { pool: pool.name }),
    ...(!names.length && { error_code: "auth_unavailable", retry_after_seconds: 0 }),
    until: ahead(60),
  };
}

export const routes: Routes = {
  "GET /settings": () => ({ settings: Object.entries(rules).map(([path, value]) => ({ path, kind: typeof value === "boolean" ? "bool" : "choice", ...kinds[path], value })) }),
  "POST /providers/change": asks(({ body }) => {
    if (body.group !== 0 || body.name !== "acme-ai") return refuse(409, "key_moved", "The list has changed. Read it again.");
    for (const { name, on } of body.models ?? []) {
      const line = boughtModels.find((m) => (m.alias || m.name) === name);
      if (!line) return refuse(400, "unknown_model", "The account has no model of this name.");
      line.on = on;
    }
    if (body.priority !== undefined) routed[bought] = { priority: body.priority };
    return { status: "ok", applied: true };
  }),
  "POST /settings": asks(({ body }) => {
    for (const [path, value] of Object.entries(body.values ?? {})) {
      if (!(path in rules)) return refuse(400, "unknown_setting", "This setting can't be changed here.");
      rules[path] = value;
    }
    return { status: "ok" };
  }),
  "GET /routing/answers": ({ query }) => answers(query.get("consumer") ?? "", query.get("model") ?? ""),
};
