import { expect, test } from "bun:test";
import { niceTop } from "@/components/ui/charts";
import { timesIn } from "@/lib/format";
import { accountList, keyList } from "../../../mock/data";
import { all } from "../../../mock/routes/accounts";
import { needsYou } from "./attention";
import { byHour, hourText } from "./today";

test("what needs someone, the worst first", () => {
  const input = { times: timesIn("+01:00"), now: new Date() } as const;
  const all = needsYou({ accounts: accountList() as never, keys: keyList() as never, ...input });
  expect(all.map((one) => one.tone)).toEqual(["out", "full", "soon", "look"]);
  expect(all[0]!.text).toBe("photo-tagger has no other account.");
  expect(needsYou(input)).toEqual([]);
});

test("a plan that ended needs someone", () => {
  const accounts = all(new Set(["ended"])).filter((a) => a.name === "claude-work");
  const [need] = needsYou({ accounts: accounts as never, refused: [{ consumer: "acme-ci", refused: 4 }] as never, times: timesIn("+01:00"), now: new Date() });
  expect(need).toMatchObject({ tone: "out", title: "Plan ended: claude-work", button: "Look at it" });
  expect(need!.text).toContain("have no other account, so 4 requests were refused today.");
});

test("a limit that is reached needs someone, also without a number", () => {
  const accounts = all(new Set()).filter((a) => a.name === "claude-work").map((a) => ({ ...a, state: "limit_reached", limits: [], until: new Date(Date.now() + 2 * 3600_000 + 5000).toISOString() }));
  const [need] = needsYou({ accounts: accounts as never, times: timesIn("+01:00"), now: new Date() });
  expect(need).toMatchObject({ tone: "full", title: "claude-work reached its limit" });
  expect(need!.text).toStartWith("It answers again in 2h 00m. ");
});

test("hours in UTC land on the clock of the gateway", () => {
  const stats = { buckets: ["2026-12-23T23:00:00Z", "2026-12-24T00:00:00Z"], series: { requests: [4, 7] } };
  expect(byHour(stats as never, "requests", timesIn("+01:00")).slice(0, 3)).toEqual([4, 7, 0]);
});

test("the axis ends on a round number", () => {
  expect(niceTop(2_800_000)).toBe(3_000_000);
  expect(niceTop(0)).toBe(1);
});

test("an hour says both days in words, and one to come does not read as none", () => {
  expect(hourText("tokens", 14, 16, 1_200_000, 900_000)).toBe("14:00 to 15:00: 1.2M tokens today, 900k yesterday.");
  expect(hourText("requests", 3, 16, 1, 0)).toBe("03:00 to 04:00: 1 request today, 0 yesterday.");
  expect(hourText("tokens", 16, 16, 953_000, 2_300_000)).toBe("Since 16:00: 953k tokens so far. Yesterday the whole hour had 2.3M.");
  expect(hourText("failed", 23, 16, 0, 1)).toBe("23:00 to 00:00 is still to come. Yesterday it had 1 failed request.");
  // yesterday is not read yet
  expect(hourText("refused", 2, 16, 5)).toBe("02:00 to 03:00: 5 refused requests today.");
});
