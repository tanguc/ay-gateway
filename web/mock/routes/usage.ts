import type { RequestLine } from "../../src/api/live";
import { accountList, keys, nameless, notes, unnamed } from "../data";
import { ago, ahead, type Ctx, dayOf, now, offset, readsNames, refuse, rng, type Routes, seesNoAccounts, startOf } from "../lib";
import { crowd, Requests } from "../live-requests";
import { lineWithoutHost, unnamedLine } from "../unnamed";
import { all as accounts } from "./accounts";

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

/** Claude keys take the strong model for some hours and the fast one for others */
const modelAt = (usual: string, key: number, at: Date) => {
  if (usual !== "claude-sonnet-5-6") return usual;
  const n = (Math.floor(at.getTime() / 3600_000) + key) % 7;
  return n < 2 ? "claude-opus-5-6" : n === 5 ? "claude-haiku-5-5" : usual;
};

/** One minute of an hour, some busier than others */
function minuteOf(c: Cell, key: number, at: Date): Cell {
  const part = (rng(key * 977 + Math.floor(at.getTime() / 60_000))() * 2) / 60;
  return Object.fromEntries(Object.entries(c).map(([f, n]) => [f, f === "cost" ? n! * part : Math.round(n! * part)])) as Cell;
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
  const asked = keys.map((_, i) => ({ i, names: names(i) })).filter(({ names }) => (["consumer", "app", "account", "provider"] as const).every((f) => !query.has(f) || query.getAll(f).includes(names[f])));

  const step = bucket === "minute" ? 60_000 : 3600_000;
  for (let at = new Date(Math.floor(from.getTime() / step) * step); at < to; at = new Date(at.getTime() + step)) {
    if (bucket && buckets.at(-1) !== label(at)) {
      buckets.push(label(at));
      all.series.push(empty());
      for (const g of groups.values()) g.series.push(empty());
    }
    for (const { i, names: usual } of asked) {
      const names = { ...usual, model: modelAt(usual.model, i, at) };
      if (query.has("model") && !query.getAll("model").includes(names.model)) continue;
      const c = bucket === "minute" ? minuteOf(cell(i, new Date(Math.floor(at.getTime() / 3600_000) * 3600_000)), i, at) : cell(i, at);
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

/** What the requests that ended add up to, as the gateway counts them */
function sumOf(list: RequestLine[]) {
  const sum = { ...nothing };
  let cost = 0;
  for (const r of list) {
    if (r.state === "running") continue;
    if (r.state === "refused") sum.refused++;
    else sum.requests++;
    if (r.state === "failed") sum.failed++;
    for (const f of ["input_tokens", "output_tokens", "cache_write_tokens", "cache_read_tokens"] as const) sum[f] += r[f] ?? 0;
    if (r.state === "ok" && r.cost_usd === undefined) sum.unpriced_requests++;
    cost += Number(r.cost_usd ?? 0);
  }
  return { ...sum, cost_usd: cost.toFixed(4) };
}
const minute = 60_000;

/**
 * Flags: quiet (nothing in the last minutes), stopped (the right is gone), full
 * (too many people watch), lost (the line drops and doesn't come back), drops (it
 * drops every 20 seconds and comes back), many (500 accounts, 2000 requests and a
 * thousand events a second), started (the gateway began a moment ago), older (one
 * that sends no requests), close (accounts near their limit, at it and resting)
 */
function live({ flags, query }: Ctx) {
  if (flags.has("full")) return refuse(429, "too_many_streams", "Too many live views are open.");
  if (flags.has("dropped")) return refuse(503, "shutting_down", "The gateway stops.");
  if (flags.has("lost")) flags.add("dropped");
  const day = dayOf(now());
  const asked = (by: string) => new URLSearchParams({ from: day, to: day, group_by: by, top: "200" });
  const today = (by: string) => stats(asked(by)) as { totals: object; groups: Record<string, unknown>[] };
  const [quiet, many, started] = [flags.has("quiet"), flags.has("many"), flags.has("started")];
  const sends = query.get("requests") === "1" && !flags.has("older");

  const began = now().getTime();
  const made = started ? new Requests(began - 5000) : new Requests(began - (many ? 6 : 60) * minute, quiet ? began - 6.6 * minute : Infinity, many ? crowd(manyNames) : undefined);
  if (!quiet && !started) made.long(began - 7 * minute, began + 4 * minute);
  const labelled = flags.has("nameless") || flags.has("labelled");
  const list = (): RequestLine[] =>
    made
      .at(now().getTime())
      .slice(-2000)
      .map((r) => {
        const { account_ref: _, account_name: _name, ...rest } = r;
        const one = seesNoAccounts(flags) && !readsNames(flags) ? rest : r;
        return labelled && one.consumer === "family-app" ? { ...one, consumer: nameless } : one;
      });

  // without requests: a few fixed numbers
  const some = [14, 8, 4, 4, 1, 0, 0];
  let last = list();
  const lately = (i: number, mine: (r: RequestLine) => boolean) => (sends ? sumOf(last.filter(mine)) : part(quiet ? 0 : (some[i] ?? 0)));
  const sofar = (g: Record<string, unknown>) => (started ? nothing : g);
  const all = today("account");
  // the same keys as under Today
  const used = labelled ? withoutName(asked("consumer")).groups : today("consumer").groups;
  const late = quiet ? -1 : used.findIndex((g: Record<string, unknown>) => g.refused);
  const others = () =>
    many
      ? {
          accounts: Array.from({ length: 500 }, (_, i) => ({ account_ref: `ref-${i}`, account_name: i % 9 ? `account-${i}@example.com` : `a-very-long-account-name-without-any-break-in-it-${i}@subsidiary.example.com`, provider: "claude", models: [], today: part(500 - i), recent: part(sends ? 0 : i % 7) })),
          consumers: [...manyNames, "acme-ci#1", "scope:acme", "other:no-key"].map((name, i) => ({ consumer: name, today: { ...part(500 - i), refused: i % 11 ? 0 : i + 1 }, recent: lately(i, (r) => r.consumer === name) })),
        }
      : { accounts: [], consumers: [] };
  const whole = () => {
    const more = others();
    const lines = [...all.groups.map((g, i) => ({ account_ref: g.account_ref, account_name: g.account_name, provider: g.provider, models: [], today: sofar(g), recent: lately(i, (r) => r.account_ref === g.account_ref) })), ...more.accounts];
    return {
      totals: {
        today: started ? nothing : { ...all.totals, last_at: ago(quiet ? 6.7 : 0) },
        recent: { seconds: 300, ...(sends ? sumOf(last) : quiet ? nothing : recent) },
        models: today("model").groups.map((g, i) => ({ model: g.model, today: sofar(g), recent: lately(i, (r) => r.model === g.model) })),
      },
      accounts: seesNoAccounts(flags) ? lines.map(readsNames(flags) ? lineWithoutHost : unnamedLine) : lines,
      consumers: [
        ...used.map((g: Record<string, unknown>, i: number) => ({ consumer: g.consumer, today: sofar(g), recent: { ...lately(i, (r) => r.consumer === g.consumer), ...(!sends && { refused: i === late ? recent.refused : 0 }) } })),
        ...more.consumers,
      ],
    };
  };
  const say = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  const at = () => ({ at: now().toISOString() });
  const same = { day, timezone: offset, access: "all" };
  let timer: ReturnType<typeof setInterval>;
  const stream = new ReadableStream({
    start(to) {
      const first = whole();
      to.enqueue(say("usage", { ...at(), ...same, full: true, sets: [], ...first }));
      if (sends) to.enqueue(say("requests", { ...at(), full: true, seconds: 300, requests: last }));
      if (flags.has("stopped")) return to.enqueue(say("end", { reason: "no_right" })), to.close();
      if (flags.has("lost")) return to.close();
      let n = 0;
      // a fixed time is for screenshots, so the numbers stand still too
      const still = !!process.env.MOCK_NOW;
      const next = () => {
        n++;
        if (!sends) return to.enqueue(say("usage", { ...at(), ...same, totals: { today: all.totals, recent: { ...recent, requests: 31 + (n % 7) }, models: [] } }));
        const before = new Map(last.map((r) => [r.id, JSON.stringify(r)]));
        last = list();
        const changed = last.filter((r) => before.get(r.id) !== JSON.stringify(r));
        if (changed.length) to.enqueue(say("requests", { ...at(), requests: changed }));
        if (n % 20 === 0 || changed.some((r) => r.ended_at)) to.enqueue(say("usage", { ...at(), ...same, ...whole() }));
      };
      const flood = () => {
        for (let i = 0; i < 50; i++) {
          n++;
          const turn = (list: Record<string, unknown>[]) => [{ ...list[n % list.length]!, recent: part(n % 40) }];
          to.enqueue(say("usage", { ...at(), ...same, totals: { today: all.totals, recent: first.totals.recent, models: [] }, accounts: turn(first.accounts), consumers: turn(first.consumers.slice(-3)) }));
        }
        if (++turns % 5 === 0 && sends && !still) next();
      };
      let turns = 0;
      timer = setInterval(many ? flood : still ? () => to.enqueue(": alive\n\n") : next, many ? 50 : still || !sends ? 3000 : 250);
      if (flags.has("drops")) setTimeout(() => (clearInterval(timer), to.close()), 20_000);
    },
    cancel: () => clearInterval(timer),
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" } });
}

/** 35 days of a limit: it fills up and starts again. now is what the account list says */
function points(seed: number, every: number, busy: number, usedNow: number, resets = 0) {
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
  out.push([Math.round(end - 600), usedNow, resets || Math.round(end + every / 2)]);
  return out;
}

function limitHistory({ flags, query }: Ctx) {
  const only = query.get("account");
  const lines = accounts(new Set([...flags].filter((f) => f === "close"))).flatMap((a, i) =>
    (a.limits as { window: string; used_percent: number; resets_at?: string }[]).map((one) => ({ account: a.account_ids[0]!, account_ref: `ref-${i}`, account_name: a.name, provider: a.provider, window: one.window, points: points(i * 17 + 3, one.window === "5h" ? 5 * 3600 : 7 * 86_400, one.window === "5h" ? 60 : [3, 4, 2, 0, 3.5, 5][i]!, one.used_percent, Math.round(Date.parse(one.resets_at ?? "") / 1000)) })),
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
      : accounts(flags).flatMap((a) =>
          a.limits.map((l: Record<string, any>) => ({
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
