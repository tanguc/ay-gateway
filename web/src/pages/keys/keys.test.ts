import { describe, expect, test } from "bun:test";
import type { Account } from "@/api/accounts";
import { askFollows, type Key, type KeyList } from "@/api/keys";
import { timesIn } from "@/lib/format";
import type { Program, Setup } from "./data";
import { appOf, auditWords, badName, blindText, choicesOf, endsIn, letters, limitLeft, nameFrom, nameless, notWith, readAmount, rowsOf, rulesDiff, stateOf, warningOf, writeAmount } from "./logic";
import { appKind, asTool, byHand, setupPrompt } from "./setup";

const now = new Date("2026-12-24T15:22:00Z");
const times = timesIn("+01:00");
const account = (id: string, more: Partial<Account> = {}) => ({ id, kind: "plan", provider: "claude", name: id.replace(".json", ""), enabled: true, state: "active", limits: [], account_ids: [id], ...more }) as Account;
const key = (more: Partial<Key> = {}) => ({ name: "bot", scope: "main", accounts: [{ id: "a.json", provider: "claude", disabled: false }], key_list: [{ fingerprint: "0d5258c8", present: true }], state: "active", rules: null, last_used_at: now.toISOString(), ...more }) as Key;
const program = (more: Partial<Program>) => ({ consumer: "bot", app: "openai-node", app_kind: "sdk", requests: 5, ...more }) as Program;
const list = (keys: Key[], more: Partial<KeyList> = {}) =>
  ({ consumers: keys, unnamed_list: [], default_scope: "main", accounts: ["a.json", "b.json"].map((id) => ({ id, provider: "claude", disabled: false, scope: "main" })), ...more }) as unknown as KeyList;
const row = (k: Partial<Key> = {}, accounts = [account("a.json"), account("b.json")], programs: Program[] = []) => rowsOf(list([key(k)]), accounts, programs)[0]!;

describe("amounts", () => {
  test.each([
    ["20M", 20_000_000],
    ["20 million", 20_000_000],
    ["20,000,000", 20_000_000],
    ["20 000 000", 20_000_000],
    ["20.000.000", 20_000_000],
    ["1.5M", 1_500_000],
    ["1,5M", 1_500_000],
    ["500k", 500_000],
    ["1,000", 1000],
    ["60", 60],
    ["1.234k", 1234],
  ])("%s", (text, n) => expect(readAmount(text)).toBe(n));
  test("nothing is no limit", () => expect(readAmount("  ")).toBeNull());
  test.each(["0", "-5", "lots", "20 tokens", "1.2.3M", "20MM", "constructor", "9999999b"])("%s is wrong", (text) => expect(readAmount(text)).toBeNaN());
  test("written and read again it is the same", () => {
    for (const n of [20_000_000, 1_234_567, 2_500_000, 60, 1000, 1_000_001, 999_999, 3e9]) expect(readAmount(writeAmount(n))).toBe(n);
    expect(writeAmount(20_000_000)).toBe("20M");
    expect(writeAmount(null)).toBe("");
  });
});

test("names", () => {
  expect(badName("shop-prod")).toBe(false);
  for (const one of ["", "-a", "Shop", "a b", "a".repeat(64)]) expect(badName(one)).toBe(true);
});

describe("the app in the list", () => {
  test("an agent by its name, the person below", () => expect(appOf(row({ note: "Claude Code, Alex" }, undefined, [program({ app: "claude-code", app_kind: "coding_agent" })]))).toEqual({ name: "Claude Code", below: "Alex", known: true }));
  test("an sdk by its note, the program below", () => expect(appOf(row({ note: "Shop bot, Alex" }, undefined, [program({})])).name).toBe("Shop bot"));
  test("the program stands below", () => expect(appOf(row({ note: "Shop bot, Alex" }, undefined, [program({})])).below).toBe("TypeScript SDK, Alex"));
  test("an sdk without a note", () => expect(appOf(row({}, undefined, [program({})]))).toEqual({ name: "TypeScript SDK", below: "No note", known: true }));
  test("never used", () => {
    expect(appOf(row({ last_used_at: undefined, note: "Shop bot" }))).toEqual({ name: "Shop bot", below: "Never used", known: true });
    expect(appOf(row({ last_used_at: undefined })).known).toBe(false);
  });
  test("one with a name goes before one that is not known", () => {
    const programs = [program({ app: "unknown:x:1", app_kind: "unknown", requests: 900 }), program({ app: "codex", app_kind: "coding_agent" })];
    expect(appOf(row({}, undefined, programs)).name).toBe("Codex");
  });
  test("a note does not turn the page around", () => expect(appOf(row({ last_used_at: undefined, note: "\u202Eshop" })).name).toBe("shop"));
  test("letters", () => {
    expect(letters("Shop bot", true)).toBe("SB");
    expect(letters("<img src=x>", true)).toBe("<S");
    expect(letters("...", true)).toBe("?");
    expect(letters("x", false)).toBe("?");
  });
});

