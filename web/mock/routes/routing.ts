import { type Changed, changed } from "../data";
import { ahead, refuse, type Routes } from "../lib";
import { all } from "./accounts";
import { accountsOfKey, keyOf, offers } from "./models";

function answers(flags: Set<string>, now: Changed, key: string, model: string) {
  const { settings, rules } = now;
  const mine = accountsOfKey(key);
  if (!mine) return refuse(404, "not_found");
  const accounts = all(flags).flatMap((a) =>
    a.account_ids.map((id: string) => {
      const reasons: { reason: string; until?: string }[] = [];
      if (!mine.includes(id)) reasons.push({ reason: "not_in_accounts" });
      if (a.state === "needs_sign_in") reasons.push({ reason: "needs_sign_in" });
      if (a.state === "plan_ended") reasons.push({ reason: "plan_ended", until: a.until });
      if (!offers(now, id, model)) reasons.push({ reason: settings.get(id)?.excluded_models.length && model.includes("haiku") ? "model_left_out" : "model_not_offered" });
      return { id, name: a.name, provider: a.provider, answers: false, reachable: mine.includes(id), reasons, rank: a.priority };
    }),
  );
  const free = accounts.filter((a) => !a.reasons.length);
  const own = keyOf(key)?.order;
  // the order of a key goes by its list
  if (own) for (const a of free) a.rank = own === "fill-first" ? -mine.indexOf(a.id) : 0;
  const best = Math.max(...free.map((a) => a.rank));
  let first = true;
  for (const a of free) {
    a.answers = a.rank === best && (first || (own ?? rules["routing.strategy"]) !== "fill-first");
    if (a.answers) first = false;
    else a.reasons.push({ reason: "lower_priority" });
  }
  const names = accounts.filter((a) => a.answers).map((a) => a.id);
  return {
    consumer: key,
    model,
    result: names.length > 1 ? "one_of" : names.length ? "one" : "nobody",
    answers: names,
    accounts: accounts.map(({ rank: _, ...a }) => a),
    strategy: own ?? rules["routing.strategy"],
    conversations_stay: true,
    ...(!names.length && { error_code: "auth_unavailable", retry_after_seconds: 0 }),
    until: ahead(60),
  };
}

export const routes: Routes = {
  "GET /routing/answers": ({ query, flags }) => answers(flags, changed(flags), query.get("consumer") ?? "", query.get("model") ?? ""),
};
