import { expect, test } from "bun:test";
import type { Account } from "@/api/accounts";
import type { Key, KeyList } from "@/api/keys";
import { a, canLimit, flipRight, keyRows, lastSeen, mayDo, nameIn, onlyOwner, reachables, rightsText, type Role, sameRights, type Someone, whyOf } from "./model";

const role = (id: string, rights: Role["rights"]): Role => ({ id, name: id, rights, built_in: false });
const someone = (more: Partial<Someone>): Someone => ({ id: "1", name: "Ada", role: "viewer", role_name: "Viewer", accounts: null, state: "active", has_password: true, password_set: null, sessions: [], ...more });

test("a change needs the look, and goes with it", () => {
  expect(flipRight({}, "keys", "change")).toEqual({ keys: ["see", "change"] });
  expect(flipRight({ keys: ["see", "change", "remove"] }, "keys", "see")).toEqual({});
  expect(flipRight({ keys: ["see", "change", "remove"] }, "keys", "change")).toEqual({ keys: ["see", "remove"] });
  expect(flipRight({ usage: ["see"] }, "keys", "see")).toEqual({ usage: ["see"], keys: ["see"] });
});

test("the order of rights says nothing", () => {
  expect(sameRights({ keys: ["change", "see"], usage: [] }, { keys: ["see", "change"] })).toBe(true);
  expect(sameRights({ keys: ["see"] }, { keys: ["see", "change"] })).toBe(false);
});

test("only a role with nothing but keys can be limited", () => {
  expect(canLimit(role("key-manager", {}))).toBe(true);
  expect(canLimit(role("r-1", { keys: ["see"] }))).toBe(true);
  expect(canLimit(role("r-1", { keys: ["see"], usage: ["see"] }))).toBe(false);
  expect(canLimit(role("r-1", {}))).toBe(false);
  expect(canLimit(undefined)).toBe(false);
});

test("roles in words", () => {
  expect(rightsText({ keys: ["see", "change"], usage: ["see"], logs: ["see"] })).toBe("Change keys, see usage and logs");
  expect(rightsText({ usage: ["see"] })).toBe("See usage");
  expect(rightsText({})).toBe("Nothing yet");
  expect(mayDo({ role: "key-manager", accounts: ["x"] }, undefined)).toBe("Keys, for 1 account");
  expect(mayDo({ role: "viewer", accounts: null }, undefined)).toBe("Usage and logs, no request texts");
  expect([a("Admin"), a("Viewer"), a("Owner")]).toEqual(["an Admin", "a Viewer", "an Owner"]);
  expect([a("Usage reader"), a("Uploader"), a("Editor")]).toEqual(["a Usage reader", "an Uploader", "an Editor"]);
});

test("the last owner is the last one who can sign in", () => {
  const ada = someone({ role: "owner" });
  expect(onlyOwner(ada, [ada, someone({ id: "2" })])).toBe(true);
  expect(onlyOwner(ada, [ada, someone({ id: "2", role: "owner", state: "off" })])).toBe(true);
  expect(onlyOwner(ada, [ada, someone({ id: "2", role: "owner" })])).toBe(false);
});

test("last seen is the newest device", () => {
  const device = (last_seen: string) => ({ id: last_seen, device: "", address: "", first_seen: "", last_seen });
  expect(lastSeen(someone({ sessions: [device("2026-01-01T00:00:00Z"), device("2026-01-03T00:00:00Z"), device("2026-01-02T00:00:00Z")] }))).toBe("2026-01-03T00:00:00Z");
  expect(lastSeen(someone({}))).toBeNull();
});

const account = (more: Partial<Account>): Account => ({
  id: "x", kind: "plan", provider: "claude", format: "claude", name: "x", note: "", enabled: true, state: "active", until: null, billing: "plan", limits: [], priority: 0, account_ids: ["x"], ...more,
});
const three = reachables([
  account({ id: "one.json", name: "one", account_ids: ["one.json"], limits: [{ window: "7d", used_percent: 30 }] }),
  account({ id: "out.json", name: "out", account_ids: ["out.json"], state: "needs_sign_in" }),
  account({
    id: "g",
    kind: "bought_key",
    name: "acme",
    account_ids: ["k1", "k2"],
    keys: [1, 2].map((rank) => ({ key: rank, fingerprint: "", id: `k${rank}`, rank, enabled: true, state: "active" as const, until: null })),
  }),
]);

test("a plan that ended", () => {
  const ended = reachables([account({ id: "one.json", name: "one", account_ids: ["one.json"], state: "plan_ended" })]);
  const said = whyOf(keyRows(list([key({ accounts: uses("one.json") })]))[0]!, ended[0]!, ended, new Map([["one.json", "main"]]), "main", "Never used");
  expect(said).toMatchObject({ title: "It may, but the plan of one has ended", bad: true });
  expect(said.steps.at(-1)!.text).toBe("Plan ended, so requests are refused");
});

test("each bought key can be given on its own", () => {
  expect(three.map((one) => one.name)).toEqual(["one", "out", "acme, key 1", "acme, key 2"]);
  expect(three[0]!.week).toBe(70);
  expect(nameIn(three, "gone.json")).toBe("gone");
  expect(nameIn(three, "openai-compatibility:acme:0123")).toBe("acme");
});

