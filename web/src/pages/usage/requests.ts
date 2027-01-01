import type { Account } from "@/api/accounts";
import type { LiveRequest, LiveUsage } from "@/api/live";
import { tokensOf } from "@/api/usage";
import { money, ms, type Times, tokens } from "@/lib/format";
import { reasonOf } from "@/lib/reasons";
import { app, keyName, limitNotKnown } from "@/lib/words";
import { type LimitHistory, type LimitLine, usedNow, windows } from "./limits-logic";
import { clockSeconds, isUsed, nameOf } from "./logic";

// What the two charts of the live view draw: requests as blocks in rows (Lanes),
// and as lines from keys to accounts (Flow)

export const minute = 60_000;
const recent = 5 * minute;

/** What a limit counts: sent, written and saved to the cache. Reads from the cache stay apart */
export const spent = (r: LiveRequest) => (r.input_tokens ?? 0) + (r.output_tokens ?? 0) + (r.cache_write_tokens ?? 0);
export const runs = (r: LiveRequest) => r.state === "running";
const total = (list: LiveRequest[], of: (r: LiveRequest) => number) => list.reduce((sum, r) => sum + of(r), 0);

/** Those that ended in the last `within` ms */
export const ended = (all: LiveRequest[], now: number, within = recent) => all.filter((r) => !runs(r) && r.end > now - within);

// lanes

export type RowBy = "key" | "app";
export const laneOf = (r: LiveRequest, by: RowBy) => (by === "key" ? r.consumer : r.app || "unknown");
export const laneName = (id: string, by: RowBy) => (by === "key" ? keyName(id) : app(id));

/** A refused request took no time, so its mark is drawn before the moment it was refused, 13px wide */
const mark = 4000;
const least = 1000;
const gap = 900;
const from = (r: LiveRequest) => (r.state === "refused" ? r.end - mark : r.start);
const to = (r: LiveRequest) => Math.max(r.end, r.start + least);
/** More at once than this share rows, or one key would fill the page */
export const mostRows = 40;

/** The row of each request inside its lane. One that has a row keeps it, a new one takes the first that is free */
export function placeRows(before: ReadonlyMap<string, number>, all: LiveRequest[], by: RowBy): Map<string, number> {
  const placed = new Map<string, number>();
  const lanes = new Map<string, LiveRequest[][]>();
  const put = (r: LiveRequest, row: number) => {
    const id = laneOf(r, by);
    if (!lanes.has(id)) lanes.set(id, []);
    (lanes.get(id)![row] ??= []).push(r);
    placed.set(r.id, row);
  };
  const fresh: LiveRequest[] = [];
  for (const r of all) {
    const row = before.get(r.id);
    row === undefined ? fresh.push(r) : put(r, row);
  }
  fresh.sort((a, b) => a.start - b.start);
  for (const r of fresh) {
    const rows = lanes.get(laneOf(r, by)) ?? [];
    let row = 0;
    while (row < mostRows && rows[row]?.some((o) => from(r) < to(o) + gap && from(o) < to(r) + gap)) row++;
    if (row === mostRows) {
      const last = rows.map((list) => Math.max(...list.map(to)));
      row = last.indexOf(Math.min(...last));
    }
    put(r, row);
  }
  return placed;
}

/** From one row to the next in px. Many rows get thinner blocks, so a lane stays below 160px */
export const pitchOf = (rows: number) => (rows <= 10 ? 16 : rows <= 20 ? 8 : 4);

/** Names keep the place they got first, new ones come behind. Else rows would jump while somebody reads them */
export function settle(before: string[], names: string[]): string[] {
  const known = new Set(before);
  const more = names.filter((name) => !known.has(name));
  return more.length ? [...before, ...new Set(more)] : before;
}

const most = <T,>(list: T[], of: (one: T) => number, id: (one: T) => string) => [...list].sort((a, b) => of(b) - of(a)).map(id);

/** Names by what they used today, and behind them those of the requests alone. What was refused before it had an account is in the usage under (none) */
export function busiest(usage: LiveUsage, all: LiveRequest[]) {
  const once = (names: (string | undefined)[]) => [...new Set(names.filter((one) => one !== undefined && one !== ""))] as string[];
  const apps = new Map<string, number>();
  for (const r of all) apps.set(laneOf(r, "app"), (apps.get(laneOf(r, "app")) ?? 0) + spent(r));
  return {
    key: once([...most((usage.consumers ?? []).filter((c) => isUsed(c.today)), (c) => tokensOf(c.today), (c) => c.consumer), ...all.map((r) => r.consumer)]),
    app: most([...apps], (one) => one[1], (one) => one[0]),
    account: once([...most(usage.accounts.filter((a) => isUsed(a.today) && a.provider !== "(none)"), (a) => tokensOf(a.today), (a) => a.account_ref), ...all.map((r) => r.account_ref)]),
    model: once([...most(usage.totals.models.filter((m) => isUsed(m.today)), (m) => tokensOf(m.today), (m) => m.model), ...all.map((r) => r.model)]),
  };
}