describe("state", () => {
  const of = (k: Partial<Key>, accounts?: Account[]) => stateOf(row(k, accounts), now).text;
  const use = (tokens: number) => ({ day: { period: "", tokens, cache_read_tokens: 0 }, month: { period: "", tokens, cache_read_tokens: 0 }, requests_last_minute: 0, saved: true });
  test("works", () => expect(of({})).toBe("Works"));
  test("expires", () => expect(of({ rules: { expires_at: "2026-12-27T15:00:00Z" } })).toBe("Expires in 3 days"));
  test("low", () => expect(of({ rules: { tokens_per_day: 2_000_000 }, use: use(1_700_000) })).toBe("15% left today"));
  test("used up", () => expect(of({ rules: { tokens_per_month: 5 }, use: use(9) })).toBe("Limit reached"));
  test("no account that works", () => expect(of({}, [account("a.json", { state: "needs_sign_in" })])).toBe("No working account"));
  test("the only account has an ended plan", () => {
    const r = row({}, [account("a.json", { state: "plan_ended" })]);
    expect(stateOf(r, now).text).toBe("Plan ended");
    expect(warningOf(r, stateOf(r, now), times)).toBe("Its only account, a, has an ended plan. Every request is refused.");
  });
  test("every account at its limit", () => {
    const full = (id: string, until?: string) => account(id, { state: "limit_reached", until: until ?? null });
    expect(of({}, [full("a.json")])).toBe("Accounts at their limit");
    const both = { accounts: ["a.json", "b.json"].map((id) => ({ id, provider: "claude", disabled: false })) };
    expect(of(both, [full("a.json"), account("b.json")])).toBe("Works");
    expect(of(both, [full("a.json"), account("b.json", { state: "needs_sign_in" })])).toBe("Accounts at their limit");
    const r = row({}, [full("a.json")]);
    expect(warningOf(r, stateOf(r, now), times)).toBe("Every account it can use is at its limit, so its requests are refused.");
  });
  test("paused goes first", () => expect(of({ state: "paused", rules: { paused: true, tokens_per_day: 1 }, use: use(9) })).toBe("Paused"));
  test("an account the page may not see still counts as working", () => expect(of({}, [])).toBe("Works"));
  test("the smaller limit counts", () => expect(limitLeft(key({ rules: { tokens_per_day: 100, tokens_per_month: 100 }, use: { ...use(20), month: { period: "", tokens: 90, cache_read_tokens: 0 } } }))?.per).toBe("this month"));
  test("no end", () => expect(endsIn(key(), now)).toBeNull());
  test("the warning says what to do", () => {
    const r = row({}, [account("a.json", { state: "needs_sign_in" })]);
    expect(warningOf(r, stateOf(r, now), times)).toBe("Its only account, a, is signed out. Every request is refused.");
    expect(warningOf(row(), stateOf(row(), now), times)).toBe("");
  });
});

test("keys without a name", () => {
  const all = rowsOf(list([], { unnamed_list: [{ index: 0, fingerprint: "86f4aa10", first: true, usage_name: "unnamed:86f4aa10" }, { index: 1, fingerprint: "1f4e77d0" }], gateway_key: "86f4aa10" } as Partial<KeyList>));
  expect(all.map((r) => [r.id, r.own])).toEqual([["unnamed:86f4aa10", true], ["unnamed:1f4e77d0", false]]);
  expect(stateOf(all[1]!, now).text).toBe("Reaches all of main");
});

