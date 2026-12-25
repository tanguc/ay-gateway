import { accountList, keys } from "../data";
import { dayOf, now, offset, refuse, rng, type Routes, startOf } from "../lib";

type Cell = Record<string, number>;
const fields = ["requests", "failed", "refused", "input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens", "other_tokens", "cost", "unpriced_requests"];
const empty = (): Cell => Object.fromEntries(fields.map((f) => [f, 0]));
const add = (a: Cell, b: Cell) => {
  for (const f of fields) a[f]! += b[f]!;
};

// how busy an hour is, of today so far and of a whole day
const soFar = [1, 0.4, 3.2, 0.3, 0.2, 0.2, 0.5, 2, 6, 10, 12, 11, 5, 8, 12, 13, 5];
const whole = [1.4, 0.5, 3, 0.3, 0.2, 0.2, 0.4, 1.6, 5, 8, 11, 10, 6, 8, 11, 12, 11, 9, 5, 3, 5, 6, 4, 2];
const total = (list: number[]) => list.reduce((a, b) => a + b, 0);

/** What a key did in an hour, the same at every question */
function cell(key: number, at: Date): Cell {
  const k = keys[key]!;
  const today = dayOf(now());
  const day = dayOf(at);
  if (at > now()) return empty();
  const hour = Math.round((at.getTime() - startOf(day).getTime()) / 3600_000);
  const seed = Math.floor(at.getTime() / 3600_000) * 31 + key;
  const back = Math.round((startOf(today).getTime() - startOf(day).getTime()) / 86_400_000);
  if (back > k.created) return empty();
  const shape = day === today ? soFar : whole;
  const size = day === today ? 1 : 1.3 * (0.6 + 0.8 * rng(back * 7 + key)());
  const part = ((shape[hour] ?? 0) / total(shape)) * size * (0.75 + rng(seed)() * 0.5);
  const n = (value: number, i: number) => Math.floor(value * part + rng(seed + i * 977)());
  const text = k.tokens * 1e6;
  const requests = n(k.requests, 1);
  // refusals and failures come in the afternoon
  const late = hour >= 13 && hour <= 16 ? 5 : 0;
  return {
    requests,
    failed: Math.min(requests, k.failed ? n(k.failed * late * 0.6, 2) : 0),
    refused: k.refused ? n(k.refused * late * 0.6, 3) : 0,
    input_tokens: n(text * 0.45, 4),
    output_tokens: n(text * 0.2, 5),
    cache_write_tokens: n(text * 0.35, 6),
    cache_read_tokens: n(text * 4.2, 7),
    other_tokens: 0,
    cost: k.cost * part,
    unpriced_requests: k.cost ? 0 : requests,
  };
}

const show = ({ cost = 0, ...rest }: Cell) => ({ ...rest, cost_usd: cost.toFixed(4), cache_savings_usd: (cost * 1.8).toFixed(4), avg_ttft_ms: rest.requests ? 1380 : null, avg_duration_ms: rest.requests ? 8200 : null });
const text = (c: Cell) => c.input_tokens! + c.output_tokens! + c.cache_write_tokens! + c.other_tokens!;

const models = { claude: "claude-sonnet-5-6", codex: "gpt-6-luna", "openai-compatibility": "acme-large-1", copilot: "gpt-6-luna" } as Record<string, string>;

/** What a row is called in each grouping. A key counts for its first account here */
function names(key: number) {
  const k = keys[key]!;
  const account = accountList().find((a) => a.account_ids.includes(k.accounts[0]!))!;
  return { consumer: k.name, app: k.app, app_kind: "sdk", account: account.account_ids[0]!, account_name: account.name, provider: account.provider, model: models[account.provider] ?? "acme-large-1" };
}

