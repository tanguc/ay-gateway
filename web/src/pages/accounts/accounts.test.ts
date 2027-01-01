import { describe, expect, test } from "bun:test";
import { type Account, accountsOf, leftOf } from "@/api/accounts";
import { timesIn } from "@/lib/format";
import type { Forecast } from "@/api/usage";
import { changeWords, moveLocked, goesOn, historyOf, inOrder, noLimit, nowOf, planEnded, planModels, rankOf, safeLink, thenWhat, weekBars, whatStops, wantsKey, wantsVerification, without } from "./logic";

const now = new Date("2026-01-10T12:00:00Z");
const times = timesIn("UTC");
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
  limits: [],
  priority: 0,
  account_ids: [`${name}.json`],
  used_by: { consumers: [] },
  ...more,
});
const week = (used: number) => ({ limits: [{ window: "7d", used_percent: used }] });
const uses = (...consumers: string[]) => ({ used_by: { consumers } });

describe("the list", () => {
  test("signed out first, then the least left, no limits and turned off last", () => {
    const all = [account("off", { enabled: false, state: "off" }), account("free"), account("half", week(50)), account("low", week(95)), account("out", { state: "needs_sign_in" })];
    expect(inOrder(all, (a) => nowOf(a, [], times, now)).map((a) => a.name)).toEqual(["out", "low", "half", "free", "off"]);
  });

  test("a forecast makes a working account one to look at, but not one that is turned off", () => {
    const f: Forecast = { account: "a.json", window: "7d", used_percent: 95, state: "runs_out", runs_out_at: "2026-01-10T14:20:00Z" };
    expect(nowOf(account("a"), [f], times, now)).toEqual({ tone: "full", text: "Out in 2h 20m", look: true });
    expect(nowOf(account("b"), [f], times, now).text).toBe("Works");
    expect(nowOf(account("a", { enabled: false }), [f], times, now).text).toBe("Turned off");
    expect(nowOf(account("a"), [{ ...f, runs_out_at: "2026-01-10T11:00:00Z" }], times, now).text).toBe("Works");
  });

  test("a plan that ended", () => {
    const ended = account("a", { ...week(25), state: "plan_ended", until: "2026-01-10T12:30:00Z" });
    const f: Forecast = { account: "a.json", window: "7d", used_percent: 95, state: "runs_out", runs_out_at: "2026-01-10T14:20:00Z" };
    expect(nowOf(ended, [f], times, now)).toEqual({ tone: "out", text: "Plan ended", look: true });
    expect(noLimit(ended)).toBe("Plan ended");
    expect(planEnded(ended, times, now)).toBe("Anthropic refuses this login: its Claude plan has ended or a payment is due. It is tried again at 12:30.");
    expect(planEnded({ provider: "claude", until: null }, times, now)).toBe("Anthropic refuses this login: its Claude plan has ended or a payment is due.");
    expect(planEnded({ provider: "codex", until: null }, times, now)).toBe("The paid ChatGPT plan of this account has ended. It stays so until a model answers here again.");
  });

  test("a limit that is reached, as the gateway says it", () => {
    expect(nowOf(account("a", { ...week(40), state: "limit_reached", until: "2026-01-10T12:30:00Z" }), [], times, now)).toEqual({ tone: "full", text: "Limit reached until 12:30", look: true });
    // the page does not work it out from the number
    expect(nowOf(account("a", week(100)), [], times, now).text).toBe("Works");
  });

  test("the same words for a limit nobody has said", () => {
    expect(noLimit(account("a"))).toBe("Limit not known");
    expect(noLimit(account("a", { provider: "copilot" }))).toBe("Limit not known");
    expect(noLimit(account("a", { kind: "bought_key" }))).toBe("Pay by use");
    // what was left of a plan that ended says nothing
    expect(leftOf(account("a", { ...week(25), state: "plan_ended" }), "week")).toBeNull();
  });

  test("an account Google wants verified", () => {
    const a = account("a", { provider: "antigravity", state: "needs_verification", until: "2026-01-11T12:30:00Z" });
    expect(nowOf(a, [], times, now)).toEqual({ tone: "out", text: "Verify account", look: true });
    expect(wantsVerification({ until: null }, times, now)).toBe("Google refuses this account until you confirm it there. Test it after that, and it works again at once.");
    expect(wantsVerification(a, times, now)).toContain(" The gateway tries again at ");
    expect(without(account("b", { used_by: { consumers: ["k"] } }), [{ ...a, used_by: { consumers: ["k"] } }])).toEqual([{ key: "k", others: [] }]);
  });

  test("an older gateway has the sign-ins in accounts and the rows in list", () => {
    const row = account("a");
    expect(accountsOf({ accounts: [{ id: "a.json", name: "a.json", auth_index: "7", email: "a@example.com", can_sign_in: true }], list: [row] })).toEqual([
      { ...row, file: "a.json", auth_index: "7", email: "a@example.com", can_sign_in: true },
    ]);
    expect(accountsOf({ accounts: [{ ...row, file: "a.json" }], list: [row] })[0]!.file).toBe("a.json");
    expect(accountsOf({ accounts: [], list: [] })).toEqual([]);
  });
});

