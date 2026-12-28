import { expect, test } from "bun:test";
import type { Account } from "@/api/accounts";
import type { KeyList } from "@/api/keys";
import { timesIn } from "@/lib/format";
import { type Answer, headline, lengthOptions, namer, rankName, rankOptions, seconds, standing, steps, wrongNumber } from "./logic";

const account = (id: string, more: Partial<Account> = {}): Account => ({ id, kind: "plan", name: id, account_ids: [id], priority: 0, enabled: true, state: "active", limits: [], ...more }) as Account;
const line = (id: string, reasons: string[] = [], more = {}) => ({ id, name: id, provider: "x", answers: !reasons.length, reachable: true, reasons: reasons.map((reason) => ({ reason })), ...more });
const answer = (more: Partial<Answer>): Answer => ({ result: "nobody", answers: [], accounts: [], ...more });
const way = (a: Answer, accounts: Account[], shares?: Map<string, number>) => steps({ shares, answer: a, model: "Luna", key: "laptop", accounts, times: timesIn("UTC"), now: new Date("2026-12-24T12:00:00Z") });

test("a rank from the config file stays what it is", () => {
  expect(rankOptions(0).map((one) => one.label)).toEqual(["High", "Normal", "Low"]);
  expect(rankOptions(50).map((one) => one.label)).toEqual(["Rank 50", "High", "Normal", "Low"]);
  expect(rankName(-10)).toBe("Low");
});

test("reads the lengths of time the config can have", () => {
  expect(["1h", "90m", "1h30m0s", "24h0m0s", "soon"].map(seconds)).toEqual([3600, 5400, 5400, 86400, 0]);
  expect(lengthOptions("60m").map((one) => one.value)).toEqual(["10m", "60m", "24h"]);
  expect(lengthOptions("2h0m0s").at(-1)).toEqual({ value: "2h0m0s", label: "2h" });
});

test("takes whole numbers in their limits only", () => {
  expect(["3", "0", "20"].map((n) => wrongNumber(n, 0, 20))).toEqual(["", "", ""]);
  for (const n of ["", "21", "-1", "1.5", "1e1", "x"]) expect(wrongNumber(n, 0, 20)).not.toBe("");
});

test("says who answers", () => {
  const name = namer(answer({}));
  expect(headline(answer({ answers: ["a"] }), name)).toBe("a answers");
  expect(headline(answer({ answers: ["a", "b"] }), name)).toBe("a or b");
  expect(headline(answer({ answers: ["a", "b", "c"] }), name)).toBe("One of 3 accounts");
  expect(headline(answer({}), name)).toBe("Refused");
  expect(headline(answer({ goes_on_with: "gpt-6-luna" }), name)).toBe("Goes on with gpt-6-luna");
});

test("by share it says how many requests each gets", () => {
  const a = answer({ result: "one_of", answers: ["a", "b"], strategy: "weighted-round-robin", accounts: [line("a"), line("b")] });
  expect(way(a, [account("a"), account("b")], new Map([["a", 2], ["b", 1]])).slice(1).map((one) => one.text)).toEqual(["Gets 2 of 3 requests", "Gets 1 of 3 requests"]);
  // the share of a bought key is not known, so nothing is made up
  expect(way(a, [account("a"), account("b", { kind: "bought_key" })], new Map([["a", 2]]))[1]!.text).toBe("May answer");
});

test("tells the next one, the ones in trouble and the ones without access apart", () => {
  const a = answer({
    result: "one",
    answers: ["a"],
    strategy: "fill-first",
    accounts: [line("a"), line("b", ["lower_priority"]), line("c", ["lower_priority"]), line("d", ["needs_sign_in"]), line("e", ["model_not_offered", "limit_reached"]), line("f", ["not_in_accounts"], { reachable: false })],
  });
  const all = way(a, [account("a"), account("b"), account("c", { priority: -10 })]);
  expect(all.map((one) => one.text).slice(1)).toEqual(["Answers", "Next, when a is full", "Next, lower rank", "Needs a sign-in", "Does not offer Luna", "No access: f"]);
});

test("a plan that ended", () => {
  expect(standing(account("a", { state: "plan_ended" }))).toEqual({ text: "Plan ended", tone: "bad" });
  const says = (until: string | null) => way(answer({ accounts: [{ ...line("a"), reasons: [{ reason: "plan_ended", until }] }] }), [account("a")]).find((one) => one.title === "a")!.text;
  expect([says("2026-12-24T12:30:00Z"), says(null)]).toEqual(["Plan ended, next try 12:30", "Plan ended"]);
});

test("the order of a key goes before the rule for all", () => {
  const keys = (answers: object) => ({ consumers: [{ name: "laptop", answers }], unnamed_list: [] }) as unknown as KeyList;
  const texts = (a: Answer, answers: object) => steps({ answer: a, model: "Luna", key: "laptop", keys: keys(answers), accounts: ["a", "b", "c"].map((id) => account(id)), times: timesIn("UTC"), now: new Date("2026-12-24T12:00:00Z") }).map((one) => one.text);
  const first = answer({ result: "one", answers: ["b"], accounts: [line("a", ["lower_priority"]), line("b"), line("c", ["lower_priority"])] });
  expect(texts(first, { order: "fill-first", accounts: [{ id: "b" }, { id: "c" }, { id: "a" }] })).toEqual(["Accounts of its own, one after the other", "Answers", "Next, when b is at its limit", "After that"]);
  const both = answer({ result: "one_of", answers: ["a", "b"], strategy: "round-robin", accounts: [line("a"), line("b")] });
  expect(texts(both, { order: "by-share", accounts: [{ id: "a", share: 70 }, { id: "b", share: 30 }], same_as: "phone" })).toEqual(["Same accounts as phone", "Gets 70 of 100 requests", "Gets 30 of 100 requests"]);
});

test("without the right to see accounts it says how many answer and how many don't", () => {
  const a = answer({ result: "one_of", answers: ["", ""], accounts: [line(""), line(""), line("", ["needs_sign_in"]), line("", ["needs_sign_in"]), line("", ["lower_priority"]), line("", ["model_not_offered", "limit_reached"])] });
  expect(headline(a, (id) => id)).toBe("One of 2 accounts");
  expect(way(a, []).slice(1).map((one) => [one.kind, one.title, one.text])).toEqual([
    ["yes", "2 accounts", "May answer. The names are for people who see accounts."],
    ["no", "2 accounts", "Needs a sign-in"],
    ["skip", "1 account", "Next, lower rank"],
    ["skip", "1 account", "Does not offer Luna"],
  ]);
  expect(headline(answer({ result: "one", answers: [""], accounts: [line("")] }), (id) => id)).toBe("One account answers");
  const none = answer({ accounts: [line("", ["resting"])] });
  expect(headline(none, (id) => id)).toBe("Refused");
  expect(way(none, []).at(-1)).toMatchObject({ title: "Refused", text: "No account of this key can answer" });
});

test("500 accounts stay a short list", () => {
  const accounts = Array.from({ length: 500 }, (_, i) => line(`a${i}`, i % 2 ? ["resting"] : ["not_in_accounts"], { reachable: i % 2 === 1 }));
  const all = way(answer({ accounts }), []);
  expect(all.length).toBeLessThan(18);
  expect(all.at(-1)).toMatchObject({ title: "Refused", text: "No account of this key can answer" });
});