function stats(query: URLSearchParams) {
  const time = (raw: string | null, end: boolean) => {
    if (!raw) return end ? new Date(startOf(dayOf(now())).getTime() + 86_400_000) : new Date(startOf(dayOf(now())).getTime() - 6 * 86_400_000);
    if (raw.length === 10) return new Date(startOf(raw).getTime() + (end ? 86_400_000 : 0));
    return new Date(raw);
  };
  const [from, to] = [time(query.get("from"), false), time(query.get("to"), true)];
  if (!(from < to)) return refuse(400, "invalid_period", "from must be before to");
  const bucket = query.get("bucket") ?? "";
  if (bucket === "hour" && now().getTime() - from.getTime() > 9 * 86_400_000) return refuse(400, "hours_gone", "Hours are kept for 8 days.");
  const by = (query.get("group_by") ?? "").split(",").filter(Boolean) as (keyof ReturnType<typeof names>)[];
  const label = (at: Date) => (bucket === "day" ? dayOf(at) : at.toISOString().replace(".000Z", "Z"));

  const buckets: string[] = [];
  const all = { sum: empty(), series: [] as Cell[] };
  const groups = new Map<string, { names: ReturnType<typeof names>; sum: Cell; series: Cell[] }>();
  const asked = keys.map((_, i) => ({ i, names: names(i) })).filter(({ names }) => (["consumer", "app", "account", "model", "provider"] as const).every((f) => !query.has(f) || query.getAll(f).includes(names[f])));

  for (let at = new Date(Math.floor(from.getTime() / 3600_000) * 3600_000); at < to; at = new Date(at.getTime() + 3600_000)) {
    if (bucket && buckets.at(-1) !== label(at)) {
      buckets.push(label(at));
      all.series.push(empty());
      for (const g of groups.values()) g.series.push(empty());
    }
    for (const { i, names } of asked) {
      const c = cell(i, at);
      add(all.sum, c);
      if (bucket) add(all.series.at(-1)!, c);
      if (!by.length) continue;
      const id = by.map((f) => names[f]).join(" ");
      let g = groups.get(id);
      if (!g) {
        g = { names, sum: empty(), series: buckets.map(empty) };
        groups.set(id, g);
      }
      add(g.sum, c);
      if (bucket) add(g.series.at(-1)!, c);
    }
  }
  const flip = (list: Cell[]) => Object.fromEntries(fields.filter((f) => f !== "cost").map((f) => [f, list.map((c) => c[f]!)]).concat([["cost_usd", list.map((c) => c.cost!.toFixed(4)) as never]]));
  const order = query.get("order") ?? "tokens";
  const ranked = [...groups.values()].sort((a, b) => (order === "tokens" ? text(b.sum) - text(a.sum) : b.sum[order]! - a.sum[order]!));
  const top = Number(query.get("top")) || 10;
  const rest = ranked.slice(top).reduce((sum, g) => (add(sum, g.sum), sum), empty());
  return {
    from: from.toISOString(),
    to: to.toISOString(),
    bucket,
    timezone: bucket === "hour" || bucket === "minute" ? "UTC" : "CET",
    utc_offset: bucket === "hour" || bucket === "minute" ? "+00:00" : offset,
    group_by: by,
    order,
    totals: show(all.sum),
    ...(bucket && { buckets, series: flip(all.series) }),
    groups: ranked.slice(0, top).map((g) => ({
      ...Object.fromEntries(by.flatMap((f) => (f === "account" ? [["account", g.names.account], ["account_name", g.names.account_name], ["provider", g.names.provider], ["account_ref", Bun.hash(g.names.account).toString(16)]] : [[f, g.names[f]]]))),
      ...show(g.sum),
      ...(bucket && { series: flip(g.series) }),
    })),
    ...(ranked.length > top && { rest: { groups: ranked.length - top, ...show(rest) } }),
    hours_since: new Date(now().getTime() - 8 * 86_400_000).toISOString(),
    recording: true,
    persistent: true,
    unreadable: [],
    access: "all",
    cost_basis: "api_list_price",
  };
}

const recent = { seconds: 300, requests: 31, failed: 1, refused: 1, input_tokens: 160_000, output_tokens: 60_000, cache_read_tokens: 1_400_000, cache_write_tokens: 120_000, other_tokens: 0, cost_usd: "0.77" };

function live() {
  const stats1 = stats(new URLSearchParams({ from: dayOf(now()), to: dayOf(now()) }));
  const today = "totals" in stats1 ? stats1.totals : {};
  const say = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  let timer: ReturnType<typeof setInterval>;
  const stream = new ReadableStream({
    start(to) {
      const first = { at: now().toISOString(), day: dayOf(now()), timezone: offset, full: true, access: "all", totals: { today, recent, models: [] }, sets: [], accounts: [] };
      to.enqueue(say("usage", first));
      let n = 0;
      timer = setInterval(() => {
        // a fixed time is for screenshots, so the numbers stand still too
        if (process.env.MOCK_NOW) return to.enqueue(": alive\n\n");
        n++;
        to.enqueue(say("usage", { at: now().toISOString(), day: dayOf(now()), timezone: offset, access: "all", totals: { today, recent: { ...recent, requests: 31 + (n % 7) }, models: [] } }));
      }, 3000);
    },
    cancel: () => clearInterval(timer),
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" } });
}

export const routes: Routes = {
  "GET /usage/stats": ({ query }) => stats(query),
  "GET /usage/live": () => live(),
};