describe("what happens to the keys", () => {
  const a = account("a", uses("bot", "ci"));
  const b = account("b", uses("ci"));

  test("a key goes on with accounts that can answer", () => {
    expect(without(a, [a, b]).map((k) => goesOn(k.others))).toEqual(["Stops, it has no other", "Goes on with b"]);
    const out = account("b", { ...uses("ci"), state: "needs_sign_in" });
    expect(without(a, [a, out]).every((k) => !k.others.length)).toBe(true);
    expect(without(a, [a, { ...out, state: "plan_ended" }]).every((k) => !k.others.length)).toBe(true);
  });

  test("the words before a change", () => {
    expect(whatStops(without(a, [a, b]))).toEqual({ stops: true, title: "bot stops working.", rest: "1 other key goes on with its other accounts." });
    expect(whatStops([])).toEqual({ stops: false, title: "No key stops working.", rest: "No key uses it." });
    expect(thenWhat(without(a, [a, b]), " then")).toBe("bot stops then. ci goes on with b.");
  });
});

test("rank", () => {
  expect([5, 0, null, -3].map(rankOf)).toEqual(["high", "normal", "normal", "low"]);
});

test("models of a plan: other names, left out by name and by a rule", () => {
  const rows = planModels([{ id: "opus", display_name: "Opus" }, { id: "smart" }], {
    aliases: [{ name: "opus", alias: "smart", fork: true }],
    excluded_models: ["old-one", "gpt-*"],
  });
  expect(rows).toEqual([
    { id: "opus", title: "Opus", names: ["smart"], on: true, rule: undefined },
    { id: "old-one", title: "old-one", names: [], on: false, rule: undefined },
  ]);
  expect(planModels([{ id: "gpt-6" }], { aliases: [], excluded_models: ["GPT-*"] })[0]).toMatchObject({ on: false, rule: "GPT-*" });
  expect(planModels([{ id: "aba" }], { aliases: [], excluded_models: ["ab*ba"] })[0]!.on).toBe(true);
});

test("35 days of the week, with gaps where nothing was seen", () => {
  const at = Date.parse("2026-01-09T10:00:00Z") / 1000;
  const bars = weekBars({ limits: [{ account: "a.json", window: "7d", points: [[at, 40, 0], [at + 60, 55, 0]] }, { account: "a.json", window: "5h", points: [[at, 99, 0]] }] }, "a.json", "2026-01-10", times.dayKey)!;
  expect(bars).toHaveLength(35);
  expect(bars[33]).toEqual({ day: "2026-01-09", name: "9 Jan", used: 55 });
  expect(bars[34]!.used).toBeNull();
  expect(weekBars({ limits: [] }, "a.json", "2026-01-10", times.dayKey)).toBeNull();
});

test("the history only has what went well and is about this account", () => {
  const line = { time: "2026-01-01T00:00:00Z", method: "PATCH", route: "/v8/management/credentials/status", status: 200, result: "ok" };
  expect(
    historyOf(
      [
        { ...line, person: "Alex", target: "a.json", detail: "disabled" },
        { ...line, target: "b.json" },
        { ...line, target: "a.json", result: "failed" },
      ],
      account("a"),
    ),
  ).toEqual([{ time: line.time, text: "Alex turned it off" }]);
});

test("only https links leave the page", () => {
  expect(safeLink("https://claude.ai/oauth?state=1")?.host).toBe("claude.ai");
  for (const bad of ["javascript:alert(1)", "http://example.com", "https://me:pw@example.com", "", "//x"]) expect(safeLink(bad)).toBeNull();
});

test("a person shows a key when a bought account goes to another place", () => {
  expect(wantsKey(false, true, true)).toBe(true);
  // the admin key, a plan, and a change of the name only
  expect(wantsKey(false, false, true)).toBe(false);
  expect(wantsKey(true, true, true)).toBe(false);
  expect(wantsKey(false, true, false)).toBe(false);
});

test("a refused key says which key is meant", () => {
  const one = changeWords({ data: { fingerprints: ["a916031a"] } }, false);
  expect(one.key_needed).toBe("Paste a key of this account to change where it goes. It is the key marked a916031a.");
  expect(one.key_mismatch).toBe("That is not a key of this account. It is the key marked a916031a.");
  expect(changeWords({ data: { fingerprints: ["a916031a", "0d5258c8"] } }, false).key_mismatch).toContain("One of the keys marked a916031a and 0d5258c8 will do.");
  expect(changeWords({}, false).key_needed).toBe("Paste a key of this account to change where it goes.");
  // several keys or headers, and the way out of a plan
  expect(changeWords({}, false).owner_only).toContain("headers");
  expect(changeWords({}, true).owner_only).toContain("sign-in");
});

test("with several keys there is no one key to show, so the address is for owners", () => {
  const keys = [{}, {}];
  expect(moveLocked({ kind: "bought_key", keys }, true)).toBe(true);
  expect(moveLocked({ kind: "bought_key", keys }, false)).toBe(false);
  expect(moveLocked({ kind: "bought_key", keys: [{}] }, true)).toBe(false);
  expect(moveLocked({ kind: "plan" }, true)).toBe(false);
  expect(changeWords({}, false).owner_only).toContain("several keys or headers");
});
