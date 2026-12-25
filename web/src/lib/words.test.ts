import { expect, test } from "bun:test";
import { session } from "@/api/session";
import { keyName, rememberKeys } from "./words";

test("the endings of keys are gone after a sign-out", () => {
  session.set({ state: "in", version: "1", idle_minutes: 30 });
  rememberKeys({ unnamed_list: [{ fingerprint: "ab12cd34", last4: "9f3k" }] });
  expect(keyName("unnamed:ab12cd34")).toBe("No name …9f3k");
  session.set({ state: "out", ended: false });
  expect(keyName("unnamed:ab12cd34")).toBe("No name ab12cd34");
});
