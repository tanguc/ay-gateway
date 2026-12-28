import { expect, test } from "bun:test";
import type { Account } from "@/api/accounts";
import type { Key } from "@/api/keys";
import { askedOf } from "./asked";
import { type Entry, idOf, namesOf, stepsOf, tell, why } from "./data";
import { timeOf } from "./time";

const start = "2026-01-02T10:00:00Z";
const at = (s: number) => new Date(Date.parse(start) + s * 1000).toISOString();
const failed: Entry = {
  request_id: "a1b2c3d4",
  time: start,
  consumer: "bot",
  model: "acme-large-1",
  stream: true,
  result: "failed",
  duration_ms: 7400,
  error: { kind: "server_error", status: 502 },
  tries: [
    { account: "acme:1", provider: "x", started: at(0), duration_ms: 900, error: { kind: "server_error" } },
    { account: "acme:2", provider: "x", started: at(1.9), duration_ms: 900, error: { kind: "server_error" } },
  ],
};
const refused: Entry = { time: start, consumer: "bot", model: "m", stream: false, result: "refused", duration_ms: 0, tries: [], count: 4, error: { kind: "key_rule", code: "daily_token_limit_reached" } };
const acme = { id: "acme", name: "acme-ai", account_ids: ["acme:1", "acme:2"], keys: [{ id: "acme:1" }, { id: "acme:2" }], state: "active" } as unknown as Account;
const key = { name: "bot", accounts: [{ id: "acme:1" }], rules: { tokens_per_day: 2_000_000 } } as unknown as Key;

test("steps have the key of the account and the wait between tries", () => {
  const steps = stepsOf(failed, namesOf([acme]));
  expect(steps.map((s) => s.title)).toEqual(["bot", "acme-ai, first key", "acme-ai, second key", "Failed"]);
  expect(steps[1]).toMatchObject({ text: "Fault at the provider, went on after 1 s", at: 900 });
  // nothing is known about the time of a refusal
  expect(stepsOf(refused, namesOf()).every((s) => s.at === undefined)).toBe(true);
});

test("reasons", () => {
  expect(why(failed)).toBe("Provider down");
  expect(why(refused)).toBe("Limit reached");
  expect(why({ ...failed, error: { kind: "constructor" } })).toBe("Another fault");
  expect(tell(failed, namesOf([acme]), key, [acme]).text).toBe("acme-ai had a fault of its own. The gateway tried 2 times, then gave up. bot has no other account to go to.");
  const ended = { ...acme, state: "plan_ended" } as Account;
  expect(why({ ...failed, error: { kind: "plan_ended" } })).toBe("Plan ended");
  expect(tell({ ...failed, error: { kind: "plan_ended" } }, namesOf([ended]), key, [ended])).toMatchObject({ text: "The provider refuses acme-ai: its plan has ended or a payment is due. bot has no other account to go to.", fix: { text: "Open acme-ai" } });
  expect(tell({ ...refused, error: { kind: "no_account" } }, namesOf([ended]), key, [ended]).text).toBe("No account bot can use was free to take it. The plan of acme-ai has ended.");
  expect(tell(refused, namesOf(), key).text).toContain("the 2M tokens it may use in a day");
  // without the right to see keys there is no number and no button
  expect(tell(refused, namesOf(), undefined)).toEqual({ text: "bot has used all tokens it may use in a day. It starts again the next day, or when somebody raises the limit.", fix: undefined });
});

test("equal refusals have one id, whatever their count", () => {
  expect(idOf({ ...refused, count: 9, time: at(9) })).toBe(idOf(refused));
  expect(idOf({ ...refused, model: "other" })).not.toBe(idOf(refused));
});

test("the question is found in every kind of body", () => {
  const of = (body: unknown) => askedOf([{ title: "REQUEST BODY", text: typeof body === "string" ? body : JSON.stringify(body), cut: false }]);
  expect(of({ messages: [{ role: "user", content: "a" }, { role: "assistant", content: "b" }, { role: "user", content: [{ type: "tool_result", content: "c" }] }] })).toBe("a");
  expect(of({ messages: [{ role: "user", content: [{ type: "text", text: "a" }, { type: "image" }] }] })).toBe("a");
  expect(of({ input: "a" })).toBe("a");
  expect(of({ input: [{ role: "user", content: [{ type: "input_text", text: "a" }] }] })).toBe("a");
  expect(of({ contents: [{ parts: [{ text: "a" }] }] })).toBe("a");
  for (const odd of ["{cut", "null", "[]", { messages: [null, 1] }]) expect(of(odd)).toBe("");
});

test("times of the log are those of the gateway already", () => {
  expect(timeOf("2026-01-02T16:19:04", "2026-01-02")).toBe("16:19:04");
  expect(timeOf("2026-01-01T16:19:04", "2026-01-02")).toBe("1 Jan 16:19");
  expect(timeOf("", "2026-01-02")).toBe("");
});

test("without the right to see accounts a request says that an account failed, not which", () => {
  // as the gateway answers then: "" for each account that was tried
  const blank: Entry = { ...failed, tries: failed.tries.map((t) => ({ ...t, account: "" })) };
  const unnamed = { name: "bot", accounts: [{ id: "" }] } as unknown as Key;
  expect(stepsOf(blank, namesOf()).map((s) => s.title)).toEqual(["bot", "An account", "An account", "Failed"]);
  expect(stepsOf(blank, namesOf())[1]!.text).toContain("tried once more");
  // nothing says whether these were all the accounts of the key
  expect(tell(blank, namesOf(), unnamed)).toEqual({ text: "An account had a fault of its own. The gateway tried 2 times, then gave up.", fix: undefined });
});
