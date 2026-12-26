import { accountList, keys, nameless, notes, unnamed } from "../data";
import { ago, ahead, type Ctx, dayOf, now, offset, readsNames, refuse, rng, type Routes, seesNoAccounts, startOf } from "../lib";
import { lineWithoutHost, unnamedLine } from "../unnamed";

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

const cells = new Map<string, Cell>();

/** What a key did in an hour, the same at every question */
function cell(key: number, at: Date): Cell {
  const id = `${key} ${at.getTime()} ${Math.floor(now().getTime() / 3600_000)}`;
  let known = cells.get(id);
  if (!known) cells.set(id, (known = counted(key, at)));
  return known;
}

function counted(key: number, at: Date): Cell {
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

// hours at work and sessions on a busy day, the same at every question
function work(key: number, day: string) {
  const k = keys[key]!;
  const busy = rng(key * 131 + Math.round(startOf(day).getTime() / 86_400_000));
  const back = Math.round((startOf(dayOf(now())).getTime() - startOf(day).getTime()) / 86_400_000);
  if (back > k.created || !k.requests || busy() < 0.12) return [0, 0] as const;
  const most = Math.min(9, 1 + k.requests / 90);
  const seconds = Math.round(most * (0.4 + busy() * 0.8) * (back ? 1 : 0.5) * 3600);
  return [seconds, 1 + Math.floor(busy() * 6)] as const;
}

/** ?mock=many: more rows than the gateway sends at once, and names nobody would pick */
const manyNames = Array.from({ length: 199 }, (_, i) => (i % 25 === 3 ? `a-key-with-a-very-long-name-that-somebody-typed-without-a-break-${i}` : i % 25 === 7 ? `<b>${i}</b> "çalışma" 日本語 & co` : `service-${i}`));

function stats(query: URLSearchParams, many = false) {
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
  const restSeries = buckets.map((_, i) => ranked.slice(top).reduce((sum, g) => (add(sum, g.series[i]!), sum), empty()));
  const active = query.get("activity") === "1" && bucket === "day";
  const worked = (g: { names: ReturnType<typeof names> }) => {
    const days = buckets.map((day) => {
      const mine = asked.filter((one) => by.every((f) => one.names[f] === g.names[f])).map((one) => work(one.i, day));
      return [Math.max(0, ...mine.map((m) => m[0])), mine.reduce((n, m) => n + m[1], 0)] as const;
    });
    return { seconds: days.map((d) => d[0]), sessions: days.map((d) => d[1]) };
  };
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
      ...(bucket && { series: { ...flip(g.series), ...(active && { working_seconds: worked(g).seconds, sessions: worked(g).sessions }) } }),
      ...(active && { working_seconds: total(worked(g).seconds), sessions: total(worked(g).sessions) }),
    })).concat(many && top > 100 && ranked[0] ? manyNames.map((name) => ({ [by[0]!]: name, account_name: name, provider: "claude", ...show(ranked[0]!.sum), ...(bucket && { series: flip(ranked[0]!.series) }) }) as never) : []),
    ...((ranked.length > top || many) && by.length && { rest: { groups: many ? 312 : ranked.length - top, ...show(many ? all.sum : rest), ...(bucket && { series: flip(many ? all.series : restSeries) }) } }),
    hours_since: new Date(now().getTime() - 8 * 86_400_000).toISOString(),
    recording: true,
    persistent: true,
    unreadable: [],
    access: "all",
    cost_basis: "api_list_price",
  };
}

const nothing = { requests: 0, failed: 0, refused: 0, input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, other_tokens: 0, cost_usd: "0", unpriced_requests: 0 };
const recent = { seconds: 300, requests: 31, failed: 1, refused: 1, input_tokens: 54_000, output_tokens: 24_000, cache_read_tokens: 1_400_000, cache_write_tokens: 262_000, other_tokens: 0, cost_usd: "0.77", unpriced_requests: 4 };
const part = (n: number) => ({ ...nothing, requests: n, input_tokens: n * 1700, output_tokens: n * 800, cache_write_tokens: n * 8500, cost_usd: (n * 0.025).toFixed(4) });