const key = (more: Partial<Key>): Key => ({ name: "app", managed_by: "gateway", protected: false, scope: "main", accounts: [], key_list: [], state: "active", rules: null, ...more });
const uses = (...ids: string[]) => ids.map((id) => ({ id, provider: "", disabled: false }));
const list = (consumers: Key[]): KeyList => ({
  consumers,
  unnamed_list: [{ fingerprint: "abcd1234", index: 0 }],
  accounts: [
    { id: "one.json", provider: "claude", disabled: false, scope: "main" },
    { id: "out.json", provider: "claude", disabled: false, scope: "work" },
    { id: "k1", provider: "", disabled: false, scope: "client" },
  ],
  default_scope: "main",
  active: true,
  limits: "limited",
  open: false,
  gateway_key: "abcd1234",
});
const why = (data: KeyList, row: number, id: string) =>
  whyOf(keyRows(data)[row]!, three.find((one) => one.id === id)!, three, new Map(data.accounts!.map((one) => [one.id, one.scope])), data.default_scope, "Never used");

test("why a key reaches an account", () => {
  const data = list([key({ accounts: uses("one.json", "out.json") }), key({ name: "phone", answers: { order: "gateway", accounts: uses("one.json"), same_as: "app" }, accounts: uses("one.json") }), key({ name: "single", accounts: uses("one.json") })]);
  expect(why(data, 0, "one.json")).toMatchObject({ title: "Yes, it reaches one", may: "take" });
  expect(why(data, 0, "out.json")).toMatchObject({ title: "It may, but out is signed out", bad: true });
  expect(why(data, 1, "one.json")).toMatchObject({ same: "app", may: undefined });
  // a key without an account would be refused everywhere
  expect(why(data, 2, "one.json").may).toBeUndefined();
  expect(why(data, 2, "k2")).toMatchObject({ title: "No, it can't reach acme, key 2", may: "give" });
});

test("shares are for a person to decide, and a follower changes along", () => {
  const answers = { order: "by-share" as const, accounts: [{ id: "one.json", share: 50 }, { id: "out.json", share: 50 }] };
  const data = list([key({ answers, accounts: uses("one.json", "out.json") }), key({ answers: { order: "gateway", accounts: uses("one.json", "out.json"), followed_by: ["phone"] }, accounts: uses("one.json", "out.json") })]);
  expect(why(data, 0, "one.json").may).toBeUndefined();
  expect(why(data, 0, "k2")).toMatchObject({ may: undefined, sum: "Its accounts have shares, so change them on the page of the key." });
  expect(why(data, 1, "one.json")).toMatchObject({ may: "take", sum: "phone follows this key and changes too." });
});

test("two closed groups never share a key", () => {
  const data = list([key({ accounts: uses("out.json") })]);
  const no = why(data, 0, "k1");
  expect(no.may).toBeUndefined();
  expect(no.sum).toBe("Accounts of client and work never share a key. Make a second key instead.");
  expect(why(data, 0, "one.json").may).toBe("give");
});

test("a key without a name reaches the shared group", () => {
  const data = list([]);
  expect([...keyRows(data)[0]!.accounts]).toEqual(["one.json"]);
  expect(why(data, 0, "one.json")).toMatchObject({ title: "Yes, it reaches one", may: undefined });
  expect(why(data, 0, "k1").may).toBeUndefined();
});

test("an area without a look has one right that stands alone", () => {
  expect(flipRight({ keys: ["see"] }, "ask", "use")).toEqual({ keys: ["see"], ask: ["use"] });
  expect(flipRight({ keys: ["see"], ask: ["use"] }, "ask", "use")).toEqual({ keys: ["see"] });
  expect(sameRights({ ask: ["use"] }, {})).toBe(false);
  expect(rightsText({ ask: ["use"] })).toBe("Use Ask AI");
  expect(rightsText({ keys: ["see", "change"], usage: ["see"], ask: ["use"] })).toBe("Change keys, see usage, use Ask AI");
  // a role with keys and Ask AI can still be limited to accounts
  expect(canLimit(role("r-1", { keys: ["see"], ask: ["use"] }))).toBe(true);
});

test("the names of accounts stand without the look, and the look has them in it", () => {
  expect(flipRight({ usage: ["see"] }, "accounts", "names")).toEqual({ usage: ["see"], accounts: ["names"] });
  expect(flipRight({ accounts: ["names"] }, "accounts", "names")).toEqual({});
  // the look takes their place, and so does a change, which needs the look
  expect(flipRight({ accounts: ["names"] }, "accounts", "see")).toEqual({ accounts: ["see"] });
  expect(flipRight({ accounts: ["names"] }, "accounts", "change")).toEqual({ accounts: ["see", "change"] });
  // with the look there is nothing to turn off
  expect(flipRight({ accounts: ["see"] }, "accounts", "names")).toEqual({ accounts: ["see"] });
  expect(flipRight({ accounts: ["see", "change"] }, "accounts", "see")).toEqual({});
  expect(sameRights({ accounts: ["names"] }, {})).toBe(false);
  expect(sameRights({ accounts: ["names"] }, { accounts: ["see"] })).toBe(false);
  expect(rightsText({ usage: ["see"], logs: ["see"], accounts: ["names"] })).toBe("See usage and logs, see account names");
  expect(rightsText({ keys: ["see", "change"], accounts: ["see"] })).toBe("Change keys, see accounts");
  // such a role reads more than keys, so it can't be limited to accounts
  expect(canLimit(role("r-1", { keys: ["see"], accounts: ["names"] }))).toBe(false);
});
