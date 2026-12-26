import { expect, test } from "bun:test";
import { merge } from "@/api/live";
import type { UsageGroup } from "@/api/usage";
import { timesIn } from "@/lib/format";
import { daily, dayStart, howClose, usedNow } from "./limits-logic";
import { countTop, hasHours, hours, hoursADay, liveRows, namesOf, orderRows, questions, readView, ticksOf, unpriced } from "./logic";

const row = (more: Partial<UsageGroup>): UsageGroup => ({ requests: 1, failed: 0, refused: 0, input_tokens: 10, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, other_tokens: 0, ...more });
const view = (text: string) => readView(new URLSearchParams(text));

test("an address with nonsense in it shows the usual view", () => {
  expect(view("days=12&by=constructor&show=x&day=2026-99-99")).toEqual({ days: 30, by: "key", metric: "tokens", day: "", filters: {} });
  expect(view("days=7&by=app&key=laptop&account=a%20b").filters).toEqual({ key: "laptop", account: "a b" });
});

test("the chart asks for few groups over time, the table for all without it", () => {
  const { chart, table } = questions(view("days=7&model=m"), "2026-12-24");
  expect(chart).toEqual({ group_by: "consumer", model: "m", order: "tokens", from: "2026-12-18", to: "2026-12-24", bucket: "day", top: 4 });
  expect(table.bucket).toBeUndefined();
  expect(questions(view("day=2026-12-22"), "2026-12-24").chart).toMatchObject({ from: "2026-12-22", to: "2026-12-22", bucket: "hour" });
});

test("two accounts with one name get their provider too", () => {
  const rows = [row({ account: "1", account_name: "me@example.com", provider: "claude" }), row({ account: "2", account_name: "me@example.com", provider: "codex" }), row({ account: "(none)" })];
  expect([...namesOf(rows, "account").values()]).toEqual(["me@example.com, Claude", "me@example.com, Codex", "No account"]);
});

test("usage from before apps were noted comes last", () => {
  expect(orderRows([row({ app: "(not recorded)" }), row({ app: "codex" })], "app").map((r) => r.app)).toEqual(["codex", "(not recorded)"]);
});

test("a price of zero is not a missing price", () => {
  expect(unpriced(row({ requests: 3, unpriced_requests: 3 }))).toBe(true);
  expect(unpriced(row({ requests: 3, unpriced_requests: 2 }))).toBe(false);
  expect(unpriced(row({ requests: 0 }))).toBe(false);
});

test("only days whose hours are all there can be opened", () => {
  const times = timesIn("+01:00");
  const now = new Date("2026-12-24T16:22:00+01:00");
  const stats = { hours_since: "2026-12-19T10:00:00Z" };
  expect(hasHours("2026-12-24", stats, times, now)).toBe(true);
  expect(hasHours("2026-12-18", stats, times, now)).toBe(false);
  expect(hasHours("2026-12-16", undefined, times, now)).toBe(false);
  expect(hasHours("2026-12-17", undefined, times, now)).toBe(true);
  expect(hasHours("2026-12-25", undefined, times, now)).toBe(false);
});

test("axis and names under a chart", () => {
  expect([0, 1, 3, 9, 30].map(countTop)).toEqual([2, 2, 4, 10, 30]);
  expect(ticksOf(Array.from({ length: 30 }, (_, i) => String(i)))).toEqual(["0", "7", "15", "22", "29"]);
  expect(ticksOf(["a", "b"])).toEqual(["a", "b"]);
});

test("hours read as a person says them", () => {
  expect([0, 60, 3600, 5.44 * 3600, 154.2 * 3600].map(hours)).toEqual(["0", "0.1", "1", "5.4", "154"]);
  expect(hoursADay(row({ working_seconds: 7200, series: { working_seconds: [0, 3600, 3600] } }))).toBe("1");
});

test("a day of the gateway begins at its own midnight, also when the clock changes", () => {
  expect(dayStart("2026-12-24", timesIn("+01:00"))).toBe(Date.parse("2026-12-23T23:00:00Z") / 1000);
  const paris = timesIn("Europe/Paris");
  expect(dayStart("2026-10-25", paris)).toBe(Date.parse("2026-10-24T22:00:00Z") / 1000);
  expect(dayStart("2026-10-26", paris)).toBe(Date.parse("2026-10-25T23:00:00Z") / 1000);
});

test("a limit keeps its value until it starts again", () => {
  const starts = [0, 100, 200, 300, 400, 500];
  // noted on day 2, starts again in the middle of day 4
  expect(daily([[110, 40, 350], [150, 90, 350]], starts)).toEqual([null, 90, 90, 90, 0]);
  expect(daily([], starts)).toEqual([null, null, null, null, null]);
  expect(usedNow([[110, 40, 350]], new Date(200_000))).toBe(40);
  expect(usedNow([[110, 40, 350]], new Date(400_000))).toBe(0);
});

test("how close a limit came", () => {
  expect(howClose([null, 100, 100, 95])).toBe("Full on 2 days");
  expect(howClose([95, 20])).toBe("Over 90% on 1 day");
  expect(howClose([null, 20])).toBe("Never close");
});

test("live rows stay in order with thousands of events, the busiest first", () => {
  const account = (i: number, n: number) => ({ account_ref: `r${i}`, account_name: `a${i}`, provider: "claude", today: row({ requests: 100 }), recent: row({ requests: n }), models: [] });
  const totals = { today: row({}), recent: { ...row({}), seconds: 300 }, models: [] };
  let usage = merge(null, { full: true, at: "", day: "", timezone: "", totals, accounts: Array.from({ length: 500 }, (_, i) => account(i, 0)) });
  usage = merge(usage, ...Array.from({ length: 5000 }, (_, n) => ({ totals: { models: [] }, accounts: [account(n % 500, n)] })));
  const rows = liveRows(usage, "account");
  expect(rows).toHaveLength(500);
  expect(rows[0]!.name).toBe("a499");
});

test("without the right to see accounts nothing is split or filtered by account", () => {
  // as the gateway answers then: each account without ref and name
  const account = (n: number) => ({ account_ref: "", account_name: "", provider: "claude", today: row({ requests: n }), recent: row({ requests: n }), models: [] });
  const totals = { today: row({}), recent: { ...row({}), seconds: 300 }, models: [{ model: "m", today: row({ requests: 3 }), recent: row({ requests: 3 }) }] };
  const usage = merge(null, { full: true, at: "", day: "", timezone: "", totals, accounts: [account(1), account(2)] });
  expect(liveRows(usage, "account")).toEqual([]);
  expect(liveRows(usage, "model")).toHaveLength(1);
  const typed = new URLSearchParams("by=account&account=claude-work.json&model=m");
  expect(readView(typed, false)).toMatchObject({ by: "key", filters: { model: "m" } });
  expect(readView(typed)).toMatchObject({ by: "account", filters: { account: "claude-work.json", model: "m" } });
});
