import type { LiveRequest, LiveUsage } from "@/api/live";
import { tokenSeries, tokensOf, type Series, type StatsQuery, type UsageGroup, type UsageStats, type UsageTotals } from "@/api/usage";
import { niceTop } from "@/components/ui/charts";
import { accountLabel, distinctLabels } from "@/lib/find";
import { addDays, count, type Times, tokens } from "@/lib/format";
import { app, keyName, provider } from "@/lib/words";
import type { Stretch } from "./zoom";

// What the address of the page says, what is asked for it, and names

export const dims = { key: "consumer", account: "account", model: "model", provider: "provider", app: "app" } as const;
export type By = keyof typeof dims;
export type Metric = "tokens" | "requests" | "failed" | "refused";

export const byWords: Record<By, string> = { key: "Key", account: "Account", model: "Model", provider: "Provider", app: "App" };
/** What is worth a look after one of these is picked */
export const next: Record<By, By> = { key: "model", account: "key", model: "key", provider: "account", app: "key" };

export type View = { days: number; by: By; metric: Metric; day: string; /** each step on top of the one before */ zoom: Stretch[]; filters: Partial<Record<By, string>> };

/** Changes the address. An empty value takes a part out */
export type Change = (patch: Record<string, string>) => void;

export const periods = [1, 7, 30, 90];
const all = Object.keys(dims) as By[];
const pick = <T extends string>(value: string | null, from: readonly T[], other: T) => (from.includes(value as T) ? (value as T) : other);

/** What the usage is split and filtered by. An account is one only for who reads the names of accounts */
export const splits = (named: boolean) => all.filter((by) => named || by !== "account");

export const writeZoom = (steps: Stretch[]) => steps.map((s) => `${s.from}_${s.to}_${s.bucket}`).join("~");

function readZoom(raw: string | null): Stretch[] {
  return (raw ?? "").split("~").flatMap((step) => {
    const [, from = "", to = "", bucket = ""] = /^(\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\dZ)?)_(\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\dZ)?)_(minute|hour|day)$/.exec(step) ?? [];
    return from.length === to.length && Date.parse(from) <= Date.parse(to) ? [{ from, to, bucket: bucket as Stretch["bucket"] }] : [];
  });
}

/** The address can hold anything, someone may have typed it */
export function readView(q: URLSearchParams, named = true): View {
  const days = Number(q.get("days"));
  const day = q.get("day") ?? "";
  const all = splits(named);
  return {
    days: periods.includes(days) ? days : 30,
    by: pick(q.get("by"), all, "key"),
    metric: pick<Metric>(q.get("show"), ["tokens", "requests", "failed", "refused"], "tokens"),
    day: /^\d{4}-\d\d-\d\d$/.test(day) && !Number.isNaN(Date.parse(day)) ? day : "",
    zoom: readZoom(q.get("zoom")),
    filters: Object.fromEntries(all.flatMap((by) => (q.get(by) ? [[by, q.get(by)!]] : []))),
  };
}

export const filterQuery = (filters: View["filters"]): StatsQuery => Object.fromEntries(Object.entries(filters).map(([by, value]) => [dims[by as By], by === "account" && value.includes("|") ? value.split("|") : value]));

/** Two questions: a few groups over time for the chart, and all groups without it, or the answer gets too large */
export function questions(view: View, today: string): { chart: StatsQuery; table: StatsQuery } {
  const hourly = !!view.day || view.days === 1;
  const to = view.day || today;
  const zoom = view.zoom.at(-1);
  if (zoom) {
    const { bucket, ...when } = zoom;
    const same = { ...filterQuery(view.filters), group_by: dims[view.by], order: view.metric, ...when };
    // without minutes the gateway counts whole hours
    return { chart: { ...same, bucket, top: 4 }, table: bucket === "minute" ? { ...same, bucket, top: 50 } : { ...same, top: 200 } };
  }
  const same = { ...filterQuery(view.filters), group_by: dims[view.by], order: view.metric, from: hourly ? to : addDays(today, 1 - view.days), to };
  return { chart: { ...same, bucket: hourly ? "hour" : "day", top: 4 }, table: { ...same, top: 200 } };
}

export const valueOf = (row: UsageTotals, what: Metric) => (what === "tokens" ? tokensOf(row) : row[what]);
export const seriesOf = (series: Series | undefined, what: Metric) => (what === "tokens" ? tokenSeries(series) : (series?.[what] ?? []));
export const say = (n: number, what: Metric) => (what === "tokens" ? tokens(n) : count(n));

export const idOf = (row: Partial<UsageGroup>, by: By) => row[dims[by]] ?? "";
export const notRecorded = "(not recorded)";

export function nameOf(row: Partial<UsageGroup>, by: By): string {
  const id = idOf(row, by);
  if (id === "(other)") return "All the rest";
  if (by === "key") return keyName(id);
  if (by === "app") return app(id);
  if (by === "provider") return id === "(none)" ? "No provider" : id === "(unknown)" ? "Not known" : provider(id);
  if (id === "(none)") return by === "account" ? "No account" : "No model";
  if (id === "(unknown)") return by === "account" ? "Account not known" : "Model not known";
  return by === "account" ? accountLabel(row.account_name || id, row.provider ? provider(row.provider) : undefined) : id;
}

