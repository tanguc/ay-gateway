import { keys, pools } from "../data";
import { ago, asks, noOwner, refuse, type Routes } from "../lib";

// Besides the flags of the server: `share` for shares, `next` for going on with
// another model, `shared` for a pool with keys this person can't see, `lost` for
// a key whose pool is gone, `many` for 60 pools. The recruiter does not see
// accounts and gets how many a pool has

const usedBy = (name: string) => keys.filter((k) => k.pool === name).map((k) => k.name);

type Row = { name: string; note: string; order: string; accounts: string[] };

function view(p: Row, flags: Set<string>) {
  const share = flags.has("share");
  const named = !flags.has("recruiter");
  return {
    name: p.name,
    note: p.note,
    order: share ? "by-share" : p.order,
    accounts: p.accounts.map((id, i) => ({ id: named ? id : "", share: share ? (i ? 30 : 70) : null, present: !id.startsWith("gone"), ...(named && { provider: id.split(/[-:]/)[0], kind: id.includes(":") ? "bought_key" : "plan" }) })),
    next_models: flags.has("next") ? { on: true, models: ["gpt-6-luna"] } : { on: false, models: [] },
    used_by: usedBy(p.name),
    differ: flags.has("lost") ? usedBy(p.name).slice(0, 1) : [],
    undo: { at: ago(40) },
    shared: flags.has("shared"),
  };
}

function list(flags: Set<string>) {
  const all: Row[] = [...pools, { name: "spare", note: "", order: "in-turn", accounts: ["codex-work.json", "gone-away.json"] }];
  const out = flags.has("many") ? [...all, ...Array.from({ length: 60 }, (_, i) => ({ name: `team-${i}-with-a-name-as-long-as-the-gateway-takes-them-at-all`, note: i % 2 ? "" : "A long note. ".repeat(12), order: "in-turn", accounts: Array.from({ length: 30 }, (_, j) => `many-${i + j}.json`) }))] : flags.has("lost") ? all : all.slice(0, 3);
  return out.map((p) => view(p, flags));
}

// askon: Ask AI answers with family-app, which uses the pool home
const askOnly = (pool: string, flags: Set<string>) =>
  pool === "home" && flags.has("askon") && noOwner(flags) ? refuse(409, "ask_key_owner_only", "The key Ask AI answers with uses this pool, so only an owner or the admin key changes or removes it.") : null;

export const routes: Routes = {
  "GET /pools": ({ flags }) => (flags.has("empty") ? { pools: [], keys_without_pool: [] } : { pools: list(flags), keys_without_pool: flags.has("lost") ? ["photo-tagger"] : [] }),
  "POST /pools": ({ body, flags }) => {
    if (!/^[a-z0-9][a-z0-9_-]{0,62}$/.test(body.name)) return refuse(400, "invalid_name");
    if (list(flags).some((p) => p.name === body.name)) return refuse(409, "name_in_use");
    return { status: "ok", name: body.name, consumers_changed: [], pool: view({ ...body, note: body.note ?? "", accounts: body.accounts.map((a: any) => a.id ?? a) }, new Set()) };
  },
  "PATCH /pools/:name": ({ params, body, flags }) => {
    if (askOnly(params.name!, flags)) return askOnly(params.name!, flags);
    const old = list(flags).find((p) => p.name === params.name);
    if (!old) return refuse(404, "not_found");
    return { status: "ok", name: body.name ?? old.name, consumers_changed: old.used_by, pool: { ...old, ...body } };
  },
  "POST /pools/:name/remove": asks(({ params, flags }) => {
    if (askOnly(params.name!, flags)) return askOnly(params.name!, flags);
    const used = usedBy(params.name!);
    return used.length ? refuse(409, "pool_in_use", "Keys use it.", { consumers: used }) : { status: "ok", name: params.name };
  }),
  "POST /pools/:name/undo": ({ params, flags }) => {
    if (askOnly(params.name!, flags)) return askOnly(params.name!, flags);
    if (flags.has("undoold")) return refuse(409, "undo_expired", "This change is more than 7 days old.");
    const old = list(flags).find((p) => p.name === params.name);
    return old ? { status: "ok", name: old.name, consumers_changed: old.used_by, pool: old } : refuse(404, "not_found");
  },
};
