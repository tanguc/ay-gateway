import { describe, expect, test } from "bun:test";
import { ApiError } from "@/api/errors";
import type { Key, KeyList } from "@/api/keys";
import { badName } from "../keys/logic";
import { freeName, keyNameFor, leftAfter } from "./newkey";

const refused = (code: string, status = 409) => new ApiError(status, code, `said by the gateway: ${code}`);
const keys = (...all: [name: string, ...accounts: string[]][]) => ({ consumers: all.map(([name, ...ids]) => ({ name, accounts: ids.map((id) => ({ id })) }) as Key) }) as KeyList;

describe("the name of a new key", () => {
  test("the provider, then the account", () => {
    expect(keyNameFor("claude", "gmail")).toBe("claude-gmail");
    expect(keyNameFor("codex", "Ada at work")).toBe("codex-ada-at-work");
    expect(keyNameFor("claude", "ada@acme.test")).toBe("claude-ada");
    expect(keyNameFor("openai-compatibility", "Acme AI")).toBe("acme-ai");
    expect(keyNameFor("claude", "")).toBe("");
  });

  test("does not say the provider twice", () => {
    expect(keyNameFor("claude", "claude-gmail")).toBe("claude-gmail");
    expect(keyNameFor("claude", "Claude")).toBe("claude");
    expect(keyNameFor("claude", "claudette")).toBe("claude-claudette");
  });

  test("is one the gateway takes", () => {
    for (const name of ["x".repeat(80), "Zoë & Bob", "_a_", "a--"]) expect(badName(keyNameFor("claude", name))).toBe(false);
  });

  test("the next free one", () => {
    expect(freeName("claude-gmail", [])).toBe("claude-gmail");
    expect(freeName("claude-gmail", ["claude-gmail", "claude-gmail-2"])).toBe("claude-gmail-3");
    const long = "a".repeat(63);
    expect(freeName(long, [long])).toBe(`${"a".repeat(61)}-2`);
    expect(freeName("", [""])).toBe("");
  });
});

describe("a key that was refused", () => {
  const tried = { name: "claude-gmail", account: "claude-gmail.json" };

  test("a taken name comes back with a free one", () => {
    const left = leftAfter(refused("name_in_use"), tried, keys(["claude-gmail", "other.json"], ["claude-gmail-2", "other.json"]));
    expect(left).toMatchObject({ name: "claude-gmail-3", account: "claude-gmail.json" });
    expect(left!.why).toContain("claude-gmail");
    // also when the list was read before somebody took it
    expect(leftAfter(refused("name_in_use"), tried, undefined)!.name).toBe("claude-gmail-2");
  });

  test("after a lost answer the name can be taken by the key itself", () => {
    const lost = leftAfter(refused("unreachable", 0), tried, undefined)!;
    expect(lost).toMatchObject({ name: "claude-gmail", lost: true });
    expect(leftAfter(refused("name_in_use"), lost, keys(["claude-gmail", "claude-gmail.json"]))).toBeNull();
    // one with other accounts is somebody else's
    expect(leftAfter(refused("name_in_use"), lost, keys(["claude-gmail", "other.json"]))!.name).toBe("claude-gmail-2");
    expect(leftAfter(refused("name_in_use"), lost, keys(["claude-gmail", "claude-gmail.json", "other.json"]))!.name).toBe("claude-gmail-2");
  });

  test("several owners: a person is asked for, and nothing went wrong", () => {
    expect(leftAfter(refused("choose_person"), tried, undefined)).toEqual({ ...tried, why: "", who: true });
  });

  test("anything else says why, and keeps the name", () => {
    expect(leftAfter(refused("never_heard_of"), tried, undefined)).toEqual({ ...tried, why: "said by the gateway: never_heard_of" });
  });
});
