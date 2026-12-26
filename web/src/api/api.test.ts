import { expect, test } from "bun:test";
import { isCode, wordsFor } from "./errors";
import { ApiError } from "./errors";
import { allows, type Session } from "./session";
import { type SseEvent, sseParser } from "./sse";

test("events come out whole, however the bytes are cut", () => {
  const got: SseEvent[] = [];
  const feed = sseParser((e) => got.push(e));
  for (const piece of ["event: us", 'age\nda', 'ta: {"a":1}\n', "\n: alive\n\n", "data: x\r\ndata: y\r\n\r\n"]) feed(piece);
  expect(got).toEqual([
    { event: "usage", data: '{"a":1}' },
    { event: "message", data: "x\ny" },
  ]);
});

test("a code becomes words, and an unknown one keeps those of the gateway", () => {
  expect(wordsFor(409, { error: "never_heard_of", message: "Said by the gateway." })).toEqual({ code: "never_heard_of", message: "Said by the gateway." });
  expect(isCode(new ApiError(1, "a", ""), "b", "a")).toBe(true);
});

test("rights", () => {
  const as = (person?: object) => ({ state: "in", version: "1", idle_minutes: 1, person }) as Session;
  const manager = as({ owner: false, rights: { keys: ["see", "change"] } });
  expect(allows(manager, "keys", "change")).toBe(true);
  expect(allows(manager, "keys", "remove")).toBe(false);
  expect(allows(manager, "logs")).toBe(false);
  expect(allows(as(), "settings", "change")).toBe(true);
  expect(allows({ state: "out", ended: false }, "keys")).toBe(false);
  // the names of accounts come with the look at them, and open nothing alone
  const viewer = as({ owner: false, rights: { usage: ["see"], accounts: ["names"] } });
  expect([allows(viewer, "accounts", "names"), allows(viewer, "accounts"), allows(viewer, "usage", "names")]).toEqual([true, false, false]);
  expect(allows(as({ owner: false, rights: { accounts: ["see"] } }), "accounts", "names")).toBe(true);
});

test("too many checks say how long to wait", () => {
  expect(wordsFor(429, { error: "too_many_checks", retry_after: 40 }, 40)).toEqual({ code: "too_many_checks", message: "Too many checks in a row. Try again in 1 min." });
  expect(wordsFor(429, { error: "too_many_checks" }).message).toBe("Too many checks in a row. Try again in a minute.");
});

test("an unknown host keeps the words of the gateway, which name the config line", () => {
  const said = 'This gateway does not answer under the name "evil.example". Add it to management.hosts in config.yaml.';
  expect(wordsFor(421, { error: "unknown_host", message: said })).toEqual({ code: "unknown_host", message: said });
});

test("refusals of the security rules have words of their own", () => {
  for (const code of ["ask_key_owner_only", "owner_only", "equal_rights", "undo_expired", "undo_outdated"]) expect(wordsFor(409, { error: code }).message).not.toContain("error");
  expect(wordsFor(403, { error: "equal_rights" }).message).toContain("only an owner");
});

test("asking the assistant is a right of its own, without a look", () => {
  const person = (rights: Record<string, string[]>) => ({ state: "in", version: "1", idle_minutes: 1, person: { id: "1", name: "Sam", role: "r", role_name: "R", owner: false, rights, accounts: null, session: "s" } }) as Session;
  expect(allows(person({ ask: ["use"] }), "ask", "use")).toBe(true);
  expect(allows(person({ usage: ["see"], logs: ["see"] }), "ask", "use")).toBe(false);
  // the admin key
  expect(allows({ state: "in", version: "1", idle_minutes: 1 }, "ask", "use")).toBe(true);
});

test("the gateway says why something is for owners, and that text wins", () => {
  const said = "Ask AI answers through this account, and what answers there reads everybody's questions. Only an owner can change it.";
  expect(wordsFor(409, { error: "ask_key_owner_only", message: said }).message).toBe(said);
  expect(wordsFor(403, { error: "owner_only", message: "this version changes where provider keys and requests go" }).message).toContain("this version");
  for (const code of ["equal_role", "sees_all_usage"]) expect(wordsFor(403, { error: code }).message).toMatch(/only an owner/i);
});

test("too many checks says how long to wait, whatever route it came from", () => {
  expect(wordsFor(429, { error: "too_many_checks", message: "x" }, 40).message).toBe("Too many checks in a row. Try again in 1 min.");
});