/**
 * Flags: quiet (nothing in the last minutes), stopped (the right is gone), full
 * (too many people watch), lost (the line drops and doesn't come back), many
 * (500 accounts and a thousand events a second)
 */
let lines = 0;
function live({ flags }: Ctx) {
  if (flags.has("full")) return refuse(429, "too_many_streams", "Too many live views are open.");
  if (flags.has("lost") && lines++ > 0) return refuse(503, "shutting_down", "The gateway stops.");
  const day = dayOf(now());
  const asked = (by: string) => new URLSearchParams({ from: day, to: day, group_by: by, top: "200" });
  const today = (by: string) => stats(asked(by)) as { totals: object; groups: Record<string, unknown>[] };
  const quiet = flags.has("quiet");
  const some = [14, 8, 4, 4, 1, 0, 0];
  const row = (g: Record<string, unknown>, i: number) => ({ today: g, recent: part(quiet ? 0 : (some[i] ?? 0)) });
  const all = today("account");
  const accounts: Record<string, unknown>[] = all.groups.map((g, i) => ({ account_ref: g.account_ref, account_name: g.account_name, provider: g.provider, models: [], ...row(g, i) }));
  if (flags.has("many")) for (let i = 0; i < 500; i++) accounts.push({ account_ref: `ref-${i}`, account_name: i % 9 ? `account-${i}@example.com` : `a-very-long-account-name-without-any-break-in-it-${i}@subsidiary.example.com`, provider: "claude", models: [], today: part(500 - i), recent: part(i % 7) });
  // the same keys as under Today
  const used: Record<string, unknown>[] = flags.has("nameless") || flags.has("labelled") ? withoutName(asked("consumer")).groups : today("consumer").groups;
  const late = quiet ? -1 : used.findIndex((g) => g.refused);
  const consumers: Record<string, unknown>[] = used.map((g, i) => ({ consumer: g.consumer, today: g, recent: { ...part(quiet ? 0 : (some[i] ?? 0)), refused: i === late ? recent.refused : 0 } }));
  if (flags.has("many")) for (const [i, name] of [...manyNames, "acme-ci#1", "scope:acme", "other:no-key"].entries()) consumers.push({ consumer: name, today: { ...part(500 - i), refused: i % 11 ? 0 : i + 1 }, recent: part(i % 7) });
  if (seesNoAccounts(flags)) accounts.splice(0, accounts.length, ...accounts.map(readsNames(flags) ? lineWithoutHost : unnamedLine));
  const totals = { today: all.totals, recent: quiet ? { seconds: 300, ...nothing } : recent, models: today("model").groups.map((g, i) => ({ model: g.model, ...row(g, i) })) };
  const say = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  let timer: ReturnType<typeof setInterval>;
  const stream = new ReadableStream({
    start(to) {
      const same = { day, timezone: offset, access: "all" };
      to.enqueue(say("usage", { at: now().toISOString(), ...same, full: true, totals, sets: [], accounts, consumers }));
      if (flags.has("stopped")) return to.enqueue(say("end", { reason: "no_right" })), to.close();
      if (flags.has("lost")) return to.close();
      let n = 0;
      const next = () => {
        n++;
        const turn = (list: Record<string, unknown>[]) => (flags.has("many") ? [{ ...list[n % list.length]!, recent: part(n % 40) }] : []);
        to.enqueue(say("usage", { at: now().toISOString(), ...same, totals: { today: all.totals, recent: { ...recent, requests: 31 + (n % 7) }, models: [] }, accounts: turn(accounts), consumers: turn(consumers) }));
      };
      timer = setInterval(
        () => {
          if (flags.has("many")) for (let i = 0; i < 50; i++) next();
          // a fixed time is for screenshots, so the numbers stand still too
          else if (process.env.MOCK_NOW) to.enqueue(": alive\n\n");
          else next();
        },
        flags.has("many") ? 50 : 3000,
      );
    },
    cancel: () => clearInterval(timer),
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" } });
}

/** 35 days of a limit: it fills up and starts again. now is what the account list says */
function points(seed: number, every: number, busy: number, usedNow: number) {
  const dice = rng(seed);
  const end = now().getTime() / 1000;
  const out: [number, number, number][] = [];
  let reset = end - 35 * 86_400 + every * dice();
  let used = 0;
  for (let at = end - 35 * 86_400; at < end - 3600; at += 3 * 3600) {
    if (at >= reset) {
      reset += every * Math.ceil((at - reset + 1) / every);
      used = 0;
    }
    const next = Math.min(100, used + dice() * busy);
    if (next !== used) out.push([Math.round(at), Math.round((used = next) * 10) / 10, Math.round(reset)]);
  }
  out.push([Math.round(end - 600), usedNow, Math.round(end + every / 2)]);
  return out;
}

function limitHistory({ flags, query }: Ctx) {
  const only = query.get("account");
  const lines = accountList().flatMap((a, i) =>
    a.limits.map((one) => ({ account: a.account_ids[0]!, account_ref: `ref-${i}`, account_name: a.name, provider: a.provider, window: one.window, points: points(i * 17 + 3, one.window === "5h" ? 5 * 3600 : 7 * 86_400, one.window === "5h" ? 60 : [3, 4, 2, 0, 3.5, 5][i]!, one.used_percent) })),
  );
  if (flags.has("many")) for (let i = 0; i < 500; i++) lines.push({ ...lines[i % 6]!, account: `many-${i}`, account_name: `account-with-a-long-name-${i}@subsidiary.example.com`, points: points(i + 99, 7 * 86_400, 3, i % 100), window: "7d" });
  return { from: "", to: "", timezone: "CET", utc_offset: offset, limits: flags.has("empty") ? [] : lines.filter((line) => !only || line.account === only), recording: true, unreadable: [] };
}

const none = (query: URLSearchParams) => stats(new URLSearchParams([...query.entries(), ["consumer", "nobody"]]));

type Group = Record<string, unknown> & { consumer: string };
/** what every key did between two days, the numbers of /usage/stats */
const perKey = (from: string, to: string) => (stats(new URLSearchParams({ from, to, group_by: "consumer", top: "1000" })) as unknown as { groups: Group[] }).groups;
// the gateway's own key, which has no name, is used a little
const part36 = (g: Group) => Object.fromEntries(Object.entries(g).map(([field, value]) => [field, typeof value === "number" ? Math.round(value * 0.36) : value]));

/** the key without a name does what family-app does otherwise */
function withoutName(query: URLSearchParams) {
  const asked = new URLSearchParams([...query].map(([k, v]) => [k, k === "consumer" && v === nameless ? "family-app" : v]));
  return JSON.parse(JSON.stringify(stats(asked)).replaceAll('"consumer":"family-app"', `"consumer":"${nameless}"`));
}

export const routes: Routes = {
  "GET /usage/stats": ({ query, flags }) => (flags.has("empty") ? none(query) : flags.has("nameless") || flags.has("labelled") ? withoutName(query) : stats(query, flags.has("many"))),
  "GET /usage/live": live,
  "GET /usage/limits": limitHistory,
  "GET /usage": ({ query, flags }) => {
    const day = dayOf(now());
    const all = perKey(query.get("from") ?? day, query.get("to") ?? day);
    const bot = all.find((g) => g.consumer === "bot");
    return { totals: [...(flags.has("empty") ? [] : all), ...(bot ? [{ ...part36(bot), consumer: unnamed[0] }] : [])] };
  },
  "GET /usage/apps": ({ query, flags }) => {
    const from = dayOf(new Date(now().getTime() - 29 * 86_400_000));
    const all = flags.has("empty") ? [] : perKey(from, dayOf(now()));
    return {
      from: startOf(from).toISOString(),
      // when the gateway began to note the app of a request
      ...(!flags.has("empty") && { recorded_since: ago(40 * 24 * 60) }),
      apps: all
        .filter((g) => !query.has("consumer") || query.get("consumer") === g.consumer)
        .map((g) => {
          const k = keys.find((one) => one.name === g.consumer)!;
          return { ...g, app: k.app, app_kind: notes[k.name]![1], app_version: notes[k.name]![2], first_seen: ago(14 * 24 * 60), last_seen: ago(k.last ?? 0) };
        }),
    };
  },
  "GET /usage/forecast": ({ flags }) => ({
    at: ago(0),
    forecasts: flags.has("empty")
      ? []
      : accountList().flatMap((a) =>
          a.limits.map((l) => ({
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
};
