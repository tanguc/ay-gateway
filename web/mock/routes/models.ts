import { accountList, bought, keys, pools, routed } from "../data";
import { asks, refuse, type Routes } from "../lib";

type Settings = { priority: number | null; weight: number | null; note: string; prefix: string; proxy: string; excluded_models: string[]; odd_aliases: boolean; aliases: { name: string; alias: string; fork: boolean }[] };

const claude = ["claude-personal.json", "claude-work.json", "claude-client.json"];
const codex = ["codex-work.json", "codex-personal.json"];
const alias = (name: string, other: string) => ({ name, alias: other, fork: true });

const catalog = [
  { id: "claude-opus-5-6", name: "Opus 5.6", on: claude },
  { id: "claude-sonnet-5-6", name: "Sonnet 5.6", on: ["claude-personal.json", "copilot-work.json", "claude-work.json", "claude-client.json"] },
  { id: "claude-haiku-5-5", name: "Haiku 5.5", on: claude },
  { id: "gpt-6-luna", name: "GPT-6 Luna", on: [...codex, "copilot-work.json"] },
  { id: "gpt-6-luna-mini", name: "GPT-6 Luna mini", on: codex },
  { id: "acme-chat", name: "acme-chat", on: [bought] },
  { id: "acme-embed", name: "acme-embed", on: [bought] },
];

const fresh = (id: string): Settings => ({
  priority: routed[id]?.priority ?? null,
  weight: routed[id]?.weight ?? null,
  note: "",
  prefix: "",
  proxy: "",
  excluded_models: id === "claude-client.json" ? ["claude-haiku-*"] : [],
  odd_aliases: false,
  aliases: [
    ...(claude.includes(id) ? [alias("claude-opus-5-6", "smart"), alias("claude-sonnet-5-6", "default"), alias("claude-haiku-5-5", "fast")] : []),
    ...(codex.includes(id) ? [alias("gpt-6-luna-mini", "small")] : []),
  ],
});
export const settings = new Map(accountList().filter((a) => a.kind === "plan").map((a) => [a.id, fresh(a.id)]));

const covers = (pattern: string, id: string) => (pattern.endsWith("*") ? id.startsWith(pattern.slice(0, -1)) : pattern === id);
export const offers = (account: string, model: string) =>
  !!catalog.find((m) => m.id === model || otherNames(m.id).includes(model))?.on.includes(account) && !settings.get(account)?.excluded_models.some((p) => covers(p, model));
const otherNames = (id: string) => [...new Set([...settings.values()].flatMap((s) => s.aliases.filter((a) => a.name === id).map((a) => a.alias)))];

export const unnamed = ["unnamed:86f4aa10", "unnamed:1f4e77d0"];
/** the accounts of a key. One without a name has those of the main group */
export const accountsOfKey = (name: string) =>
  unnamed.includes(name) ? accountList().flatMap((a) => a.account_ids).filter((id) => !["claude-work.json", "claude-client.json"].includes(id)) : keys.find((k) => k.name === name)?.accounts;

function models(consumer: string | null, many: boolean) {
  const list = accountList();
  const allowed = consumer ? accountsOfKey(consumer) : undefined;
  const rules = keys.find((k) => k.name === consumer)?.rules?.models as string[] | undefined;
  const out = catalog.flatMap((m) => {
    const on = m.on.filter((id) => offers(id, m.id) && (!consumer || allowed?.includes(id)));
    if (!on.length || (rules && !rules.includes(m.id))) return [];
    return [
      {
        id: m.id,
        name: m.name,
        other_names: otherNames(m.id),
        accounts: on.map((id) => {
          const a = list.find((one) => one.account_ids.includes(id))!;
          return { id, name: a.name, provider: a.provider, asked_as: [m.id, ...otherNames(m.id)], enabled: a.enabled };
        }),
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
    return { models: models(consumer, flags.has("many")), consumer: consumer ?? "" };
  },
  "GET /accounts/settings": ({ query }) => settings.get(query.get("name") ?? "") ?? refuse(404, "account_gone", "This account is no longer on the gateway."),
  "POST /accounts/settings": asks(({ body }) => {
    const now = settings.get(body.name);
    if (!now) return refuse(404, "account_gone", "This account is no longer on the gateway.");
    if (body.name === "codex-personal.json" && body.aliases) return refuse(409, "unsupported_config", "The model names in this login file are in a form the page cannot change.");
    const { name: _, admin_key: __, ...fields } = body;
    if (!Object.keys(fields).length) return refuse(400, "nothing_changed");
    Object.assign(now, fields);
    routed[body.name] = { priority: now.priority, weight: now.weight };
    return { status: "ok" };
  }),
};

export const poolOf = (name: string) => pools.find((p) => p.name === keys.find((k) => k.name === name)?.pool);
