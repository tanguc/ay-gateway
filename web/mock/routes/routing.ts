import { accountList, settings } from "../data";
import { ahead, refuse, type Routes } from "../lib";
import { accountsOfKey, offers, poolOf } from "./models";
import { rules } from "./settings";

function answers(key: string, model: string) {
  const mine = accountsOfKey(key);
  if (!mine) return refuse(404, "not_found");
  const accounts = accountList().flatMap((a) =>
    a.account_ids.map((id) => {
      const reasons: { reason: string; until?: string }[] = [];
      if (!mine.includes(id)) reasons.push({ reason: poolOf(key) ? "not_in_pool" : "not_in_accounts" });
      if (a.state === "needs_sign_in") reasons.push({ reason: "needs_sign_in" });
      if (!offers(id, model)) reasons.push({ reason: settings.get(id)?.excluded_models.length && model.includes("haiku") ? "model_left_out" : "model_not_offered" });
      return { id, name: a.name, provider: a.provider, answers: false, reachable: mine.includes(id), reasons, rank: a.priority };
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
  "GET /routing/answers": ({ query }) => answers(query.get("consumer") ?? "", query.get("model") ?? ""),
};
