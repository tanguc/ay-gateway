import { useSyncExternalStore } from "react";

// Everything a page shows of a number or a time is written here. Numbers come
// from the gateway, nothing here adds up or prices anything.

const none = "none";

function short(n: number, digits = 1) {
  return n.toFixed(digits).replace(/\.0+$/, "");
}

/** 340k, 18.4M, 1.2B. Below a thousand the number itself */
export function tokens(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return none;
  if (n < 1000) return String(Math.round(n));
  if (n < 999_500) return `${Math.round(n / 1000)}k`;
  if (n < 999_500_000) return `${n >= 99_950_000 ? Math.round(n / 1e6) : short(n / 1e6)}M`;
  return `${short(n / 1e9)}B`;
}

const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** 2,140 */
export function count(n: number | null | undefined) {
  return n == null || !Number.isFinite(n) ? none : whole.format(n);
}

/** "1 key", "2 keys" */
export function plural(n: number, one: string, many = `${one}s`) {
  return `${count(n)} ${n === 1 ? one : many}`;
}

/** The gateway sends money as decimal text in USD. $41.15, and $0.0018 for less than a cent */
export function money(usd: string | number | null | undefined) {
  if (usd == null || usd === "") return "no price";
  const n = Number(usd);
  if (!Number.isFinite(n)) return "no price";
  const digits = n !== 0 && Math.abs(n) < 0.01 ? 4 : 2;
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

/** What a million tokens cost: $0.60, $0.0041. More digits below ten cents, where they make the difference */
export function rate(usd: string | number | null | undefined) {
  const n = Number(usd);
  if (usd == null || usd === "" || !Number.isFinite(n)) return "none";
  return n > 0 && n < 0.1 ? `$${n < 0.0001 ? "0.0001" : String(Number(n.toFixed(4)))}` : money(n);
}

/** 5.4x and 12x, how many times as much */
export function times(n: number) {
  return `${n < 9.95 ? short(n) : count(n)}×`;
}

/** 88%. What is left never reads 0% while there is something, nor 100% when a part is gone */
export function percent(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return none;
  if (n > 0 && n < 1) return "1%";
  if (n > 99 && n < 100) return "99%";
  return `${Math.round(n)}%`;
}

/** 61% of a whole in a list of its parts. A part that is there never reads 0%, nor 100% next to others */
export function partOf(part: number, of: number) {
  const p = of > 0 ? (part / of) * 100 : 0;
  if (p > 0 && p < 1) return "under 1%";
  if (p > 99 && p < 100) return "over 99%";
  return `${Math.round(p)}%`;
}

/** 0.6% of a whole, for small parts */
export function share(part: number, of: number) {
  if (!of) return "0%";
  const p = (part / of) * 100;
  return `${p > 0 && p < 0.1 ? "0.1" : short(p)}%`;
}

/** 38 ms, 1.4 s, 2 min */
export function ms(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return none;
  if (n < 1000) return `${Math.round(n)} ms`;
  if (n < 60_000) return `${short(n / 1000)} s`;
  return `${Math.round(n / 60_000)} min`;
}

/** 2h 20m, 1d 6h, 5 min. Two parts at most */
export function span(seconds: number) {
  const m = Math.max(0, Math.round(seconds / 60));
  if (m < 1) return "less than 1 min";
  if (m < 60) return `${m} min`;
  if (m < 24 * 60) return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
  const h = Math.floor(m / 60);
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

/** 6 days 4 hours */
export function longSpan(seconds: number) {
  const h = Math.floor(seconds / 3600);
  if (h < 1) return plural(Math.max(1, Math.floor(seconds / 60)), "minute");
  if (h < 24) return plural(h, "hour");
  const rest = h % 24;
  return plural(Math.floor(h / 24), "day") + (rest ? ` ${plural(rest, "hour")}` : "");
}

// times, in the time zone of the gateway

export type When = string | number | Date | null | undefined;

/** A Date, or null. The gateway sends year 1 for "never" */
export function toDate(at: When): Date | null {
  if (at == null || at === "") return null;
  const d = at instanceof Date ? at : new Date(at);
  return Number.isNaN(d.getTime()) || d.getUTCFullYear() < 1971 ? null : d;
}

let zone = "";
const zoneWatchers = new Set<() => void>();

function known(name: string | undefined) {
  // a short name like CEST or IST means different things in different places
  if (!name || !/^UTC$|\/|^[+-]\d\d:\d\d$/.test(name)) return "";
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: name });
    return name;
  } catch {
    return "";
  }
}

/** For answers that say the zone of the gateway. Not for usage by the hour or minute, which is in UTC */
export function setZone(name?: string, offset?: string) {
  const next = known(name) || known(offset);
  if (!next || next === zone) return;
  zone = next;
  for (const call of zoneWatchers) call();
}

function parts(d: Date, tz: string, options: Intl.DateTimeFormatOptions) {
  // en-GB shortens September to four letters, the only month it does that to
  return new Intl.DateTimeFormat("en-GB", { ...(tz && { timeZone: tz }), ...options }).format(d).replace(/\bSept\b/, "Sep");
}