test("the note of a key without a name stands for one", () => {
  const [r] = rowsOf(list([], { unnamed_list: [{ index: 1, fingerprint: "1f4e77d0", last4: "d9a9", note: "Shop bot, Zo\u00eb" }] } as Partial<KeyList>));
  expect([r!.name, r!.shown, r!.nameless]).toEqual(["Shop bot, Zoë", "…d9a9", false]);
  expect(appOf(r!).name).toBe("Shop bot, Zoë");
  // it still reaches everything
  expect(stateOf(r!, now).look).toBe(true);
  expect(nameless(r!)).toEqual({ fingerprint: "1f4e77d0", index: 1, last4: "d9a9", note: "Shop bot, Zoë" });
  expect([nameFrom(r!.name), nameFrom("  -- "), badName(nameFrom("9 Lives!"))]).toEqual(["shop-bot-zoe", "", false]);
});

test("without the right to see accounts a key says how many it has", () => {
  // as the gateway answers then: no id, no label, and no accounts to choose from
  const blank = (disabled = false) => ({ id: "", disabled }) as Key["accounts"][number];
  const keys = list([key({ accounts: [blank(), blank()] }), key({ name: "off", accounts: [blank(true)] }), key({ name: "none", accounts: [] })], { accounts: [], key_names: {}, unnamed_list: [{ index: 0, fingerprint: "1f4e77d0" }], scope_list: [{ fingerprint: "86f4aa10", scope: "team" }] } as Partial<KeyList>);
  const [two, off, none, open, group] = rowsOf(keys, undefined, [], false);
  expect([two, off, none, open, group].map((r) => r!.blind)).toEqual([true, true, true, true, true]);
  expect([two, off, none, open, group].map((r) => blindText(r!))).toEqual(["2 accounts", "1 account", "0 accounts", "All of main", "All of team"]);
  expect(two!.accounts.map((a) => a.name)).toEqual(["", ""]);
  expect(stateOf(two!, now).text).toBe("Works");
  expect(stateOf(off!, now).text).toBe("No working account");
  expect(warningOf(off!, stateOf(off!, now), times)).toBe("Its only account is turned off. Every request is refused.");
  expect(stateOf(none!, now).text).toBe("No working account");
  // what a group holds is not known, so nothing is said about it
  expect(stateOf(group!, now).text).toBe("Works");
  // with names nothing changes
  expect(row().blind).toBe(false);
  expect(row({}, []).accounts.map((a) => a.name)).toEqual(["a.json".replace(".json", "")]);
});

test("accounts that stay apart", () => {
  const [a, b, c] = ["main", "work", "client"].map((scope) => choicesOf(list([], { accounts: [{ id: `${scope}.json`, provider: "claude", disabled: false, scope }] } as Partial<KeyList>))[0]!);
  expect(notWith(c!, [a!, b!], "main")).toBe("Not together with work: client and work stay apart.");
  expect(notWith(a!, [b!], "main")).toBe("");
  expect(notWith(c!, [a!], "main")).toBe("");
});

test("only what differs is sent", () => {
  expect(rulesDiff({ models: ["b", "a"], tokens_per_day: 5 }, { models: ["a", "b"], tokens_per_day: 6, tokens_per_month: null })).toEqual({ tokens_per_day: 6 });
  expect(rulesDiff(null, { models: null, tokens_per_day: 20_000_000 })).toEqual({ tokens_per_day: 20_000_000 });
});

