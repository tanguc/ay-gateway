import { expect, test } from "bun:test";
import { keeps, keepsMost, type LiveRequest, type LiveUsage, mergeRequests, type RequestLine } from "@/api/live";
import type { UsageTotals } from "@/api/usage";
import { timesIn } from "@/lib/format";
import { saysLive } from "./logic";
import { accountOf, busiest, cablesOf, fullness, isClose, lettersOf, linksOf, mostRows, pitchOf, placeRows, sayFull, settle, speed, sumOf, tellRequest, thick, took } from "./requests";

const t0 = Date.parse("2026-12-24T15:00:00Z");
const iso = (s: number) => new Date(t0 + s * 1000).toISOString();
/** from second a to second b, or still running */
const line = (id: string, a: number, b?: number, more: Partial<RequestLine> = {}): RequestLine => ({
  id,
  started_at: iso(a),
  ...(b !== undefined && { ended_at: iso(b), input_tokens: 100, output_tokens: 20, cache_write_tokens: 3, cache_read_tokens: 9000 }),
  state: b === undefined ? "running" : "ok",
  consumer: "laptop",
  app: "claude-code",
  model: "claude-opus-5-6",
  ...more,
});
const list = (at: number, ...lines: RequestLine[]): LiveRequest[] => mergeRequests(null, { at: iso(at), full: true, requests: lines });
const times = timesIn("+01:00");

test("a request that comes again replaces the one before, a full event all of them", () => {
  let all = list(10, line("a", 0), line("b", 1, 5));
  all = mergeRequests(all, { at: iso(12), requests: [line("a", 0, 11, { account_ref: "r2" }), line("c", 12)] });
  expect(all.map((r) => [r.id, r.state, r.account_ref])).toEqual([["a", "ok", "r2"], ["b", "ok", undefined], ["c", "running", undefined]]);
  expect(all[2]!.end).toBe(Infinity);
  // the line came back meanwhile, with more behind the full one
  all = mergeRequests(all, { at: iso(13), requests: [line("x", 1)] }, { at: iso(14), full: true, requests: [line("d", 13)] }, { at: iso(15), requests: [line("e", 15)] });
  expect(all.map((r) => r.id)).toEqual(["d", "e"]);
  // Go sends an empty list as null
  expect(mergeRequests(all, { at: iso(16), requests: null })).toHaveLength(2);
});

test("what ended 5 minutes ago leaves, what runs stays, and there are never too many", () => {
  let all = list(0, line("old", -400, -200), line("long", -5000));
  all = mergeRequests(all, { at: iso(keeps / 1000 - 199), requests: [] });
  expect(all.map((r) => r.id)).toEqual(["long"]);
  const many = Array.from({ length: keepsMost + 50 }, (_, i) => line(`n${i}`, i / 100, i / 100 + 1));
  all = mergeRequests(all, { at: iso(60), requests: many });
  expect(all).toHaveLength(keepsMost);
  expect(all[0]!.id).toBe("long");
  expect(all[1]!.id).toBe("n51");
});

test("requests at the same time lie in rows, and each keeps its row", () => {
  const first = list(20, line("a", 0, 10), line("b", 5), line("c", 12, 14), line("other", 1, 9, { consumer: "bot" }));
  let rows = placeRows(new Map(), first, "key");
  expect(Object.fromEntries(rows)).toEqual({ a: 0, b: 1, c: 0, other: 0 });
  // a is gone and b ended: c and b stay where they are, d takes the first free row
  const next = list(30, line("b", 5, 25), line("c", 12, 14), line("d", 20, 28), line("e", 21), line("f", 27));
  rows = placeRows(rows, next, "key");
  expect(Object.fromEntries(rows)).toEqual({ b: 1, c: 0, d: 0, e: 2, f: 1 });
  // the same keys by app share a lane
  expect(Object.fromEntries(placeRows(new Map(), first, "app"))).toEqual({ a: 0, other: 1, b: 2, c: 0 });
});

test("one that is told late does not lie over another", () => {
  const rows = placeRows(new Map(), list(40, line("a", 20, 30)), "key");
  expect(placeRows(rows, list(40, line("late", 5, 25), line("a", 20, 30), line("before", 1, 4)), "key").get("late")).toBe(1);
});