export type Times = ReturnType<typeof timesIn>;

export function timesIn(tz: string) {
  const day = (d: Date) => parts(d, tz, { year: "numeric", month: "2-digit", day: "2-digit" });
  const clock = (at: When) => {
    const d = toDate(at);
    return d ? parts(d, tz, { hour: "2-digit", minute: "2-digit" }) : "never";
  };
  const date = (at: When, now = new Date()) => {
    const d = toDate(at);
    if (!d) return "never";
    const sameYear = parts(d, tz, { year: "numeric" }) === parts(now, tz, { year: "numeric" });
    return parts(d, tz, { day: "numeric", month: "short", ...(!sameYear && { year: "numeric" }) });
  };
  return {
    zone: tz,
    /** the zone is known, so a day of the gateway can be asked for */
    ready: tz !== "",
    /** 2026-12-24, the form the gateway takes for days */
    dayKey: (at: When = new Date()) => {
      const d = toDate(at);
      return d ? day(d).split("/").reverse().join("-") : "";
    },
    /** 0 to 23 */
    hour: (at: When) => Number(clock(at).slice(0, 2)),
    /** 16:22 */
    clock,
    /** 24 Dec, with the year when it is another one */
    date,
    /** 27 December */
    longDate: (at: When) => {
      const d = toDate(at);
      return d ? parts(d, tz, { day: "numeric", month: "long" }) : "never";
    },
    /** Thursday 24 December, 16:22 */
    full: (at: When) => {
      const d = toDate(at);
      return d ? `${parts(d, tz, { weekday: "long", day: "numeric", month: "long" }).replace(",", "")}, ${clock(d)}` : "never";
    },
    /** 16:22 today, 23 Dec 16:22 otherwise */
    moment: (at: When, now = new Date()) => {
      const d = toDate(at);
      if (!d) return "never";
      return day(d) === day(now) ? clock(d) : `${date(d, now)} ${clock(d)}`;
    },
    /** 16:22:09 today, 23 Dec 16:22 otherwise. For logs */
    exact: (at: When, now = new Date()) => {
      const d = toDate(at);
      if (!d) return "never";
      return day(d) === day(now) ? parts(d, tz, { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : `${date(d, now)} ${clock(d)}`;
    },
    /** now, 3 min ago, 2h ago, 12 Dec */
    ago: (at: When, now = new Date()) => {
      const d = toDate(at);
      if (!d) return "never";
      const min = Math.floor((now.getTime() - d.getTime()) / 60_000);
      if (min < 1) return "now";
      if (min < 60) return `${min} min ago`;
      if (min < 24 * 60) return `${Math.floor(min / 60)}h ago`;
      return date(d, now);
    },
    /** in 2h 20m */
    until: (at: When, now = new Date()) => {
      const d = toDate(at);
      if (!d) return "";
      const s = (d.getTime() - now.getTime()) / 1000;
      return s <= 0 ? "now" : `in ${span(s)}`;
    },
  };
}

/** Today where the gateway is, "" before its zone is known */
export const dayNow = () => (zone ? timesIn(zone).dayKey() : "");

/** Times in the zone of the gateway. A hook, because the zone comes with the first answer */
export function useTimes(): Times {
  const tz = useSyncExternalStore(
    (call) => {
      zoneWatchers.add(call);
      return () => zoneWatchers.delete(call);
    },
    () => zone,
  );
  return timesIn(tz);
}

/** One timer for all that show the time. In a hidden tab it does nothing */
function clockOf(every: number) {
  let tick = Date.now();
  let timer: ReturnType<typeof setInterval> | undefined;
  const watchers = new Set<() => void>();
  const turn = () => {
    if (typeof document !== "undefined" && document.hidden) return;
    tick = Date.now();
    for (const one of watchers) one();
  };
  const watch = (call: () => void) => {
    watchers.add(call);
    if (!timer) {
      tick = Date.now(); // it stood still while nobody looked
      timer = setInterval(turn, every);
      document.addEventListener("visibilitychange", turn);
    }
    return () => {
      watchers.delete(call);
      if (watchers.size) return;
      clearInterval(timer);
      timer = undefined;
      document.removeEventListener("visibilitychange", turn);
    };
  };
  return () => new Date(useSyncExternalStore(watch, () => tick));
}

/** Now, renewed every 20 seconds, for every "3 min ago" on the page */
export const useNow = clockOf(20_000);
/** The same each second, for an age that counts. Only in the smallest part that shows it */
export const useSecond = clockOf(1000);

/** The day n days after a day of the gateway: addDays("2026-01-02", -1) */
export function addDays(day: string, n: number) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** A day of the gateway, 2026-01-02, as 2 Jan */
export function dayName(day: string, weekday = false) {
  const d = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  return parts(d, "UTC", { day: "numeric", month: "short", ...(weekday && { weekday: "short" }) }).replace(",", "");
}
