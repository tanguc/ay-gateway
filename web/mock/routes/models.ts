import { accountList, bought, type Changed, catalog, changed, keys, pools, second, unnamed } from "../data";
import { refuse, type Routes } from "../lib";

const covers = (pattern: string, id: string) => (pattern.endsWith("*") ? id.startsWith(pattern.slice(0, -1)) : pattern === id);
export const offers = (now: Changed, account: string, model: string) =>
  !!catalog.find((m) => m.id === model || otherNames(now, m.id).includes(model))?.on.includes(account) &&
  !now.settings.get(account)?.excluded_models.some((p) => covers(p, model)) &&
  !([bought, second].includes(account) && now.boughtModels.some((m) => m.name === model && !m.on));
const otherNames = (now: Changed, id: string) => [...new Set([...now.settings.values()].flatMap((s) => s.aliases.filter((a) => a.name === id).map((a) => a.alias)))];

/** the accounts of a key. One without a name has those of the main group */
export const accountsOfKey = (name: string) =>
  unnamed.includes(name) ? accountList().filter((a) => a.scope === "main").flatMap((a) => a.account_ids) : keys.find((k) => k.name === name)?.accounts;

function models(now: Changed, consumer: string | null, many: boolean) {
  const list = accountList(now);
  const allowed = consumer ? accountsOfKey(consumer) : undefined;
  const rules = keys.find((k) => k.name === consumer)?.rules?.models as string[] | undefined;
  const tells = (id: string) => {
    const a = list.find((one) => one.account_ids.includes(id))!;
    return { id, name: a.name, provider: a.provider, enabled: a.enabled };
  };
  const out = catalog.flatMap((m) => {
    // an account that is off as a whole is in neither list
    const could = m.on.filter((id) => tells(id).enabled || offers(now, id, m.id));
    const on = could.filter((id) => offers(now, id, m.id) && (!consumer || allowed?.includes(id)));
    const left = could.filter((id) => !on.includes(id) && tells(id).enabled);
    // what a key gets has no model that is off
    if ((!on.length && (consumer || !left.length)) || (rules && !rules.includes(m.id))) return [];
    return [
      {
        id: m.id,
        name: m.name,
        other_names: otherNames(now, m.id),
        accounts: on.map((id) => ({ ...tells(id), asked_as: [m.id, ...now.settings.get(id)?.aliases.filter((a) => a.name === m.id).map((a) => a.alias) ?? []] })),
        ...(!consumer && { left_out: left.map((id) => ({ id, name: tells(id).name, provider: tells(id).provider })), ...(!on.length && { off: true }) }),
        keys: [...keys.map((k) => k.name), ...unnamed].filter((k) => accountsOfKey(k)?.some((id) => on.includes(id))),
      },
    ];
  });
  if (many) {
    const accounts = Array.from({ length: 500 }, (_, i) => ({ id: `many-${i}.json`, name: `a-long-account-name-without-a-break-${i}@subsidiary.example.com`, provider: "claude", asked_as: [], enabled: i % 5 > 0 }));
    for (let i = 0; i < 500; i++) {
      const id = i % 11 ? `vendor/model-${i}` : `vendor/a-model-with-a-very-long-name-and-no-space-at-all-${i}-<b>çalışma</b>-日本語`;
      out.push({ id, name: id, other_names: i % 3 ? [] : [`other-${i}`, `a-second-and-rather-long-other-name-${i}`], accounts: i % 7 ? accounts.slice(0, 1 + (i % 9)) : accounts, keys: Array.from({ length: i }, (_, k) => `service-${k}`) });
    }
  }
  return out;
}

export const routes: Routes = {
  "GET /models": ({ query, flags }) => {
    const consumer = query.get("consumer");
    if (flags.has("empty")) return { models: [], consumer: consumer ?? "" };
    if (consumer && !accountsOfKey(consumer)) return refuse(404, "not_found");
    return { models: models(changed(flags), consumer, flags.has("many")), consumer: consumer ?? "" };
  },
};

export const poolOf = (name: string) => pools.find((p) => p.name === keys.find((k) => k.name === name)?.pool);