export type Sums = { requests: number; failed: number; refused: number; tokens: number; reads: number };

/** What the requests of the last 5 minutes add up to. A refused one is no request in the usage either */
export function sumOf(list: LiveRequest[], now: number): Sums {
  const done = ended(list, now);
  const refused = done.filter((r) => r.state === "refused").length;
  return { requests: done.length - refused, failed: done.filter((r) => r.state === "failed").length, refused, tokens: total(done, spent), reads: total(done, (r) => r.cache_read_tokens ?? 0) };
}

/** The same from the gateway, for all or for one key. It also counts what is too much for the list */
export const sumsOf = (row: LiveUsage["totals"]["today"]): Sums => ({ requests: row.requests, failed: row.failed, refused: row.refused, tokens: tokensOf(row), reads: row.cache_read_tokens });

/** The last minute next to a minute of the 4 before it. whole is false when the list lacks some of them */
export function speed(all: LiveRequest[], now: number, whole = true): { last: number; words: string } {
  const last = total(ended(all, now, minute), spent);
  const before = (total(ended(all, now), spent) - last) / 4;
  if (!whole) return { last, words: "Too many to compare" };
  if (!before) return { last, words: last ? "Just started" : "Nothing in 5 minutes" };
  const change = last / before - 1;
  return { last, words: `${change > 0.15 ? "Faster" : change < -0.15 ? "Slower" : "Steady"}, ${tokens(before)} before` };
}

// models

/** The first four have a colour and a letter of their own, the rest share the fifth */
export const own = 4;

/** O for claude-opus-5-6: the first letter of its words that no other model has */
export function lettersOf(models: string[]): string[] {
  const taken = new Set<string>();
  return models.map((id) => {
    const words = id
      .toLowerCase()
      .replace(/^claude-/, "")
      .split(/[^a-z]+/);
    const letter = [...words.map((w) => w[0]), ...words.join("")].find((c) => c && !taken.has(c)) ?? "?";
    taken.add(letter);
    return letter.toUpperCase();
  });
}

// what a block says

