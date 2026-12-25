import { expect, test } from "bun:test";
import type { Account } from "@/api/accounts";
import type { Model } from "@/api/models";
import { badName, leftOut, matches, meaning, offering, renamed, switched, switches } from "./logic";

const model = (id: string, other: string[] = [], accounts: string[] = []): Model => ({ id, name: id.toUpperCase(), other_names: other, accounts: accounts.map((a) => ({ id: a, name: a, provider: "x", enabled: true })) });

test("a pattern covers models as in the gateway", () => {
  expect(matches("claude-haiku-*", "Claude-Haiku-5-5")).toBe(true);
  expect(matches("*", "anything")).toBe(true);
  expect(matches("gpt.6", "gptx6")).toBe(false);
  expect(matches("a*b*c", "a1b2c")).toBe(true);
});

test("a model left out with a pattern can't be switched on by itself", () => {
  expect(leftOut(["gpt-6-luna"], "GPT-6-luna")).toBe("line");
  expect(leftOut(["gpt-6-luna", "gpt-*"], "gpt-6-luna")).toEqual({ pattern: "gpt-*" });
  expect(leftOut([], "gpt-6-luna")).toBe("");
  expect(switched(["a", "b"], "a", true)).toEqual(["b"]);
  expect(switched(["b"], "a", false)).toEqual(["b", "a"]);
});

test("a new name moves here, the others stay", () => {
  const now = [
    { name: "opus", alias: "smart", fork: true },
    { name: "opus", alias: "best", fork: false },
    { name: "sonnet", alias: "default", fork: true },
  ];
  expect(renamed(now, "sonnet", { add: ["Smart"], remove: ["default"], here: true })).toEqual([now[1]!, { name: "sonnet", alias: "Smart", fork: true }]);
  // an account that doesn't offer the model only loses the name
  expect(renamed(now, "sonnet", { add: ["smart"], remove: [], here: false })).toEqual([now[1]!, now[2]!]);
  // the same name for another model is not touched when it is taken off here
  expect(renamed(now, "sonnet", { add: [], remove: ["smart"], here: true })).toEqual(now);
});

test("says what a name means already", () => {
  const all = [model("opus", ["smart"]), model("sonnet", ["default"])];
  expect(meaning("SMART", "sonnet", all)).toMatchObject({ own: false, model: { id: "opus" } });
  expect(meaning("opus", "sonnet", all)?.own).toBe(true);
  expect(meaning("default", "sonnet", all)).toBeNull();
  expect(badName("two words")).not.toBe("");
  expect(badName("cheap/one.2")).toBe("");
});

test("two keys of one bought account are one line", () => {
  const bought = { id: "acme/0", kind: "bought_key", name: "acme", account_ids: ["k1", "k2"] } as Account;
  expect(offering(model("m", [], ["k1", "k2", "z"]), [bought]).map((a) => a.name)).toEqual(["acme", "z"]);
});

test("a bought key is switched by the names it knows, all of them", () => {
  const account = { models: [{ name: "gpt-6-luna", alias: "luna", on: true }, { name: "gpt-6-luna", on: true }, { name: "other", on: true }] } as Account;
  expect(switches(account, "gpt-6-luna", false)).toEqual([{ name: "luna", on: false }, { name: "gpt-6-luna", on: false }]);
  expect(switches(account, "luna", true)).toEqual([{ name: "luna", on: true }]);
});
