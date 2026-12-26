import { expect, test } from "bun:test";
import type { Account } from "@/api/accounts";
import { apart, bodyOf, evenShares, memberOf, membersOf, modelsOf, move, statusOf, unnamedIn, unnamedText, whatNext } from "./logic";

const now = new Date("2026-01-10T12:00:00Z");
const account = (name: string, more: Partial<Account> = {}): Account => ({
  id: `${name}.json`,
  kind: "plan",
  provider: "claude",
  format: "claude",
  name,
  note: "",
  enabled: true,
  state: "active",
  until: null,
  billing: "plan",
  limits: [{ window: "7d", used_percent: 40 }],
  priority: 0,
  account_ids: [`${name}.json`],
  ...more,
});
const a = account("a");
const b = account("b");
const bought = account("shop", { id: "openai-compatibility/0", kind: "bought_key", limits: [], account_ids: ["k1", "k2", "k3"] });
const ids = (...list: string[]) => list.map((id) => ({ id, share: null }));

test("the keys of a bought account are one line", () => {
  const members = membersOf([{ id: "k1", share: 30 }, { id: "a.json", share: 50 }, { id: "k2", share: 20 }], [a, bought]);
  expect(members.map((m) => [m.name, m.ids, m.share])).toEqual([
    ["shop", ["k1", "k2"], 50],
    ["a", ["a.json"], 50],
  ]);
});

test("an account nobody knows keeps a name", () => {
  expect(membersOf([{ id: "gone.json", share: null, present: false, provider: "codex" }], [a])[0]).toMatchObject({ name: "gone", kind: "Codex", gone: true });
});

test("accounts without a name are counted, not listed", () => {
  const accounts = [
    { id: "", share: null, present: true },
    { id: "", share: null, present: true },
  ];
  expect(membersOf(accounts, undefined)).toEqual([]);
  expect(unnamedIn({ accounts })).toBe(2);
  expect(unnamedText(2)).toBe("2 accounts. Their names are for people who see accounts.");
  expect(unnamedIn({ accounts: [{ id: "a.json", share: null }] })).toBe(0);
});

test("shares are whole and add up to 100", () => {
  for (const n of [1, 2, 3, 7, 30]) expect(evenShares(n).reduce((x, y) => x + y, 0)).toBe(100);
  const sum = (list: { id: string; share?: number }[]) => list.reduce((n, x) => n + (x.share ?? 0), 0);
  const members = [memberOf(a), memberOf(b), memberOf(bought)];
  expect(sum(bodyOf(members, "by-share"))).toBe(100);
  expect(bodyOf([{ ...memberOf(a), share: 90 }, { ...memberOf(bought), share: 10 }], "by-share").map((x) => ("share" in x ? x.share : null))).toEqual([90, 4, 3, 3]);
  expect(bodyOf(members, "in-turn")[0]).toEqual({ id: "a.json" });
});

test("moving stops at the ends", () => {
  const list = ["x", "y", "z"];
  expect(move(list, 0, 1)).toEqual(["y", "x", "z"]);
  expect(move(list, 0, -1)).toBe(list);
  expect(move(list, 2, 1)).toBe(list);
});

test("the status names what is wrong", () => {
  const out = account("out", { state: "needs_sign_in" });
  expect(statusOf(membersOf(ids("a.json", "b.json"), [a, b]), [], now).text).toBe("Works");
  expect(statusOf(membersOf(ids("a.json", "out.json"), [a, out]), [], now).text).toBe("out is signed out");
  expect(statusOf(membersOf(ids("out.json"), [out]), [], now).text).toBe("No account left");
  expect(statusOf([], [], now).text).toBe("No account left");
});

test("what happens next skips accounts that can't answer", () => {
  const out = account("out", { state: "needs_sign_in" });
  const steps = whatNext({ order: "fill-first", next_models: { on: false, models: [] } }, membersOf(ids("out.json", "a.json", "b.json"), [out, a, b]), [], now);
  expect(steps.map((s) => s.title)).toEqual(["a answers now", "Then b", "All full"]);
  expect(steps[0]!.text).toBe("60% of its week is left");
});

test("accounts of two groups stay apart, those of main go with all", () => {
  const work = account("w", { scope: "work" });
  const client = account("c", { scope: "client" });
  const main = account("m", { scope: "main" });
  expect(apart(client, [memberOf(work)], "main")).toBe("Not together with w: client and work stay apart.");
  expect(apart(main, [memberOf(work)], "main")).toBe("");
  expect(apart(client, [memberOf(main)], "main")).toBe("");
});

test("a model lists each account once", () => {
  const members = membersOf(ids("k1", "k2", "a.json"), [a, bought]);
  expect(modelsOf([{ id: "m", name: "M", accounts: [{ id: "k1" }, { id: "k2" }] }, { id: "other", accounts: [{ id: "zzz" }] }], members)).toEqual([{ id: "m", name: "M", who: ["shop"] }]);
});