export function namesOf(rows: UsageGroup[], by: By): Map<string, string> {
  const names = rows.map((row) => nameOf(row, by));
  if (by === "account") return distinctLabels(new Map(rows.map((row, i) => [idOf(row, by), names[i]!])));
  const seen = new Map<string, number>();
  for (const name of names) seen.set(name, (seen.get(name) ?? 0) + 1);
  return new Map(rows.map((row, i) => {
    const id = idOf(row, by);
    const name = names[i]!;
    return [id, seen.get(name)! > 1 ? `${name}, ${id}` : name];
  }));
}

/** Usage from before apps were noted goes last, however much it is */
export const orderRows = (rows: UsageGroup[], by: By) => (by === "app" ? [...rows.filter((r) => r.app !== notRecorded), ...rows.filter((r) => r.app === notRecorded)] : rows);

export const isUsed = (row: UsageTotals) => row.requests > 0 || row.refused > 0 || tokensOf(row) > 0;

/** The end of the axis for a count. Half of it stands there too, so it is even */
export function countTop(highest: number) {
  if (highest > 9) return niceTop(highest);
  return Math.max(2, Math.ceil(highest / 2) * 2);
}

/** "-" when no request of the row has a price. Zero would read as free */
export const unpriced = (row: UsageTotals) => row.requests > 0 && (row.unpriced_requests ?? 0) >= row.requests;

/** Is that whole day still there by the hour? They are kept for 8 days */
export function hasHours(day: string, stats: Pick<UsageStats, "hours_since"> | undefined, times: Times, now: Date) {
  if (day > times.dayKey(now) || day <= times.dayKey(now.getTime() - 8 * 86_400_000)) return false;
  return !stats?.hours_since || day >= times.dayKey(stats.hours_since);
}

/** Names under a chart: the first, the last and a few between */
export function ticksOf(names: string[], most = 5): string[] {
  if (names.length <= 7) return names;
  return Array.from({ length: most }, (_, i) => names[Math.round((i / (most - 1)) * (names.length - 1))]!);
}

export type LiveBy = "key" | "account" | "model";
export type LiveRow = { id: string; name: string; today: UsageTotals; recent: UsageTotals };

/** What the live view can be split by. An account is one only for who reads the names of accounts */
export const liveSplits = (named: boolean) => splits(named).filter((by): by is LiveBy => by === "key" || by === "account" || by === "model");

const busiest = (a: LiveRow, b: LiveRow) => b.recent.requests - a.recent.requests || tokensOf(b.today) - tokensOf(a.today) || a.name.localeCompare(b.name);

export function liveRows(usage: LiveUsage, by: LiveBy): LiveRow[] {
  if (by === "key") {
    const keys = usage.consumers ?? [];
    // the names they have under Today
    const names = namesOf(keys.map((k) => ({ ...k.today, consumer: k.consumer })), "key");
    return keys
      .filter((k) => isUsed(k.today) || isUsed(k.recent))
      .map((k) => ({ ...k, id: k.consumer, name: names.get(k.consumer)! }))
      .sort(busiest);
  }
  const rows =
    by === "model"
      ? usage.totals.models.map((m) => ({ ...m, id: m.model, name: nameOf({ model: m.model }, "model") }))
      : usage.accounts.map((a) => ({ ...a, id: a.account_ref, name: a.account_name || "Account not known" }));
  // a role without the names of accounts gets them without one, so there is nothing to tell them apart by
  if (by === "account" && rows.length > 0 && rows.every((r) => !r.id)) return [];
  const twice = new Set(rows.map((r) => r.name).filter((name, i, list) => list.indexOf(name) !== i));
  return rows
    .filter((r) => r.today.requests > 0 || r.recent.requests > 0)
    .map((r) => (by === "account" && twice.has(r.name) ? { ...r, name: `${r.name}, ${provider((r as { provider?: string }).provider ?? "")}` } : r))
    .sort(busiest);
}

/** The chart above the live numbers, in the address */
export type Chart = "lanes" | "flow";

/** The state in the note above the live view, while the line is open */
export function saysLive(usage: LiveUsage, requests: LiveRequest[] | null, times: Times): [title: string, text: string] {
  const { recent, today } = usage.totals;
  const running = !!requests?.some((r) => r.state === "running");
  if (recent.requests || recent.refused) return ["Live", "Numbers change right after a request ends."];
  if (requests && !isUsed(today)) return running ? ["Live, waiting for the first request to end", "Its tokens come then."] : ["Live, waiting for the first request", "The chart starts with it."];
  if (running) return ["Live", "Numbers change right after a request ends."];
  const last = requests && today.last_at ? clockSeconds(today.last_at, times.zone) : "";
  return ["Live, nothing runs right now", last ? `The last request was at ${last}.` : "The last 5 minutes are empty. Numbers come back with the next request."];
}

// working time

/** 154, 8.1 */
export function hours(seconds: number) {
  const h = seconds / 3600;
  return h > 0 && h < 0.05 ? "0.1" : h < 9.95 ? h.toFixed(1).replace(/\.0$/, "") : count(h);
}

/** The gateway sends the time of each day, not on how many of them there was any */
export const hoursADay = (row: UsageGroup) => hours(secondsADay(row));

export function secondsADay(row: UsageGroup) {
  const days = row.series?.working_seconds?.filter((s) => s > 0).length ?? 0;
  return days ? (row.working_seconds ?? 0) / days : 0;
}

/** 16:21:48, for a line that dropped */
export function clockSeconds(at: string, zone: string) {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "before";
  return new Intl.DateTimeFormat("en-GB", { ...(zone && { timeZone: zone }), hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(d);
}