test("marks of refused requests need room, more at once than fit share rows", () => {
  const refused = (id: string, at: number) => line(id, at, at, { state: "refused", reason: "no_account" });
  expect(Object.fromEntries(placeRows(new Map(), list(20, refused("a", 0), refused("b", 1), refused("c", 8)), "key"))).toEqual({ a: 0, b: 1, c: 0 });
  const flood = placeRows(new Map(), list(20, ...Array.from({ length: 200 }, (_, i) => line(String(i), i / 100))), "key");
  expect(Math.max(...flood.values())).toBe(mostRows - 1);
  expect([1, 10, 11, 20, 21, 40].map((n) => n * pitchOf(n))).toEqual([16, 160, 88, 160, 84, 160]);
});

test("2000 requests get their rows in no time", () => {
  const all = list(300, ...Array.from({ length: 2000 }, (_, i) => line(String(i), i / 8, i / 8 + 4)));
  const start = performance.now();
  const rows = placeRows(new Map(), all, "key");
  placeRows(rows, all, "key");
  expect(performance.now() - start).toBeLessThan(200);
});

test("names keep their place", () => {
  expect(settle(["b", "a"], ["a", "c", "b", "c"])).toEqual(["b", "a", "c"]);
  const same = ["a"];
  expect(settle(same, ["a"])).toBe(same);
});

test("cache reads are in no sum of tokens", () => {
  const now = t0 + 60_000;
  const all = list(60, line("a", 0, 10), line("b", 5, 20, { state: "failed", reason: "timeout" }), line("c", 30, 30, { state: "refused", input_tokens: 0, output_tokens: 0, cache_write_tokens: 0, cache_read_tokens: 0 }), line("d", 1));
  expect(sumOf(all, now)).toEqual({ requests: 2, failed: 1, refused: 1, tokens: 246, reads: 18_000 });
});

test("the last minute next to those before", () => {
  const at = (...ends: number[]) => speed(list(300, ...ends.map((s, i) => line(String(i), s - 1, s, { input_tokens: 1000, output_tokens: 0, cache_write_tokens: 0 }))), t0 + 300_000);
  expect(at(290, 280, 100)).toEqual({ last: 2000, words: "Faster, 250 before" });
  expect(at(290, 10, 20, 30, 40)).toEqual({ last: 1000, words: "Steady, 1k before" });
  expect(at(10).words).toBe("Slower, 250 before");
  expect(at(290).words).toBe("Just started");
  expect(at()).toEqual({ last: 0, words: "Nothing in 5 minutes" });
  expect(speed([], t0, false).words).toBe("Too many to compare");
});

test("each model has a letter of its own", () => {
  expect(lettersOf(["claude-opus-5-6", "claude-sonnet-5-6", "gpt-6-luna", "gpt-6-luna-mini"])).toEqual(["O", "S", "G", "L"]);
  expect(lettersOf(["42", "a", "a-a"])).toEqual(["?", "A", "?"]);
});

test("what a block says", () => {
  const say = (r: RequestLine) => tellRequest(list(100, r)[0]!, t0 + 100_000, times);
  expect(say(line("a", 0, 65, { account_name: "claude-work", cost_usd: "0.12" }))).toBe("laptop, Claude Code, claude-opus-5-6, on claude-work. 16:00:00, took 1m 05s. 123 tokens, 9k cache reads, $0.12 list price.");
  // no right to the name of the account, no price
  expect(say(line("a", 0, 2, { cache_read_tokens: 0 }))).toBe("laptop, Claude Code, claude-opus-5-6. 16:00:00, took 2 s. 123 tokens, no known price.");
  expect(say(line("a", 90))).toBe("laptop, Claude Code, claude-opus-5-6. Runs for 10 s, its tokens come at the end.");
  const none = { input_tokens: 0, output_tokens: 0, cache_write_tokens: 0, cache_read_tokens: 0 };
  expect(say(line("a", 0, 3, { ...none, state: "failed", reason: "overloaded", status: 529 }))).toBe("laptop, Claude Code, claude-opus-5-6. 16:00:00, took 3 s. Failed: Provider too busy (529).");
  expect(say(line("a", 3, 3, { ...none, app: undefined, model: "(unknown)", state: "refused", reason: "client_key_paused" }))).toBe("laptop, Model not known. Refused at 16:00:03: Key paused.");
  expect([say(line("a", 0, 1, { ...none, state: "failed", reason: "canceled" })), say(line("a", 0, 1, { ...none, state: "failed", reason: "constructor" }))].map((s) => s.split("Failed: ")[1])).toEqual(["Cut off.", "Another fault."]);
  expect([400, 59_000, 3_600_000 + 120_000].map(took)).toEqual(["400 ms", "59 s", "1h 02m"]);
});

