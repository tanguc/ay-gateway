import { expect, test } from "bun:test";
import { addDays, count, money, partOf, plural, rate, setZone, share, span, times, timesIn, tokens } from "./format";

test("numbers", () => {
  expect(tokens(18_400_000)).toBe("18.4M");
  expect(tokens(340_000)).toBe("340k");
  expect(count(2140)).toBe("2,140");
  expect(plural(1, "key")).toBe("1 key");
  expect(plural(3, "thing needs you", "things need you")).toBe("3 things need you");
  expect(money("41.1500")).toBe("$41.15");
  expect(share(12, 2140)).toBe("0.6%");
  expect(span(16 * 3600 + 180)).toBe("16h 03m");
});

test("prices of a million tokens keep the digits that count", () => {
  expect(["0.6", "0.004125", "0.00000001", "0", "15", undefined, "x"].map(rate)).toEqual(["$0.60", "$0.0041", "$0.0001", "$0.00", "$15.00", "none", "none"]);
  expect([1, 5.44, 9.96, 105.4].map(times)).toEqual(["1×", "5.4×", "10×", "105×"]);
});

test("a part of a whole is never 0% while there is something", () => {
  expect([0, 4, 10, 610, 995, 1000].map((n) => partOf(n, 1000))).toEqual(["0%", "under 1%", "1%", "61%", "over 99%", "100%"]);
  expect(partOf(3, 0)).toBe("0%");
});

test("times are those of the gateway", () => {
  const times = timesIn("+01:00");
  expect(times.clock("2026-12-24T23:30:00Z")).toBe("00:30");
  expect(times.dayKey("2026-12-24T23:30:00Z")).toBe("2026-12-25");
  expect(times.hour("2026-12-24T23:30:00Z")).toBe(0);
  expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
});

test("every month is three letters", () => {
  expect(timesIn("+01:00").date("2026-09-14T10:00:00Z", new Date("2026-12-24T10:00:00Z"))).toBe("14 Sep");
});

test("a short zone name is not trusted, its offset is", () => {
  setZone("IST", "+05:30");
  expect(timesIn("+05:30").clock("2026-12-24T00:00:00Z")).toBe("05:30");
});