/** 9 s, 1m 05s */
export function took(n: number) {
  if (n < minute) return ms(Math.max(0, n));
  const s = Math.round(n / 1000);
  return s < 3600 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s` : `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}m`;
}

export function tellRequest(r: LiveRequest, now: number, times: Times): string {
  const at = (n: number) => clockSeconds(new Date(n).toISOString(), times.zone);
  const who = [keyName(r.consumer), r.app && app(r.app), r.model && nameOf(r, "model"), r.account_name && `on ${r.account_name}`].filter(Boolean).join(", ");
  if (runs(r)) return `${who}. Runs for ${took(now - r.start)}, its tokens come at the end.`;
  const why = `${reasonOf(r.reason)}${r.status ? ` (${r.status})` : ""}.`;
  if (r.state === "refused") return `${who}. Refused at ${at(r.end)}: ${why}`;
  const reads = r.cache_read_tokens ?? 0;
  const used = [`${tokens(spent(r))} tokens`, reads > 0 && `${tokens(reads)} cache reads`, r.cost_usd === undefined ? "no known price" : `${money(r.cost_usd)} list price`].filter(Boolean).join(", ");
  const start = `${who}. ${at(r.start)}, took ${took(r.end - r.start)}.`;
  if (r.state === "failed") return `${start} Failed: ${why}${spent(r) + reads > 0 ? ` ${used}.` : ""}`;
  return `${start} ${used}.`;
}

// flow

/** The 5 steps of a line: below this many tokens a minute it is so thick, in px */
export const steps: { below: number; px: number; words: string }[] = [
  { below: 1_000, px: 2, words: "under 1k" },
  { below: 10_000, px: 5, words: "1k" },
  { below: 50_000, px: 9, words: "10k" },
  { below: 200_000, px: 14, words: "50k" },
  { below: Infinity, px: 20, words: "200k and more" },
];
export const idlePx = 1.5;
export const thick = (n: number) => (n > 0 ? steps.find((s) => n < s.below)!.px : idlePx);

export type Link = { key: string; to: string; tokens: number; run: number };

/** Each key with each account it used in the last 5 minutes, and the tokens of the last one */
export function linksOf(all: LiveRequest[], now: number, by: "account" | "model"): Link[] {
  const links = new Map<string, Link>();
  for (const r of all) {
    const end = by === "account" ? r.account_ref : r.model;
    if (!end || r.state === "refused" || r.end <= now - recent) continue;
    const id = JSON.stringify([r.consumer, end]);
    const link = links.get(id) ?? { key: r.consumer, to: end, tokens: 0, run: 0 };
    links.set(id, link);
    if (runs(r)) link.run++;
    else if (r.end > now - minute) link.tokens += spent(r);
  }
  return [...links.values()];
}

export type Cable = Link & { px: number; y1: number; y2: number };

/** Where each line starts and ends: next to each other at a box, in the order of the boxes across. Thin ones first, so they are drawn below */
export function cablesOf(links: Link[], keys: string[], ends: string[], height: number): Cable[] {
  const [left, right] = [new Map(keys.map((k, i) => [k, i])), new Map(ends.map((e, i) => [e, i]))];
  const all = links.filter((l) => left.has(l.key) && right.has(l.to)).map((l) => ({ ...l, px: thick(l.tokens), y1: 0, y2: 0 }));
  const place = (n: number, of: (c: Cable) => number, across: (c: Cable) => number, set: (c: Cable, y: number) => void) => {
    for (let i = 0; i < n; i++) {
      const mine = all.filter((c) => of(c) === i).sort((a, b) => across(a) - across(b));
      let y = ((i + 0.5) * height) / n - (mine.reduce((sum, c) => sum + c.px, 0) + 3 * (mine.length - 1)) / 2;
      for (const c of mine) {
        set(c, y + c.px / 2);
        y += c.px + 3;
      }
    }
  };
  const [l, r] = [(c: Cable) => left.get(c.key)!, (c: Cable) => right.get(c.to)!];
  place(keys.length, l, r, (c, y) => (c.y1 = y));
  place(ends.length, r, l, (c, y) => (c.y2 = y));
  return all.sort((a, b) => a.px - b.px);
}

// how full an account is

export const close = 85;
export type Window = { used: number; resets: number };
export type Full = { id: string; five?: Window; week?: Window };

const nameKey = (provider = "", name = "") => `${provider} ${name}`;

/**
 * The limits of accounts by provider and name, which is all that a live request
 * and the history of limits have in common. Two accounts with one name get none.
 */
export function fullness(history: LimitHistory | undefined, now: Date) {
  const lines = new Map<string, LimitLine[]>();
  for (const line of history?.limits ?? []) {
    const id = nameKey(line.provider, line.account_name);
    lines.set(id, [...(lines.get(id) ?? []), line]);
  }
  return (provider?: string, name?: string): Full | null => {
    const mine = (name && lines.get(nameKey(provider, name))) || [];
    if (!mine.length || mine.some((line) => line.account !== mine[0]!.account)) return null;
    const window = (names: string[]): Window | undefined => {
      const points = mine.find((line) => names.includes(line.window))?.points ?? [];
      const used = usedNow(points, now);
      const resets = (points.at(-1)?.[2] ?? 0) * 1000;
      return used === null ? undefined : { used, resets: resets > now.getTime() ? resets : 0 };
    };
    return { id: mine[0]!.account, five: window(windows["5h"]), week: window(windows.week) };
  };
}

/** The account of the list by its id, or by its name when only one has it */
export function accountOf(accounts: Account[] | undefined, id: string | undefined, provider?: string, name?: string) {
  if (id) return accounts?.find((a) => a.id === id || a.account_ids.includes(id));
  const same = accounts?.filter((a) => a.name === name && a.provider === provider) ?? [];
  return same.length === 1 ? same[0] : undefined;
}

export type Say = { text: string; tone: "" | "warn" | "low" | "bad" };

/** The line below the limits: what stops it, what is close, or when the limit starts again */
export function sayFull(full: Full | null, account: Pick<Account, "state" | "until"> | undefined, times: Times, now: Date): Say {
  const { five, week } = full ?? {};
  const resets = (one: Window | undefined, before: string) => (one?.resets ? `${before}${before && ", "}resets ${times.until(one.resets, now)}` : before);
  const until = account?.until && Date.parse(account.until) > now.getTime() ? account.until : "";
  if (account?.state === "needs_sign_in") return { text: "Signed out", tone: "bad" };
  if (account?.state === "needs_verification") return { text: "Verify account", tone: "bad" };
  if (account?.state === "plan_ended") return { text: "Plan ended", tone: "bad" };
  if (account?.state === "off") return { text: "Switched off", tone: "" };
  if (account?.state === "error") return { text: "Does not work", tone: "bad" };
  // the week keeps it out for longer
  const out = [week, five].find((one) => one && one.used >= 100);
  if (out) return { text: resets(out, "Limit reached"), tone: "low" };
  if (account?.state === "limit_reached") return { text: until ? `Limit reached until ${times.moment(until, now)}` : "Limit reached", tone: "low" };
  if (account?.state === "resting") return { text: until ? `Rests until ${times.moment(until, now)}` : "Rests for a moment", tone: "warn" };
  if (five && isClose(five)) return { text: resets(five, "Close"), tone: "warn" };
  if (week && isClose(week)) return { text: resets(week, "Week close"), tone: "warn" };
  const next = five?.resets ? five : week;
  if (!five && !week) return { text: limitNotKnown, tone: "" };
  return { text: next?.resets ? `Resets ${times.until(next.resets, now)}` : "", tone: "" };
}

export const isClose = (one?: Window) => !!one && Math.round(one.used) >= close;
