import { expect, test } from "bun:test";
import type { Account } from "@/api/accounts";
import type { UsageGroup } from "@/api/usage";
import { accountFilter } from "./account-filter";
import { filterQuery } from "./logic";

const used = (account: string, provider: string, input_tokens: number): UsageGroup => ({ account, account_name: "me@example.com", provider, requests: 1, failed: 0, refused: 0, input_tokens, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, other_tokens: 0 });
const plan = (id: string, provider: string, plan: string, enabled = true) => ({ id, provider, plan, enabled, name: "me@example.com", email: "me@example.com", state: enabled ? "active" : "off", kind: "plan", limits: [], account_ids: [id] }) as unknown as Account;

const pro = "codex-db73c35e-me@example.com-pro.json";
const plus = "codex-db73c35e-me@example.com-plus.json";
const other = "codex-aaaa1111-me@example.com-team.json";
const accounts = [plan(pro, "codex", "Free", false), plan(plus, "codex", "Plus"), plan("claude-1.json", "claude", "Max 20x"), plan("unused.json", "claude", "Pro", false)];
const groups = [used(pro, "codex", 5e6), used(plus, "codex", 3e6), used(other, "codex", 1e6), used("claude-1.json", "claude", 2e6), used("(none)", "(none)", 10)];

test("each provider has its accounts below it, the most used first, and a login with more files is one line", () => {
  const { options } = accountFilter(groups, accounts, {}, true);
  expect(options.map((o) => [o.label, o.detail, o.note])).toEqual([
    ["Every account", undefined, undefined],
    ["All Codex", undefined, "9M"],
    ["me@example.com", "Codex · Plus", "8M"],
    ["me@example.com", "Codex · turned off", "1M"],
    ["All Claude", undefined, "2M"],
    ["me@example.com", "Claude · Max 20x", "2M"],
    ["No account", "", "10"],
  ]);
});

test("one line asks for all files of the login, and a provider for all its accounts", () => {
  const { options, pick } = accountFilter(groups, accounts, {}, true);
  const login = pick(options[2]!.value);
  expect(filterQuery({ account: login.account })).toEqual({ account: [pro, plus] });
  expect(pick(options[1]!.value)).toEqual({ provider: "codex", account: "" });
  expect(pick("")).toEqual({ provider: "", account: "" });
  expect(accountFilter(groups, accounts, { account: login.account }, true).value).toBe(options[2]!.value);
  expect(accountFilter(groups, accounts, { provider: "codex" }, true).value).toBe(options[1]!.value);
});

test("what is in the address stays picked, whatever it is", () => {
  for (const filters of [{ account: plus }, { account: "gone.json" }, { provider: "xai" }]) {
    const { value, options } = accountFilter(groups, accounts, filters, true);
    expect(options.filter((o) => o.value === value)).toHaveLength(1);
  }
  expect(accountFilter(groups, accounts, { account: plus }, true).options.at(-1)!.detail).toBe("Codex · Plus · one of its files");
});

test("who may not see accounts picks a provider", () => {
  expect(accountFilter([used("", "codex", 1), used("", "claude", 2)], [], {}, false).options.map((o) => o.label)).toEqual(["Every provider", "Claude", "Codex"]);
});