test("a line is as thick as one of 5 steps", () => {
  expect([0, 1, 999, 1000, 9999, 10_000, 50_000, 200_000, 9e9].map(thick)).toEqual([1.5, 2, 2, 5, 5, 9, 14, 20, 20]);
});

test("lines from keys to accounts, with the tokens of the last minute", () => {
  const to = (account_ref: string, more = {}) => ({ account_ref, ...more });
  const all = list(300, line("a", 0, 290, to("r1")), line("b", 0, 200, to("r1")), line("c", 0, 100, to("r2")), line("d", 280, undefined, to("r2")), line("e", 299), line("f", 295, 295, { state: "refused", consumer: "bot" }));
  expect(linksOf(all, t0 + 300_000, "account")).toEqual([
    { key: "laptop", to: "r1", tokens: 123, run: 0 },
    { key: "laptop", to: "r2", tokens: 0, run: 1 },
  ]);
  // d went on with another account, which arrives as the same request
  const moved = mergeRequests(all, { at: iso(300), requests: [line("d", 280, undefined, to("r3"))] });
  expect(linksOf(moved, t0 + 300_000, "account").map((l) => [l.to, l.run])).toEqual([["r1", 0], ["r2", 0], ["r3", 1]]);
  expect(linksOf(all, t0 + 300_000, "model")).toEqual([{ key: "laptop", to: "claude-opus-5-6", tokens: 123, run: 2 }]);
});

test("lines lie next to each other at a box and do not cross there", () => {
  const link = (key: string, to: string, tokens: number) => ({ key, to, tokens, run: 0 });
  const cables = cablesOf([link("a", "y", 300_000), link("a", "x", 500), link("b", "x", 2000), link("hidden", "x", 1)], ["a", "b"], ["x", "y"], 200);
  expect(cables.map((c) => [c.key, c.to, c.px, c.y1, c.y2])).toEqual([
    ["a", "x", 2, 38.5, 46],
    ["b", "x", 5, 150, 52.5],
    ["a", "y", 20, 52.5, 150],
  ]);
});

const now = new Date(t0);
const at = (h: number) => t0 / 1000 + h * 3600;
const limit = (account: string, name: string, window: string, used: number, resets: number, provider = "claude") => ({ account, account_name: name, provider, window, points: [[at(-3), 1, 0], [at(-1), used, at(resets)]] as [number, number, number][] });
const history = (...limits: ReturnType<typeof limit>[]) => ({ limits, recording: true, unreadable: [] });

test("how full an account is comes by its name and provider", () => {
  const find = fullness(history(limit("a.json", "work", "5h", 88, 2), limit("a.json", "work", "7d", 61, 50), limit("b.json", "work", "7d", 5, 50, "codex"), limit("c.json", "same", "7d", 1, 1), limit("d.json", "same", "7d", 99, 1), limit("e.json", "over", "5h", 90, -0.5)), now);
  expect(find("claude", "work")).toEqual({ id: "a.json", five: { used: 88, resets: at(2) * 1000 }, week: { used: 61, resets: at(50) * 1000 } });
  expect(find("codex", "work")).toMatchObject({ id: "b.json", five: undefined, week: { used: 5 } });
  // nobody can tell which of the two it is
  expect(find("claude", "same")).toBeNull();
  // the limit started again since
  expect(find("claude", "over")!.five).toEqual({ used: 0, resets: 0 });
  expect([find("claude", ""), find("claude", "constructor"), fullness(undefined, now)("claude", "work")]).toEqual([null, null, null]);
});

