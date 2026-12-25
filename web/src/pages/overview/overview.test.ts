import { expect, test } from "bun:test";
import { niceTop } from "@/components/ui/charts";
import { timesIn } from "@/lib/format";
import { accountList, keyList } from "../../../mock/data";
import { needsYou } from "./attention";
import { byHour } from "./today";

test("what needs someone, the worst first", () => {
  const input = { times: timesIn("+01:00"), now: new Date() } as const;
  const all = needsYou({ accounts: accountList() as never, keys: keyList() as never, ...input });
  expect(all.map((one) => one.tone)).toEqual(["out", "full", "soon", "look"]);
  expect(all[0]!.text).toBe("photo-tagger has no other account.");
  expect(needsYou(input)).toEqual([]);
});

test("hours in UTC land on the clock of the gateway", () => {
  const stats = { buckets: ["2026-12-23T23:00:00Z", "2026-12-24T00:00:00Z"], series: { requests: [4, 7] } };
  expect(byHour(stats as never, "requests", timesIn("+01:00")).slice(0, 3)).toEqual([4, 7, 0]);
});

test("the axis ends on a round number", () => {
  expect(niceTop(2_800_000)).toBe(3_000_000);
  expect(niceTop(0)).toBe(1);
});
