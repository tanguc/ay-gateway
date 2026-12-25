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
});