describe("setup", () => {
  const setup: Setup = { addresses: { base: "https://g.example.com", claude: "https://g.example.com", openai: "https://g.example.com/v1", gemini: "https://g.example.com", mcp: "https://g.example.com/mcp/models" }, only_this_machine: false };
  test("the prompt leaves the key out", () => {
    const text = setupPrompt("Shop bot", setup);
    expect(text).toContain("AY_KEY");
    expect(text).toContain("https://g.example.com/v1/models");
    expect(text).not.toContain("ay_secret");
    expect(setupPrompt("Shop bot", setup, "ay_secret")).toContain("Key: ay_secret");
  });
  test("the note says which app it is, also with a person behind it", () => {
    expect(["Claude Code", "claude code, Alex", "Codex", "OpenCode", "Cursor", "Codex-like bot", "Claude Codex", "my app"].map(appKind)).toEqual(["Claude Code", "Claude Code", "Codex", "OpenCode", "Cursor", null, null, null]);
  });
  const all = ["Claude Code", "Codex", "OpenCode", "Cursor", "Shop bot"];
  test.each(all)("%s: with the key it says so, without it the key is nowhere", (app) => {
    const [without, withKey] = [setupPrompt(app, setup), setupPrompt(app, setup, "ay_secret")];
    expect(without).not.toContain("ay_secret");
    expect(without).not.toContain("part of this text");
    expect(withKey.split("ay_secret")).toHaveLength(2);
    expect(withKey).toContain("Key: ay_secret\nThe key is part of this text, so paste it only into a tool you trust.");
    for (const text of [without, withKey]) {
      expect(text).toContain("https://g.example.com/v1/models");
      expect(text).toContain("never put it in git");
      expect(text).not.toMatch(/undefined|null/);
      // only an app of one's own has code to look at
      expect(text.includes("Find where this project calls")).toBe(app === "Shop bot");
    }
  });
  test("each app gets the steps that are its own", () => {
    const claude = setupPrompt("Claude Code", setup, "ay_secret");
    expect(claude).toContain("ANTHROPIC_BASE_URL to https://g.example.com and ANTHROPIC_AUTH_TOKEN to the key");
    expect(claude).toContain("~/.claude/settings.json");
    expect(claude).not.toContain("AY_KEY");
    expect(setupPrompt("Claude Code", setup)).toContain("ANTHROPIC_AUTH_TOKEN to PUT-THE-KEY-HERE");
    const codex = setupPrompt("Codex", setup, "ay_secret");
    expect(codex).toContain('base_url = "https://g.example.com/v1", env_key = "AY_KEY"');
    expect(codex).toContain("~/.codex/config.toml");
    expect(setupPrompt("OpenCode", setup)).toContain("{env:AY_KEY}");
    expect(setupPrompt("Cursor", setup)).toContain("Override OpenAI Base URL");
  });
  test("as a tool", () => {
    expect(asTool("Claude Code", setup, "ay_x")?.lines).toBe('claude mcp add --transport http --scope user ay-models https://g.example.com/mcp/models \\\n  --header "Authorization: Bearer ay_x"');
    expect(asTool("Codex", setup, "ay_x")?.lines).toContain('[mcp_servers.ay-models]\nurl = "https://g.example.com/mcp/models"\nbearer_token_env_var = "AY_KEY"');
    expect(JSON.parse(asTool("Cursor", setup, "ay_x")!.lines)).toEqual({ mcpServers: { "ay-models": { url: "https://g.example.com/mcp/models", headers: { Authorization: "Bearer ay_x" } } } });
    expect(JSON.parse(`{${asTool("OpenCode", setup, "ay_x")!.lines}}`).mcp["ay-models"].type).toBe("remote");
    expect(asTool("Shop bot", setup, "ay_x")?.lines).toBe("Address https://g.example.com/mcp/models\nHeader Authorization: Bearer ay_x");
    expect(asTool("Codex", { ...setup, addresses: { ...setup.addresses, mcp: undefined } }, "ay_x")).toBeNull();
  });
  test("by hand", () => {
    expect(byHand("Claude Code", setup, "ay_x").lines).toBe("export ANTHROPIC_BASE_URL=https://g.example.com\nexport ANTHROPIC_AUTH_TOKEN=ay_x");
    expect(byHand("Codex", setup, "ay_x").lines).toContain('base_url = "https://g.example.com/v1"');
  });
});

test("history", () => {
  const line = (method: string, route: string, detail = "") => auditWords({ time: "", front: "web", method, route: `/v8/management${route}`, result: "ok", person: "Alex", detail }, times);
  expect(line("POST", "/consumers")).toBe("Alex made the key");
  expect(line("PATCH", "/consumers/:name/rules", "tokens_per_day=20000000 models=2")).toBe("Alex set 20M tokens a day and limited it to 2 models");
  expect(line("PUT", "/consumers/constructor")).toBe("Alex changed the key");
});

test("the key Ask AI answers with is marked, with or without a name", () => {
  expect(row({ ask_ai: true }).askAi).toBe(true);
  expect(row().askAi).toBeFalsy();
  const open = rowsOf(list([], { unnamed_list: [{ index: 0, fingerprint: "86f4aa10", ask_ai: true }], scope_list: [{ fingerprint: "1f4e77d0", scope: "team", ask_ai: true }] } as Partial<KeyList>));
  expect(open.map((one) => one.askAi)).toEqual([true, true]);
  const follows = (same_as: string) => ({ order: "gateway" as const, accounts: [], same_as });
  expect(askFollows(list([key({ name: "a", answers: follows("c") }), key({ name: "b", answers: follows("work"), ask_ai: true })]))).toBe("work");
  expect(askFollows(list([key({ ask_ai: true })]))).toBe("");
});