test("what stands below the limits", () => {
  const window = (used: number, h: number) => ({ used, resets: at(h) * 1000 });
  const say = (five?: ReturnType<typeof window>, week?: ReturnType<typeof window>, state?: string, until: string | null = null) => sayFull({ id: "a", five, week }, state ? { state: state as never, until } : undefined, times, now);
  expect(say(window(20, 2), window(60, 50))).toEqual({ text: "Resets in 2h 00m", tone: "" });
  expect([84.4, 84.5, 85].map((used) => isClose({ used, resets: 0 }))).toEqual([false, true, true]);
  expect(say(window(85, 2), window(90, 50))).toEqual({ text: "Close, resets in 2h 00m", tone: "warn" });
  expect(say(window(10, 2), window(90, 50))).toEqual({ text: "Week close, resets in 2d 2h", tone: "warn" });
  expect(say(window(100, 2), window(100, 50))).toEqual({ text: "Limit reached, resets in 2d 2h", tone: "low" });
  expect(say(window(20, 2), undefined, "limit_reached", iso(3600))).toEqual({ text: "Limit reached until 17:00", tone: "low" });
  expect(say(window(20, 2), undefined, "resting", iso(240))).toEqual({ text: "Rests until 16:04", tone: "warn" });
  expect(say(window(20, 2), undefined, "resting", iso(-5)).text).toBe("Rests for a moment");
  expect(say(undefined, undefined, "needs_sign_in").text).toBe("Signed out");
  expect(say(window(100, 2), undefined, "plan_ended", iso(1800))).toEqual({ text: "Plan ended", tone: "bad" });
  expect(sayFull(null, undefined, times, now).text).toBe("Limit not known");
});

test("the account of the list, when its name says which", () => {
  const account = (id: string, name: string) => ({ id, name, provider: "claude", account_ids: [`${id}-key`] }) as never;
  const all = [account("a", "work"), account("b", "same"), account("c", "same")];
  expect(accountOf(all, "a-key")?.id).toBe("a");
  expect(accountOf(all, undefined, "claude", "work")?.id).toBe("a");
  expect(accountOf(all, undefined, "claude", "same")).toBeUndefined();
});

const row = (requests: number, more: Partial<UsageTotals> = {}): UsageTotals => ({ requests, failed: 0, refused: 0, input_tokens: requests, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, other_tokens: 0, ...more });
const usage = (today: UsageTotals, recent: UsageTotals): LiveUsage => ({ at: "", day: "", timezone: "", totals: { today, recent: { ...recent, seconds: 300 }, models: [] }, accounts: [], consumers: [{ consumer: "small", today: row(1), recent: row(0) }, { consumer: "large", today: row(9), recent: row(0) }, { consumer: "idle", today: row(0), recent: row(0) }] });

test("the busiest of today first, then those only the requests know", () => {
  const names = busiest(usage(row(1), row(0)), list(1, line("a", 0, 1, { consumer: "new", app: undefined }), line("b", 0, 1, { consumer: "small", input_tokens: 9999 })));
  expect(names.key).toEqual(["large", "small", "new"]);
  expect(names.app).toEqual(["claude-code", "unknown"]);
});

test("requests that had no account make no account", () => {
  const of = (account_ref: string, provider: string, today: Partial<UsageTotals>) => ({ account_ref, account_name: account_ref, provider, today: { ...row(1), ...today }, recent: row(0), models: [] });
  const one = usage(row(1), row(0));
  one.accounts = [of("work", "claude", {}), of("(none)", "(none)", { refused: 3 })];
  expect(busiest(one, []).account).toEqual(["work"]);
});

test("the note above the live view", () => {
  const running = list(1, line("a", 0));
  expect(saysLive(usage(row(5), row(1)), running, times)[0]).toBe("Live");
  expect(saysLive(usage(row(0), row(0)), [], times)[0]).toBe("Live, waiting for the first request");
  expect(saysLive(usage(row(0), row(0)), running, times)[0]).toBe("Live, waiting for the first request to end");
  // nothing ended for a while, but something is at work
  expect(saysLive(usage(row(5), row(0)), running, times)[0]).toBe("Live");
  expect(saysLive(usage(row(5, { last_at: iso(0) }), row(0)), [], times)).toEqual(["Live, nothing runs right now", "The last request was at 16:00:00."]);
  // an older gateway says what it said before
  expect(saysLive(usage(row(0), row(0)), null, times)).toEqual(["Live, nothing runs right now", "The last 5 minutes are empty. Numbers come back with the next request."]);
});
